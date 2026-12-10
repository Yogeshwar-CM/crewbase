import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { api, openSse } from "../api";
import type { TerminalChunk } from "../types";
import { StopIcon } from "./Icons";

interface TerminalPaneProps {
  cwd: string;
  onCwdChange?: (cwd: string) => void;
}

const ANSI_FG: Record<number, string> = {
  30: "text-zinc-500",
  31: "text-rose-400",
  32: "text-emerald-400",
  33: "text-amber-300",
  34: "text-sky-400",
  35: "text-purple-400",
  36: "text-cyan-400",
  37: "text-zinc-200",
  90: "text-zinc-500",
  91: "text-rose-300",
  92: "text-emerald-300",
  93: "text-amber-200",
  94: "text-sky-300",
  95: "text-purple-300",
  96: "text-cyan-300",
  97: "text-white",
};

function renderAnsi(text: string): React.ReactNode {
  // Strip non-SGR control sequences (like OSC titles / cursor moves)
  const clean = text.replace(/\x1b\][^\x07]*\x07/g, "").replace(/\x1b\[[0-9;?]*[A-LN-Za-ln-z]/g, "");
  const parts = clean.split(/(\x1b\[[0-9;]*m)/g);
  let fg = "";
  let bold = false;
  const out: React.ReactNode[] = [];

  parts.forEach((part, idx) => {
    const m = part.match(/^\x1b\[([0-9;]*)m$/);
    if (m) {
      const codes = (m[1] || "0").split(";").map((c) => Number.parseInt(c || "0", 10));
      for (const code of codes) {
        if (code === 0) {
          fg = "";
          bold = false;
        } else if (code === 1) {
          bold = true;
        } else if (code === 22) {
          bold = false;
        } else if (code === 39) {
          fg = "";
        } else if (ANSI_FG[code]) {
          fg = ANSI_FG[code];
        }
      }
      return;
    }
    if (!part) return;
    out.push(
      <span key={idx} className={`${fg} ${bold ? "font-semibold" : ""}`}>
        {part}
      </span>,
    );
  });

  return out;
}

function shortPath(p: string): string {
  const parts = p.split("/").filter(Boolean);
  if (parts.length <= 2) return p;
  return `…/${parts.slice(-2).join("/")}`;
}

export function TerminalPane({ cwd }: TerminalPaneProps) {
  const [termId, setTermId] = useState<string | null>(null);
  const [currentCwd, setCurrentCwd] = useState(cwd);
  const [running, setRunning] = useState(false);
  const [exitCode, setExitCode] = useState<number | null>(null);
  const [chunks, setChunks] = useState<TerminalChunk[]>([]);
  const [input, setInput] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);

  const outputRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Create backend terminal session tied to cwd
  useEffect(() => {
    let cancelled = false;
    let createdId: string | null = null;
    setChunks([]);
    setRunning(false);
    setExitCode(null);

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
    const conn = openSse(api.terminalStreamUrl(termId), { onEvent: (event, raw) => {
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
            const next = [...prev, data];
            return next.length > 800 ? next.slice(-800) : next;
          });
        }
      } catch {
        // ignore
      }
    } });
    return () => conn.close();
  }, [termId]);

  useEffect(() => {
    const el = outputRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chunks.length, running]);

  const runCommand = async (raw: string) => {
    if (!termId) return;
    const cmd = raw.trim();
    if (!cmd) return;
    if (running) {
      await api.sendTerminalInput(termId, `${raw}\n`).catch(() => {});
      setInput("");
      return;
    }
    if (cmd === "clear") {
      await api.clearTerminal(termId).catch(() => {});
      setChunks([]);
      setInput("");
      return;
    }
    setHistory((prev) => [cmd, ...prev.filter((h) => h !== cmd)].slice(0, 60));
    setHistoryIdx(-1);
    setInput("");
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
    } else if (e.key === "c" && e.ctrlKey && running && termId) {
      e.preventDefault();
      void api.interruptTerminal(termId);
    } else if (e.key === "l" && e.ctrlKey && termId) {
      e.preventDefault();
      void api.clearTerminal(termId);
      setChunks([]);
    } else if (e.key === "ArrowUp" && history.length > 0) {
      e.preventDefault();
      const next = Math.min(historyIdx + 1, history.length - 1);
      setHistoryIdx(next);
      setInput(history[next]);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (historyIdx <= 0) {
        setHistoryIdx(-1);
        setInput("");
      } else {
        const next = historyIdx - 1;
        setHistoryIdx(next);
        setInput(history[next]);
      }
    }
  };

  return (
    <div
      className="h-full flex flex-col min-h-0 bg-code-bg font-mono text-[12px]"
      onClick={() => inputRef.current?.focus()}
    >
      {/* Terminal utility bar */}
      <div className="px-3 py-1 border-b border-border-subtle bg-sidebar/60 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              running ? "bg-amber-400 animate-pulse" : exitCode && exitCode !== 0 ? "bg-rose-400" : "bg-emerald-400"
            }`}
          />
          <span className="text-[11px] text-fg-secondary truncate" title={currentCwd}>
            {shortPath(currentCwd || cwd || "~")}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {!running && (
            <>
              {["git status -s", "git log -n 5 --oneline", "npm test"].map((quick) => (
                <button
                  key={quick}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void runCommand(quick);
                  }}
                  className="hidden sm:inline-flex px-1.5 py-0.5 rounded bg-elevated hover:bg-hover border border-border-subtle text-[10px] text-fg-muted hover:text-fg transition-colors"
                >
                  {quick.split(" ").slice(0, 2).join(" ")}
                </button>
              ))}
            </>
          )}
          {running && termId && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void api.interruptTerminal(termId);
              }}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-danger-soft border border-danger-border text-danger-text text-[10.5px] font-medium"
            >
              <StopIcon className="w-2.5 h-2.5" />
              <span>Stop</span>
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (termId) void api.clearTerminal(termId);
              setChunks([]);
            }}
            className="px-1.5 py-0.5 rounded text-[10.5px] text-fg-muted hover:text-fg hover:bg-hover transition-colors"
          >
            Clear
          </button>
        </div>
      </div>

      {/* Output stream */}
      <div ref={outputRef} className="flex-1 min-h-0 overflow-y-auto px-3 py-2 space-y-0.5 leading-relaxed">
        {chunks.length === 0 ? (
          <div className="text-[11.5px] text-fg-muted/70 py-1">
            Interactive shell ready in <span className="text-fg-secondary">{currentCwd}</span>. Type any command and press Enter.
          </div>
        ) : (
          chunks.map((c) => {
            if (c.kind === "cmd") {
              return (
                <div key={c.seq} className="pt-1.5 first:pt-0 flex items-center gap-1.5 text-fg font-medium">
                  <span className="text-emerald-400 select-none">❯</span>
                  <span className="select-text">{c.text}</span>
                </div>
              );
            }
            if (c.kind === "system") {
              return (
                <div key={c.seq} className="text-[11px] text-amber-300/80 whitespace-pre-wrap select-text">
                  {c.text}
                </div>
              );
            }
            return (
              <span
                key={c.seq}
                className={`whitespace-pre-wrap break-words select-text ${
                  c.kind === "stderr" ? "text-rose-300/90" : "text-fg-secondary"
                }`}
              >
                {renderAnsi(c.text)}
              </span>
            );
          })
        )}
      </div>

      {/* Prompt input */}
      <div className="px-3 py-2 border-t border-border-subtle bg-sidebar/40 flex items-center gap-2 shrink-0">
        <span className={`select-none font-semibold ${running ? "text-amber-400" : "text-emerald-400"}`}>
          {running ? "…" : "❯"}
        </span>
        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={running ? "Send stdin (or Ctrl+C to stop)…" : "Run a shell command…"}
          className="flex-1 bg-transparent text-[12px] text-fg placeholder:text-fg-muted focus:outline-none"
          spellCheck={false}
          autoComplete="off"
        />
      </div>
    </div>
  );
}
