import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowUp,
  AtSign,
  Check,
  ChevronDown,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Square,
} from "lucide-react";
import { crewStore } from "../../store";
import type { Bot, PermissionLevel, Run, Skill, Thread } from "../../types";
import { Orb, botHue } from "../Orb";
import { ProviderBadge, ProviderLogo } from "../ProviderBadge";
import {
  Button,
  cn,
  ConfirmDialog,
  DURATIONS,
  EASE_OUT,
  Input,
  Popover,
  Tooltip,
  useReducedMotion,
} from "../ui";
import { MentionMenu } from "./MentionMenu";
import { PROVIDER_MODEL_CONFIG } from "./modelPresets";
import { RunBar } from "./RunBar";
import { SkillMenu } from "./SkillMenu";

type AutocompleteState =
  | { kind: "mention"; start: number; end: number; query: string }
  | { kind: "skill"; start: number; end: number; query: string }
  | null;

const PERMISSION_META: {
  id: PermissionLevel;
  label: string;
  desc: string;
}[] = [
  { id: "read-only", label: "Read-only", desc: "Inspect files and plan; no writes" },
  { id: "workspace", label: "Workspace", desc: "Read and edit inside workspace" },
  { id: "full", label: "Full", desc: "Unrestricted CLI execution" },
];

function computeCaretAnchor(
  ta: HTMLTextAreaElement,
  caretIndex: number,
): { x: number; y: number } {
  const rect = ta.getBoundingClientRect();
  const style = window.getComputedStyle(ta);

  const mirror = document.createElement("div");
  mirror.style.position = "fixed";
  mirror.style.visibility = "hidden";
  mirror.style.pointerEvents = "none";
  mirror.style.whiteSpace = "pre-wrap";
  mirror.style.wordWrap = "break-word";
  mirror.style.overflow = "hidden";
  mirror.style.width = `${ta.clientWidth}px`;
  mirror.style.font = style.font;
  mirror.style.fontSize = style.fontSize;
  mirror.style.lineHeight = style.lineHeight;
  mirror.style.letterSpacing = style.letterSpacing;
  mirror.style.padding = style.padding;
  mirror.style.boxSizing = style.boxSizing;

  mirror.textContent = ta.value.slice(0, caretIndex);
  const marker = document.createElement("span");
  marker.textContent = "\u200b";
  mirror.appendChild(marker);
  document.body.appendChild(mirror);

  const markerLeft = marker.offsetLeft;
  const markerTop = marker.offsetTop - ta.scrollTop;
  document.body.removeChild(mirror);

  const x = Math.max(rect.left, Math.min(rect.right - 24, rect.left + markerLeft));
  const y = Math.max(rect.top, Math.min(rect.bottom, rect.top + markerTop));
  return { x, y };
}

export interface ComposerHandle {
  focus: () => void;
  setDraftText: (text: string) => void;
}

export interface ComposerProps {
  thread: Thread;
  dmBot: Bot | null;
  members: Bot[];
  allBots: Bot[];
  botsById: Map<string, Bot>;
  skills: Skill[];
  activeRuns: Run[];
  onSend: (text: string) => Promise<boolean>;
  onStop: () => void;
  onOpenBotSettings: (bot: Bot) => void;
}

export const Composer = forwardRef<ComposerHandle, ComposerProps>(function Composer(
  {
    thread,
    dmBot,
    members,
    allBots,
    botsById,
    skills,
    activeRuns,
    onSend,
    onStop,
    onOpenBotSettings,
  },
  ref,
) {
  const reduced = useReducedMotion();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [autocomplete, setAutocomplete] = useState<AutocompleteState>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [caretAnchor, setCaretAnchor] = useState<{ x: number; y: number } | null>(null);

  // Popover & dialog states
  const [toOpen, setToOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [modelDraft, setModelDraft] = useState("");
  const [savingModel, setSavingModel] = useState(false);
  const [permOpen, setPermOpen] = useState(false);
  const [confirmFullOpen, setConfirmFullOpen] = useState(false);
  const [savingPerm, setSavingPerm] = useState(false);

  const hasActiveRun = activeRuns.length > 0;

  useImperativeHandle(ref, () => ({
    focus: () => {
      textareaRef.current?.focus();
    },
    setDraftText: (text: string) => {
      setDraft(text);
      setAutocomplete(null);
      requestAnimationFrame(() => {
        const ta = textareaRef.current;
        if (ta) {
          ta.focus();
          ta.setSelectionRange(text.length, text.length);
        }
      });
    },
  }));

  // Reset transient popovers when switching threads
  useEffect(() => {
    setAutocomplete(null);
    setToOpen(false);
    setModelOpen(false);
    setPermOpen(false);
    setConfirmFullOpen(false);
    textareaRef.current?.focus();
  }, [thread.id]);

  // Auto-grow textarea between 1 and 10 lines
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    const style = window.getComputedStyle(ta);
    const lineHeight = Number.parseFloat(style.lineHeight) || 22;
    const paddingY =
      (Number.parseFloat(style.paddingTop) || 0) +
      (Number.parseFloat(style.paddingBottom) || 0);
    const maxHeight = lineHeight * 10 + paddingY;
    ta.style.height = `${Math.min(ta.scrollHeight, maxHeight)}px`;
  }, [draft]);

  // Detect mentioned bots in channel draft (for "To" chip & target bot resolution)
  const mentionedBots = useMemo(() => {
    if (thread.kind !== "channel") return [];
    const pool = members.length > 0 ? members : allBots;
    const found: Bot[] = [];
    const seen = new Set<string>();
    const re = /(?:^|\s)@([a-z0-9][a-z0-9-]{0,31})\b/gi;
    let match: RegExpExecArray | null;
    while ((match = re.exec(draft)) !== null) {
      const handle = match[1].toLowerCase();
      const bot = pool.find((b) => b.handle.toLowerCase() === handle);
      if (bot && !seen.has(bot.id)) {
        seen.add(bot.id);
        found.push(bot);
      }
    }
    return found;
  }, [thread.kind, members, allBots, draft]);

  // Target bot for model & permission chips
  const targetBot = useMemo(() => {
    if (dmBot) return dmBot;
    if (mentionedBots.length > 0) return mentionedBots[0];
    return members[0] ?? null;
  }, [dmBot, mentionedBots, members]);

  // Sync model editor input whenever popover opens
  useEffect(() => {
    if (modelOpen && targetBot) {
      setModelDraft(targetBot.model ?? "");
    }
  }, [modelOpen, targetBot]);

  const updateAutocomplete = useCallback((value: string, caret: number) => {
    const ta = textareaRef.current;
    const before = value.slice(0, caret);

    // `/` at the start of the composer (first token, no whitespace)
    if (before.startsWith("/") && !/\s/.test(before)) {
      setAutocomplete({
        kind: "skill",
        start: 0,
        end: caret,
        query: before.slice(1).toLowerCase(),
      });
      setActiveIndex(0);
      if (ta) setCaretAnchor(computeCaretAnchor(ta, 0));
      return;
    }

    // `@` preceded by start of string or whitespace
    const mentionMatch = before.match(/(^|\s)@([a-z0-9-]*)$/i);
    if (mentionMatch) {
      const query = (mentionMatch[2] ?? "").toLowerCase();
      const start = caret - query.length - 1;
      setAutocomplete({ kind: "mention", start, end: caret, query });
      setActiveIndex(0);
      if (ta) setCaretAnchor(computeCaretAnchor(ta, start));
      return;
    }

    setAutocomplete(null);
  }, []);

  const filteredMentions = useMemo(() => {
    if (!autocomplete || autocomplete.kind !== "mention") return [];
    const pool = members.length > 0 ? members : allBots;
    return pool.filter(
      (b) =>
        b.handle.toLowerCase().includes(autocomplete.query) ||
        b.name.toLowerCase().includes(autocomplete.query),
    );
  }, [autocomplete, members, allBots]);

  const filteredSkills = useMemo(() => {
    if (!autocomplete || autocomplete.kind !== "skill") return [];
    return skills.filter(
      (s) =>
        s.name.toLowerCase().includes(autocomplete.query) ||
        s.description.toLowerCase().includes(autocomplete.query),
    );
  }, [autocomplete, skills]);

  const applyAutocomplete = useCallback(
    (insertText: string) => {
      if (!autocomplete) return;
      const next =
        draft.slice(0, autocomplete.start) + insertText + draft.slice(autocomplete.end);
      const nextCaret = autocomplete.start + insertText.length;
      setDraft(next);
      setAutocomplete(null);
      requestAnimationFrame(() => {
        const ta = textareaRef.current;
        if (ta) {
          ta.focus();
          ta.setSelectionRange(nextCaret, nextCaret);
        }
      });
    },
    [autocomplete, draft],
  );

  const toggleChannelMention = (bot: Bot) => {
    const token = `@${bot.handle}`;
    const re = new RegExp(`(^|\\s)@${bot.handle}\\b\\s*`, "i");
    let next: string;
    if (re.test(draft)) {
      next = draft.replace(re, "$1").replace(/^\s+/, "");
    } else {
      const trimmed = draft.trimStart();
      next = trimmed ? `${token} ${trimmed}` : `${token} `;
    }
    setDraft(next);
    requestAnimationFrame(() => {
      const ta = textareaRef.current;
      if (ta) {
        ta.focus();
        ta.setSelectionRange(next.length, next.length);
      }
    });
  };

  const handleSend = async () => {
    const trimmed = draft.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setAutocomplete(null);
    const prev = draft;
    setDraft("");
    const ok = await onSend(trimmed);
    setSending(false);
    if (!ok) {
      setDraft(prev);
    }
    textareaRef.current?.focus();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (autocomplete) {
      const count =
        autocomplete.kind === "mention"
          ? filteredMentions.length
          : filteredSkills.length;

      if (count > 0) {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          setActiveIndex((i) => (i + 1) % count);
          return;
        }
        if (e.key === "ArrowUp") {
          e.preventDefault();
          setActiveIndex((i) => (i - 1 + count) % count);
          return;
        }
        if (e.key === "Enter" || e.key === "Tab") {
          e.preventDefault();
          const idx = Math.min(activeIndex, count - 1);
          if (autocomplete.kind === "mention") {
            const bot = filteredMentions[idx];
            if (bot) applyAutocomplete(`@${bot.handle} `);
          } else {
            const skill = filteredSkills[idx];
            if (skill) applyAutocomplete(`/${skill.name} `);
          }
          return;
        }
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setAutocomplete(null);
        return;
      }
    }

    // Esc with an empty composer stops the running reply
    if (e.key === "Escape" && !draft.trim() && hasActiveRun) {
      e.preventDefault();
      e.stopPropagation();
      onStop();
      return;
    }

    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void handleSend();
    }
  };

  const saveModel = async (nextModel: string | null) => {
    if (!targetBot || savingModel) return;
    setSavingModel(true);
    try {
      await crewStore.updateBot(targetBot.id, { model: nextModel });
      setModelOpen(false);
    } finally {
      setSavingModel(false);
    }
  };

  const handleModelSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = modelDraft.trim();
    void saveModel(cleaned || null);
  };

  const applyPermission = async (nextPerm: PermissionLevel) => {
    if (!targetBot || savingPerm) return;
    if (nextPerm === targetBot.permission) {
      setPermOpen(false);
      return;
    }
    if (nextPerm === "full") {
      setPermOpen(false);
      setConfirmFullOpen(true);
      return;
    }
    setSavingPerm(true);
    try {
      await crewStore.updateBot(targetBot.id, { permission: nextPerm });
      setPermOpen(false);
    } finally {
      setSavingPerm(false);
    }
  };

  const confirmFullPermission = async () => {
    if (!targetBot || savingPerm) return;
    setSavingPerm(true);
    try {
      await crewStore.updateBot(targetBot.id, { permission: "full" });
      setConfirmFullOpen(false);
    } finally {
      setSavingPerm(false);
    }
  };

  const placeholder =
    thread.kind === "dm" && dmBot
      ? `Message ${dmBot.name}… (/ for skills)`
      : `Message #${thread.name}… (@ to mention, / for skills)`;

  const showStopButton = hasActiveRun && !draft.trim();
  const providerConfig = targetBot ? PROVIDER_MODEL_CONFIG[targetBot.provider] : null;
  const dmBotRunning = dmBot
    ? activeRuns.some((r) => r.botId === dmBot.id)
    : false;

  const permLabel =
    targetBot?.permission === "read-only"
      ? "Read-only"
      : targetBot?.permission === "full"
        ? "Full"
        : "Workspace";

  return (
    <div className="px-6 pb-4 pt-2 shrink-0 bg-app">
      <div className="max-w-[760px] mx-auto">
        {/* Live RunBar above the composer */}
        <RunBar
          activeRuns={activeRuns}
          botsById={botsById}
          onStop={onStop}
        />

        {/* Autocomplete anchored Popovers */}
        <MentionMenu
          open={autocomplete?.kind === "mention"}
          bots={filteredMentions}
          activeIndex={activeIndex}
          anchorRef={textareaRef}
          anchorPoint={caretAnchor}
          onSelect={(bot) => applyAutocomplete(`@${bot.handle} `)}
          onHoverIndex={setActiveIndex}
          onClose={() => setAutocomplete(null)}
        />

        <SkillMenu
          open={autocomplete?.kind === "skill"}
          skills={filteredSkills}
          activeIndex={activeIndex}
          anchorRef={textareaRef}
          anchorPoint={caretAnchor}
          onSelect={(skill) => applyAutocomplete(`/${skill.name} `)}
          onHoverIndex={setActiveIndex}
          onClose={() => setAutocomplete(null)}
        />

        {/* T3-style 12px-radius composer card */}
        <div className="rounded-[12px] bg-surface border border-default focus-within:border-strong transition-colors duration-[140ms]">
          <div className="px-3.5 pt-3 pb-1.5">
            <textarea
              ref={textareaRef}
              rows={1}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                updateAutocomplete(
                  e.target.value,
                  e.target.selectionStart ?? e.target.value.length,
                );
              }}
              onClick={(e) => {
                const ta = e.currentTarget;
                updateAutocomplete(ta.value, ta.selectionStart ?? ta.value.length);
              }}
              onKeyDown={handleKeyDown}
              placeholder={placeholder}
              aria-label="Message composer"
              className="w-full bg-transparent text-[14px] leading-[1.55] text-primary placeholder:text-muted resize-none focus:outline-none focus-visible:outline-none overflow-y-auto"
            />
          </div>

          {/* Bottom composer toolbar */}
          <div className="px-2.5 pb-2 pt-1 flex items-center justify-between gap-2">
            {/* Left chips: Target (DM bot / Channel To), Model, Permission */}
            <div className="flex items-center flex-wrap gap-1.5 min-w-0">
              {thread.kind === "dm" && dmBot ? (
                <Tooltip content={`Configure ${dmBot.name}`} side="top">
                  <button
                    type="button"
                    onClick={() => onOpenBotSettings(dmBot)}
                    aria-label={`${dmBot.name} bot settings`}
                    className="inline-flex items-center gap-1.5 h-6 px-2 rounded-[6px] bg-elevated/70 hover:bg-hover border border-subtle text-[12px] font-medium text-primary cursor-pointer transition-colors duration-[90ms] max-w-[160px]"
                  >
                    <Orb
                      seed={dmBot.handle}
                      hue={botHue(dmBot)}
                      size={14}
                      state={dmBotRunning ? "running" : "idle"}
                    />
                    <span className="truncate">{dmBot.name}</span>
                  </button>
                </Tooltip>
              ) : (
                <Popover
                  open={toOpen}
                  onOpenChange={setToOpen}
                  side="top"
                  align="start"
                  aria-label="Select mention targets"
                  className="w-[260px] p-1.5"
                  trigger={
                    <button
                      type="button"
                      aria-label="Select bots to mention"
                      className={cn(
                        "inline-flex items-center gap-1.5 h-6 px-2 rounded-[6px] border text-[12px] cursor-pointer transition-colors duration-[90ms]",
                        mentionedBots.length > 0
                          ? "bg-elevated border-default text-primary"
                          : "bg-elevated/60 hover:bg-hover border-subtle text-secondary hover:text-primary",
                      )}
                    >
                      <span className="text-muted text-[11px]">To</span>
                      {mentionedBots.length > 0 ? (
                        <span className="inline-flex items-center gap-1">
                          {mentionedBots.slice(0, 3).map((b) => (
                            <span
                              key={b.id}
                              className="inline-flex items-center gap-1 font-mono text-[11.5px]"
                            >
                              <Orb seed={b.handle} hue={botHue(b)} size={13} />
                              <span>@{b.handle}</span>
                            </span>
                          ))}
                          {mentionedBots.length > 3 && (
                            <span className="text-[11px] text-muted">
                              +{mentionedBots.length - 3}
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-secondary">
                          <AtSign size={11} strokeWidth={1.75} className="text-muted" />
                          <span>Mention</span>
                        </span>
                      )}
                      <ChevronDown size={11} strokeWidth={1.75} className="text-muted" />
                    </button>
                  }
                >
                  <div className="px-2 py-1 text-meta text-muted">Channel members</div>
                  <div className="space-y-0.5 max-h-52 overflow-y-auto">
                    {members.map((bot) => {
                      const active = mentionedBots.some((m) => m.id === bot.id);
                      return (
                        <button
                          key={bot.id}
                          type="button"
                          onClick={() => toggleChannelMention(bot)}
                          className={cn(
                            "w-full px-2 py-1.5 rounded-[5px] flex items-center justify-between gap-2 text-left text-[12px] cursor-pointer transition-colors duration-[90ms]",
                            active
                              ? "bg-hover text-primary"
                              : "text-secondary hover:bg-hover hover:text-primary",
                          )}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <Orb seed={bot.handle} hue={botHue(bot)} size={16} />
                            <span className="font-medium text-primary truncate">{bot.name}</span>
                            <span className="font-mono text-[11px] text-muted truncate">
                              @{bot.handle}
                            </span>
                          </span>
                          {active && <Check size={13} strokeWidth={2} className="text-primary shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </Popover>
              )}

              {/* Model chip */}
              {targetBot && providerConfig && (
                <Popover
                  open={modelOpen}
                  onOpenChange={setModelOpen}
                  side="top"
                  align="start"
                  aria-label="Edit bot model"
                  className="w-[300px] p-3"
                  trigger={
                    <button
                      type="button"
                      data-composer-chip="model"
                      aria-label={`Model for ${targetBot.name}: ${targetBot.model || "Default"}`}
                      className="inline-flex items-center gap-1.5 h-6 px-2 rounded-[6px] bg-elevated/60 hover:bg-hover border border-subtle text-[11.5px] text-secondary hover:text-primary cursor-pointer transition-colors duration-[90ms] max-w-[180px]"
                    >
                      <ProviderLogo
                        provider={targetBot.provider}
                        className="w-3 h-3 text-muted shrink-0"
                      />
                      <span className="font-mono truncate">
                        {targetBot.model || "Default"}
                      </span>
                      <ChevronDown size={11} strokeWidth={1.75} className="text-muted shrink-0" />
                    </button>
                  }
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-medium text-primary truncate">
                        Model · {targetBot.name}
                      </span>
                      <ProviderBadge provider={targetBot.provider} compact />
                    </div>

                    <form onSubmit={handleModelSubmit} className="flex items-center gap-1.5">
                      <Input
                        size="sm"
                        mono
                        autoFocus
                        value={modelDraft}
                        onChange={(e) => setModelDraft(e.target.value)}
                        placeholder={providerConfig.placeholder}
                        aria-label="Model identifier"
                      />
                      <Button
                        type="submit"
                        variant="primary"
                        size="sm"
                        loading={savingModel}
                      >
                        Save
                      </Button>
                    </form>

                    {providerConfig.suggestions.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-meta text-[10px] text-muted">Suggestions</div>
                        <div className="space-y-0.5">
                          {providerConfig.suggestions.map((s) => {
                            const selected = (targetBot.model ?? "") === s.value;
                            return (
                              <button
                                key={s.value}
                                type="button"
                                disabled={savingModel}
                                onClick={() => void saveModel(s.value)}
                                className={cn(
                                  "w-full px-2 py-1.5 rounded-[5px] flex items-center justify-between gap-2 text-left text-[12px] cursor-pointer transition-colors duration-[90ms]",
                                  selected
                                    ? "bg-hover text-primary"
                                    : "text-secondary hover:bg-hover hover:text-primary",
                                )}
                              >
                                <span className="min-w-0">
                                  <span className="font-mono font-medium text-primary">
                                    {s.label}
                                  </span>
                                  {s.hint && (
                                    <span className="ml-2 text-[11px] text-muted">
                                      {s.hint}
                                    </span>
                                  )}
                                </span>
                                {selected && (
                                  <Check size={13} strokeWidth={2} className="text-primary shrink-0" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-subtle">
                      <span className="text-[11px] text-muted leading-snug">
                        {providerConfig.helperText}
                      </span>
                      {targetBot.model && (
                        <button
                          type="button"
                          disabled={savingModel}
                          onClick={() => void saveModel(null)}
                          className="text-[11px] font-medium text-secondary hover:text-primary shrink-0 cursor-pointer"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                  </div>
                </Popover>
              )}

              {/* Permission chip */}
              {targetBot && (
                <Popover
                  open={permOpen}
                  onOpenChange={setPermOpen}
                  side="top"
                  align="start"
                  aria-label="Change bot permission"
                  className="w-[260px] p-1.5"
                  trigger={
                    <button
                      type="button"
                      data-composer-chip="permission"
                      aria-label={`Permission for ${targetBot.name}: ${permLabel}`}
                      className={cn(
                        "inline-flex items-center gap-1.5 h-6 px-2 rounded-[6px] border text-[11.5px] font-medium cursor-pointer transition-colors duration-[90ms]",
                        targetBot.permission === "full"
                          ? "bg-warning-soft text-warning-text border-warning-border hover:bg-warning/20"
                          : "bg-elevated/60 hover:bg-hover border-subtle text-secondary hover:text-primary",
                      )}
                    >
                      {targetBot.permission === "full" ? (
                        <ShieldAlert size={11.5} strokeWidth={1.75} />
                      ) : targetBot.permission === "workspace" ? (
                        <ShieldCheck size={11.5} strokeWidth={1.75} className="text-muted" />
                      ) : (
                        <Shield size={11.5} strokeWidth={1.75} className="text-muted" />
                      )}
                      <span>{permLabel}</span>
                      <ChevronDown size={11} strokeWidth={1.75} className="opacity-70" />
                    </button>
                  }
                >
                  <div className="px-2 py-1 text-meta text-muted">
                    Permission · {targetBot.name}
                  </div>
                  <div className="space-y-0.5">
                    {PERMISSION_META.map((opt) => {
                      const selected = targetBot.permission === opt.id;
                      const isFull = opt.id === "full";
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={savingPerm}
                          onClick={() => void applyPermission(opt.id)}
                          className={cn(
                            "w-full px-2 py-1.5 rounded-[5px] flex items-start justify-between gap-2 text-left cursor-pointer transition-colors duration-[90ms]",
                            selected
                              ? isFull
                                ? "bg-warning-soft text-warning-text"
                                : "bg-hover text-primary"
                              : isFull
                                ? "text-warning-text/90 hover:bg-warning-soft"
                                : "text-secondary hover:bg-hover hover:text-primary",
                          )}
                        >
                          <div className="min-w-0">
                            <div className="text-[12px] font-medium leading-tight">
                              {opt.label}
                            </div>
                            <div className="text-[11px] opacity-75 mt-0.5 leading-snug">
                              {opt.desc}
                            </div>
                          </div>
                          {selected && (
                            <Check size={13} strokeWidth={2} className="shrink-0 mt-0.5" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </Popover>
              )}
            </div>

            {/* Right: Send (arrow) morphing into Stop (square) while running */}
            <div className="flex items-center gap-1.5 shrink-0">
              <Tooltip
                content={showStopButton ? "Stop reply" : "Send message"}
                shortcut={showStopButton ? "esc" : "enter"}
                side="top"
              >
                <button
                  type="button"
                  data-composer-action={showStopButton ? "stop" : "send"}
                  aria-label={showStopButton ? "Stop running reply" : "Send message"}
                  disabled={!showStopButton && (!draft.trim() || sending)}
                  onClick={() => {
                    if (showStopButton) onStop();
                    else void handleSend();
                  }}
                  className={cn(
                    "w-7 h-7 rounded-[7px] inline-flex items-center justify-center shrink-0 cursor-pointer",
                    "transition-colors duration-[90ms] disabled:opacity-35 disabled:pointer-events-none",
                    showStopButton
                      ? "bg-danger-soft hover:bg-danger/20 text-danger-text border border-danger-border"
                      : "btn-plate bg-accent hover:bg-accent-hover text-accent-fg border border-transparent",
                  )}
                >
                  <AnimatePresence mode="wait" initial={false}>
                    {showStopButton ? (
                      <motion.span
                        key="stop"
                        initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.72 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.72 }}
                        transition={{
                          duration: reduced ? DURATIONS.reducedFade : 0.12,
                          ease: EASE_OUT,
                        }}
                        className="inline-flex"
                      >
                        <Square size={11} strokeWidth={2} fill="currentColor" />
                      </motion.span>
                    ) : (
                      <motion.span
                        key="send"
                        initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.72 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.72 }}
                        transition={{
                          duration: reduced ? DURATIONS.reducedFade : 0.12,
                          ease: EASE_OUT,
                        }}
                        className="inline-flex"
                      >
                        <ArrowUp size={15} strokeWidth={2} />
                      </motion.span>
                    )}
                  </AnimatePresence>
                </button>
              </Tooltip>
            </div>
          </div>
        </div>
      </div>

      {/* Confirmation dialog before enabling Full permission */}
      <ConfirmDialog
        open={confirmFullOpen}
        onClose={() => setConfirmFullOpen(false)}
        onConfirm={confirmFullPermission}
        title={
          targetBot
            ? `Enable Full permission for ${targetBot.name}?`
            : "Enable Full permission?"
        }
        description="Full permission bypasses CLI approval prompts and sandbox limits, allowing unrestricted command execution and file writes outside the workspace. Only enable this for trusted prompts."
        confirmLabel="Enable Full permission"
        cancelLabel="Cancel"
        danger={false}
        loading={savingPerm}
      />
    </div>
  );
});
