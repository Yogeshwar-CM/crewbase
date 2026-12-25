import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type SyntheticEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowDown, Lock, Square, Trash2 } from "lucide-react";
import { api, openSse } from "../api";
import { useCrewStore } from "../store";
import type { TerminalChunk } from "../types";
import { renderAnsiWithLinks } from "./tools/ansi";
import { ToolToolbar, formatShortPath } from "./tools/ToolToolbar";
import { Badge, Button, DURATIONS, EASE_OUT, IconButton, Tooltip, cn, useReducedMotion } from "./ui";

interface TerminalPaneProps {
  cwd: string;
  onCwdChange?: (cwd: string) => void;
}

interface CmdLineChunk extends TerminalChunk {
  cwdSnapshot?: string;
}

export function TerminalPane({ cwd, onCwdChange }: TerminalPaneProps) {
  const { resolvedTheme } = useCrewStore();
  const reduced = useReducedMotion();
  const isLight = resolvedTheme === "paper" || resolvedTheme === "riso";

  const [termId, setTermId] = useState<string | null>(null);
  const [currentCwd, setCurrentCwd] = useState(cwd);
  const [running, setRunning] = useState(false);
  const [exitCode, setExitCode] = useState<number | null>(null);
  const [chunks, setChunks] = useState<CmdLineChunk[]>([]);
  const [input, setInput] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const [scrollLocked, setScrollLocked] = useState(false);

  // Caret tracking for authentic blinking block cursor
  const [focused, setFocused] = useState(false);
  const [caretPos, setCaretPos] = useState(0);
  const [hasSelection, setHasSelection] = useState(false);
  const [scrollLeft, setScrollLeft] = useState(0);

  const draftRef = useRef("");
  const outputRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const cwdRef = useRef(currentCwd);
  cwdRef.current = currentCwd;

  // Create backend terminal session tied to cwd
  useEffect(() => {
    let cancelled = false;
    let createdId: string | null = null;
    setChunks([]);
    setRunning(false);
    setExitCode(null);
    setScrollLocked(false);

    api
      .createTerminal(cwd || undefined)
      .then((snap) => {
        if (cancelled) {
          void api.closeTerminal(snap.id).catch(() => {});
          return;
        }
        createdId = snap.id;
        setTermId(snap.id);
        setCurrentCwd(snap.cwd);
        setRunning(snap.running);
        setChunks(snap.chunks);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      if (createdId) {
        void api.closeTerminal(createdId).catch(() => {});
      }
    };
  }, [cwd]);

  // Subscribe to live output stream
  useEffect(() => {
    if (!termId) return;
    const conn = openSse(api.terminalStreamUrl(termId), {
      onEvent: (event, raw) => {
        if (event !== "term") return;
        try {
          const data = JSON.parse(raw) as
            | TerminalChunk
            | { kind: "state"; cwd: string; running: boolean; exitCode: number | null };
          if (data.kind === "state") {
            setCurrentCwd(data.cwd);
            setRunning(data.running);
            setExitCode(data.exitCode);
          } else {
            setChunks((prev) => {
              if (prev.some((c) => c.seq === data.seq)) return prev;
              const enriched: CmdLineChunk =
                data.kind === "cmd" ? { ...data, cwdSnapshot: cwdRef.current } : data;
              const next = [...prev, enriched];
              return next.length > 800 ? next.slice(-800) : next;
            });
          }
        } catch {
          // ignore malformed event
        }
      },
    });
    return () => conn.close();
  }, [termId]);

  const scrollToBottom = useCallback(() => {
    const el = outputRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    setScrollLocked(false);
  }, []);

  useEffect(() => {
    if (scrollLocked) return;
    const el = outputRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chunks.length, running, scrollLocked]);

  const handleOutputScroll = () => {
    const el = outputRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const atBottom = distance <= 24;
    if (atBottom && scrollLocked) setScrollLocked(false);
    else if (!atBottom && !scrollLocked) setScrollLocked(true);
  };

  const syncCaret = (el: HTMLInputElement | null) => {
    if (!el) return;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? start;
    setCaretPos(start);
    setHasSelection(start !== end);
    setScrollLeft(el.scrollLeft);
  };

  const handleClear = useCallback(() => {
    if (termId) void api.clearTerminal(termId).catch(() => {});
    setChunks([]);
    setScrollLocked(false);
  }, [termId]);

  const runCommand = async (raw: string) => {
    if (!termId) return;
    const cmd = raw.trim();
    if (!cmd) return;
    setScrollLocked(false);

    if (running) {
      await api.sendTerminalInput(termId, `${raw}\n`).catch(() => {});
      setInput("");
      setCaretPos(0);
      return;
    }

    if (cmd === "clear") {
      handleClear();
      setInput("");
      setCaretPos(0);
      return;
    }

    setHistory((prev) => [cmd, ...prev.filter((h) => h !== cmd)].slice(0, 80));
    setHistoryIdx(-1);
    draftRef.current = "";
    setInput("");
    setCaretPos(0);

    try {
      const snap = await api.execTerminal(termId, cmd);
      setCurrentCwd(snap.cwd);
      setRunning(snap.running);
      setExitCode(snap.lastExitCode);
    } catch {
      // error chunk already streamed or ignored
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void runCommand(input);
    } else if (e.key === "c" && e.ctrlKey && !e.metaKey) {
      if (running && termId) {
        e.preventDefault();
        void api.interruptTerminal(termId);
      } else if (!hasSelection) {
        e.preventDefault();
        setInput("");
        setCaretPos(0);
        setHistoryIdx(-1);
      }
    } else if (e.key === "l" && e.ctrlKey && !e.metaKey && termId) {
      e.preventDefault();
      handleClear();
    } else if (e.key === "ArrowUp" && history.length > 0) {
      e.preventDefault();
      if (historyIdx === -1) draftRef.current = input;
      const next = Math.min(historyIdx + 1, history.length - 1);
      const nextVal = history[next];
      setHistoryIdx(next);
      setInput(nextVal);
      requestAnimationFrame(() => {
        if (inputRef.current) {
          inputRef.current.setSelectionRange(nextVal.length, nextVal.length);
          syncCaret(inputRef.current);
        }
      });
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (historyIdx <= 0) {
        setHistoryIdx(-1);
        const restored = draftRef.current;
        setInput(restored);
        requestAnimationFrame(() => {
          if (inputRef.current) {
            inputRef.current.setSelectionRange(restored.length, restored.length);
            syncCaret(inputRef.current);
          }
        });
      } else {
        const next = historyIdx - 1;
        const nextVal = history[next];
        setHistoryIdx(next);
        setInput(nextVal);
        requestAnimationFrame(() => {
          if (inputRef.current) {
            inputRef.current.setSelectionRange(nextVal.length, nextVal.length);
            syncCaret(inputRef.current);
          }
        });
      }
    }
  };

  const beforeCaret = input.slice(0, caretPos);
  const charAtCaret = caretPos < input.length ? input[caretPos] : " ";

  const toolbarLeft = (
    <div className="flex items-center gap-2 min-w-0">
      <span
        className={cn(
          "w-1.5 h-1.5 rounded-full shrink-0",
          running
            ? "bg-warning animate-pulse motion-reduce:animate-none"
            : exitCode !== null && exitCode !== 0
              ? "bg-danger"
              : "bg-success",
        )}
        title={running ? "Command running" : exitCode !== null ? `Last exit code: ${exitCode}` : "Idle"}
      />
      <span className="text-[11px] font-mono text-muted truncate" title={currentCwd}>
        {formatShortPath(currentCwd || cwd || "~")}
      </span>
      {exitCode !== null && exitCode !== 0 && !running && (
        <Badge size="xs" variant="danger">
          exit {exitCode}
        </Badge>
      )}
    </div>
  );

  const toolbarRight = (
    <>
      {!running && (
        <div className="hidden md:flex items-center gap-1">
          {["git status -s", "git log -n 5 --oneline", "npm test"].map((quick) => (
            <button
              key={quick}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void runCommand(quick);
              }}
              className="px-1.5 py-0.5 rounded-[5px] bg-elevated hover:bg-hover border border-subtle font-mono text-[10.5px] text-secondary hover:text-primary transition-colors duration-[90ms] cursor-pointer"
            >
              {quick.split(" ").slice(0, 2).join(" ")}
            </button>
          ))}
        </div>
      )}

      {scrollLocked && (
        <Tooltip content="Scroll paused — click to jump to bottom" side="bottom">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              scrollToBottom();
            }}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] bg-warning-soft border border-warning-border text-warning-text text-[10.5px] font-medium cursor-pointer"
          >
            <Lock size={10.5} strokeWidth={1.75} />
            <span>Locked</span>
          </button>
        </Tooltip>
      )}

      {running && termId && (
        <Button
          size="sm"
          variant="danger"
          leftIcon={<Square size={10.5} strokeWidth={2} className="fill-current" />}
          onClick={(e) => {
            e.stopPropagation();
            void api.interruptTerminal(termId);
          }}
          className="h-6 px-2 text-[11px]"
        >
          Stop
        </Button>
      )}

      <IconButton
        label="Clear terminal"
        tooltip="Clear terminal"
        shortcut={["ctrl", "L"]}
        size="xs"
        onClick={(e) => {
          e.stopPropagation();
          handleClear();
        }}
        icon={<Trash2 size={13} strokeWidth={1.75} />}
      />
    </>
  );

  return (
    <div
      className="h-full flex flex-col min-h-0 bg-code-bg"
      onClick={() => inputRef.current?.focus()}
    >
      <ToolToolbar
        cwd={cwd}
        displayPath={currentCwd}
        onCwdChange={onCwdChange}
        left={toolbarLeft}
        right={toolbarRight}
      />

      {/* Output stream */}
      <div className="relative flex-1 min-h-0 flex flex-col">
        <div
          ref={outputRef}
          onScroll={handleOutputScroll}
          className="flex-1 min-h-0 overflow-y-auto px-3.5 py-2.5 font-mono text-[12.5px] leading-[1.58] space-y-0.5"
        >
          {chunks.length === 0 ? (
            <div className="text-[12px] text-muted py-1 space-y-1">
              <div>
                Shell ready in <span className="text-secondary">{currentCwd || cwd || "~"}</span>
              </div>
              <div className="text-[11px] text-muted/80">
                Enter runs commands · ↑/↓ history · Ctrl+C interrupts · Ctrl+L clears
              </div>
            </div>
          ) : (
            chunks.map((c) => {
              if (c.kind === "cmd") {
                return (
                  <div
                    key={c.seq}
                    className="pt-2 first:pt-0 flex items-baseline gap-2 text-primary font-medium"
                  >
                    <span className="text-muted text-[11.5px] shrink-0 select-none">
                      {formatShortPath(c.cwdSnapshot || currentCwd || cwd || "~")}
                    </span>
                    <span className="text-success-text shrink-0 select-none">❯</span>
                    <span className="select-text break-all">{c.text}</span>
                  </div>
                );
              }
              if (c.kind === "system") {
                return (
                  <div
                    key={c.seq}
                    className="text-[11.5px] text-warning-text whitespace-pre-wrap select-text"
                  >
                    {c.text}
                  </div>
                );
              }
              return (
                <span
                  key={c.seq}
                  className={cn(
                    "whitespace-pre-wrap break-words select-text",
                    c.kind === "stderr" ? "text-danger-text" : "text-primary",
                  )}
                >
                  {renderAnsiWithLinks(c.text, isLight)}
                </span>
              );
            })
          )}
        </div>

        {/* Floating scroll-lock pill */}
        <AnimatePresence>
          {scrollLocked && (
            <motion.button
              type="button"
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.96 }}
              transition={{ duration: reduced ? DURATIONS.reducedFade : DURATIONS.menu, ease: EASE_OUT }}
              onClick={(e) => {
                e.stopPropagation();
                scrollToBottom();
                inputRef.current?.focus();
              }}
              style={{ boxShadow: "var(--shadow-menu)" }}
              className="absolute bottom-3 right-4 z-10 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface border border-default text-[11.5px] font-sans font-medium text-primary hover:bg-hover cursor-pointer"
            >
              <Lock size={11.5} strokeWidth={1.75} className="text-warning-text" />
              <span>Scroll paused</span>
              <span className="text-muted">·</span>
              <span className="inline-flex items-center gap-0.5 text-brand-fg">
                <span>Bottom</span>
                <ArrowDown size={11.5} strokeWidth={1.75} />
              </span>
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      {/* Prompt line with cwd + blinking block cursor */}
      <div className="px-3.5 py-2 border-t border-subtle bg-sidebar/40 flex items-center gap-2 font-mono text-[12.5px] shrink-0">
        <span
          className="text-[11.5px] text-muted truncate max-w-[180px] shrink-0 select-none"
          title={currentCwd}
        >
          {formatShortPath(currentCwd || cwd || "~")}
        </span>
        <span
          className={cn(
            "select-none font-semibold shrink-0",
            running ? "text-warning-text" : "text-success-text",
          )}
        >
          {running ? "…" : "❯"}
        </span>

        <div className="relative flex-1 min-w-0 flex items-center">
          {/* Mirror layer rendering the block cursor at exact caret offset */}
          {!hasSelection && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center overflow-hidden whitespace-pre font-mono text-[12.5px] leading-[1.45]"
            >
              <span
                className="inline-flex items-center"
                style={{ transform: `translateX(-${scrollLeft}px)` }}
              >
                <span className="text-transparent select-none">{beforeCaret}</span>
                {focused ? (
                  <motion.span
                    animate={reduced ? { opacity: 1 } : { opacity: [1, 1, 0, 0] }}
                    transition={
                      reduced
                        ? { duration: 0 }
                        : { duration: 1.05, repeat: Infinity, times: [0, 0.49, 0.5, 1] }
                    }
                    className={cn(
                      "inline-block w-[7.5px] h-[15px] rounded-[1px]",
                      caretPos < input.length
                        ? "bg-primary/28 ring-1 ring-inset ring-primary/85"
                        : "bg-primary/90",
                    )}
                  >
                    <span className="sr-only">{charAtCaret}</span>
                  </motion.span>
                ) : (
                  <span className="inline-block w-[7.5px] h-[15px] rounded-[1px] border border-muted/70" />
                )}
              </span>
            </div>
          )}

          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              syncCaret(e.currentTarget);
            }}
            onKeyDown={handleKeyDown}
            onKeyUp={(e) => syncCaret(e.currentTarget)}
            onClick={(e) => syncCaret(e.currentTarget)}
            onSelect={(e: SyntheticEvent<HTMLInputElement>) => syncCaret(e.currentTarget)}
            onScroll={(e) => setScrollLeft(e.currentTarget.scrollLeft)}
            onFocus={(e) => {
              setFocused(true);
              syncCaret(e.currentTarget);
            }}
            onBlur={() => setFocused(false)}
            placeholder={running ? "Send stdin (Ctrl+C to stop)…" : "Run a shell command…"}
            className={cn(
              "w-full bg-transparent font-mono text-[12.5px] leading-[1.45] text-primary placeholder:text-muted outline-none focus-visible:outline-none",
              !hasSelection && focused ? "caret-transparent" : "",
            )}
            spellCheck={false}
            autoComplete="off"
          />
        </div>
      </div>
    </div>
  );
}
