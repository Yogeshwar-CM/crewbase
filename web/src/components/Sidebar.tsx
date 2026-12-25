import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Activity,
  BookOpen,
  ChevronRight,
  Clock,
  Columns2,
  Hash,
  Library,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import {
  crewStore,
  formatSessionTitle,
  getBotSessions,
  SIDEBAR_DEFAULT_WIDTH,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
} from "../store";
import type { ActiveView, Bot, RoutineView, Skill, Thread } from "../types";
import { Orb, botHue, botHueStyle, type OrbState } from "./Orb";
import { ProviderLogo } from "./ProviderBadge";
import { BotStepLine } from "./BotStep";
import {
  Button,
  cn,
  DURATIONS,
  EASE_OUT,
  IconButton,
  Menu,
  Spinner,
  SPRING_LAYOUT,
  useReducedMotion,
  type MenuEntry,
} from "./ui";

const EXPANDED_BOTS_KEY = "crewbase.ui.expandedBots";

function loadExpandedBots(): Record<string, boolean> {
  try {
    const raw = window.localStorage.getItem(EXPANDED_BOTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") return parsed as Record<string, boolean>;
    }
  } catch {
    // ignore
  }
  return {};
}

function saveExpandedBots(map: Record<string, boolean>): void {
  try {
    window.localStorage.setItem(EXPANDED_BOTS_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export interface SidebarProps {
  open: boolean;
  width: number;
  mobileOpen: boolean;
  bots: Bot[];
  threads: Thread[];
  routines: RoutineView[];
  skills: Skill[];
  runningBotIds: Set<string>;
  failedBotIds: Set<string>;
  unreadThreadIds: Record<string, boolean>;
  openThreadIds?: Set<string>;
  activeView: ActiveView;
  onWidthChange: (width: number) => void;
  onCloseMobile: () => void;
  onSelectThread: (threadId: string, openInSplit?: boolean) => void;
  onCreateSession: (bot: Bot) => void;
  onDeleteSession: (session: Thread, bot: Bot) => void;
  onOpenNewBot: () => void;
  onOpenNewChannel: () => void;
  onOpenBotSettings: (bot: Bot) => void;
  onOpenChannelSettings: (thread: Thread) => void;
  onSelectNav: (kind: "routines" | "skills" | "settings" | "usage" | "library") => void;
}

type ContextTarget =
  | { kind: "session"; session: Thread; bot: Bot; canDelete: boolean }
  | { kind: "bot"; bot: Bot }
  | { kind: "channel"; channel: Thread };

export function Sidebar({
  open,
  width,
  mobileOpen,
  bots,
  threads,
  routines,
  skills,
  runningBotIds,
  failedBotIds,
  unreadThreadIds,
  openThreadIds,
  activeView,
  onWidthChange,
  onCloseMobile,
  onSelectThread,
  onCreateSession,
  onDeleteSession,
  onOpenNewBot,
  onOpenNewChannel,
  onOpenBotSettings,
  onOpenChannelSettings,
  onSelectNav,
}: SidebarProps) {
  const reduced = useReducedMotion();
  const [dragging, setDragging] = useState(false);
  const [expandedMap, setExpandedMap] = useState<Record<string, boolean>>(() => loadExpandedBots());

  // Inline session rename state
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const renameInputRef = useRef<HTMLInputElement | null>(null);

  // Context menu (right-click or ⋯ button)
  const [contextMenu, setContextMenu] = useState<{
    target: ContextTarget;
    point: { x: number; y: number };
  } | null>(null);

  const activeThreadId = activeView.kind === "thread" ? activeView.threadId : null;
  const channels = useMemo(() => threads.filter((t) => t.kind === "channel"), [threads]);
  const enabledRoutinesCount = useMemo(
    () => routines.filter((r) => r.enabled).length,
    [routines],
  );

  // Auto-expand the bot whose session is currently active (if user hasn't explicitly collapsed it)
  useEffect(() => {
    if (!activeThreadId) return;
    const activeThread = threads.find((t) => t.id === activeThreadId);
    if (activeThread?.kind === "dm" && activeThread.botIds[0]) {
      const botId = activeThread.botIds[0];
      setExpandedMap((prev) => {
        if (prev[botId] !== undefined) return prev;
        const next = { ...prev, [botId]: true };
        saveExpandedBots(next);
        return next;
      });
    }
  }, [activeThreadId, threads]);

  // Focus & select inline rename input when entering rename mode
  useEffect(() => {
    if (!renamingId) return;
    const raf = requestAnimationFrame(() => {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    });
    return () => cancelAnimationFrame(raf);
  }, [renamingId]);

  const isBotExpanded = useCallback(
    (botId: string, index: number, sessionCount: number): boolean => {
      if (expandedMap[botId] !== undefined) return expandedMap[botId];
      // Default expand the first bot or any bot that already has multiple sessions
      return index === 0 || sessionCount > 1;
    },
    [expandedMap],
  );

  const toggleBotExpanded = useCallback((botId: string, currentlyExpanded: boolean) => {
    setExpandedMap((prev) => {
      const next = { ...prev, [botId]: !currentlyExpanded };
      saveExpandedBots(next);
      return next;
    });
  }, []);

  const expandBot = useCallback((botId: string) => {
    setExpandedMap((prev) => {
      if (prev[botId]) return prev;
      const next = { ...prev, [botId]: true };
      saveExpandedBots(next);
      return next;
    });
  }, []);

  const beginRename = useCallback((session: Thread, bot: Bot) => {
    setRenamingId(session.id);
    setRenameDraft(formatSessionTitle(session, bot));
  }, []);

  const commitRename = useCallback(
    async (session: Thread, bot: Bot) => {
      const trimmed = renameDraft.trim();
      setRenamingId(null);
      if (!trimmed || trimmed === formatSessionTitle(session, bot)) return;
      await crewStore.renameSession(session.id, trimmed);
    },
    [renameDraft],
  );

  const cancelRename = useCallback(() => {
    setRenamingId(null);
    setRenameDraft("");
  }, []);

  // Drag resize handle (1:1, no lag)
  const startResize = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      setDragging(true);
      const startX = e.clientX;
      const startWidth = width;

      const onMove = (ev: MouseEvent) => {
        const next = Math.max(
          SIDEBAR_MIN_WIDTH,
          Math.min(SIDEBAR_MAX_WIDTH, startWidth + (ev.clientX - startX)),
        );
        onWidthChange(next);
      };

      const onUp = () => {
        setDragging(false);
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };

      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [width, onWidthChange],
  );

  const contextMenuItems = useMemo((): MenuEntry[] => {
    if (!contextMenu) return [];
    const { target } = contextMenu;

    if (target.kind === "session") {
      const { session, bot, canDelete } = target;
      return [
        {
          id: "split",
          label: "Open in split",
          icon: <Columns2 size={14} strokeWidth={1.75} />,
          onSelect: () => {
            onSelectThread(session.id, true);
            onCloseMobile();
          },
        },
        {
          id: "rename",
          label: "Rename session",
          icon: <Pencil size={14} strokeWidth={1.75} />,
          onSelect: () => beginRename(session, bot),
        },
        {
          id: "reset",
          label: "Reset context",
          icon: <RotateCcw size={14} strokeWidth={1.75} />,
          onSelect: () => void crewStore.resetThread(session.id),
        },
        { type: "separator" },
        {
          id: "delete",
          label: "Delete session",
          description: canDelete ? undefined : "Last session for this bot",
          icon: <Trash2 size={14} strokeWidth={1.75} />,
          danger: true,
          disabled: !canDelete,
          onSelect: () => onDeleteSession(session, bot),
        },
      ];
    }

    if (target.kind === "bot") {
      const { bot } = target;
      const latest = getBotSessions(threads, bot.id)[0];
      return [
        {
          id: "new-session",
          label: "New session",
          icon: <Plus size={14} strokeWidth={1.75} />,
          onSelect: () => {
            expandBot(bot.id);
            onCreateSession(bot);
            onCloseMobile();
          },
        },
        ...(latest
          ? [
              {
                id: "open-split",
                label: "Open in split",
                icon: <Columns2 size={14} strokeWidth={1.75} />,
                onSelect: () => {
                  onSelectThread(latest.id, true);
                  onCloseMobile();
                },
              },
            ]
          : []),
        { type: "separator" as const },
        {
          id: "settings",
          label: "Bot settings",
          icon: <SlidersHorizontal size={14} strokeWidth={1.75} />,
          onSelect: () => onOpenBotSettings(bot),
        },
      ];
    }

    const { channel } = target;
    return [
      {
        id: "open-split",
        label: "Open in split",
        icon: <Columns2 size={14} strokeWidth={1.75} />,
        onSelect: () => {
          onSelectThread(channel.id, true);
          onCloseMobile();
        },
      },
      {
        id: "settings",
        label: "Channel settings",
        icon: <SlidersHorizontal size={14} strokeWidth={1.75} />,
        onSelect: () => onOpenChannelSettings(channel),
      },
    ];
  }, [
    contextMenu,
    threads,
    onSelectThread,
    onCloseMobile,
    beginRename,
    onDeleteSession,
    expandBot,
    onCreateSession,
    onOpenBotSettings,
    onOpenChannelSettings,
  ]);

  const renderAside = (panelWidth: number, isMobileDrawer: boolean) => (
    <aside
      aria-label="Workspace sidebar"
      style={{ width: `${panelWidth}px` }}
      className="h-full flex flex-col bg-sidebar border-r border-subtle select-none shrink-0 relative"
    >
      {isMobileDrawer && (
        <div className="h-[38px] px-3 flex items-center justify-between border-b border-subtle shrink-0">
          <span className="text-[13px] font-semibold text-primary">crewbase</span>
          <IconButton
            label="Close sidebar"
            size="xs"
            icon={<X size={15} strokeWidth={1.75} />}
            onClick={onCloseMobile}
          />
        </div>
      )}

      {/* Scrollable tree: CREW + CHANNELS */}
      <div className="flex-1 overflow-y-auto py-2.5 space-y-4">
        {/* CREW tree */}
        <section aria-label="Crew">
          <div className="px-3 mb-1 flex items-center justify-between">
            <span className="text-meta text-muted">Crew</span>
            <IconButton
              label="New bot"
              tooltip="New bot"
              size="xs"
              icon={<Plus size={13} strokeWidth={1.75} />}
              onClick={() => {
                onOpenNewBot();
                onCloseMobile();
              }}
              className="w-5 h-5"
            />
          </div>

          {bots.length === 0 ? (
            <div className="px-3">
              <button
                type="button"
                onClick={() => {
                  onOpenNewBot();
                  onCloseMobile();
                }}
                className="w-full h-8 px-2.5 rounded-[6px] text-left text-[12px] text-muted hover:text-primary hover:bg-hover border border-dashed border-default transition-colors duration-[90ms] cursor-pointer"
              >
                + Create your first bot
              </button>
            </div>
          ) : (
            <ul className="list-none m-0 p-0 space-y-0.5">
              {bots.map((bot, botIndex) => {
                const sessions = getBotSessions(threads, bot.id);
                const expanded = isBotExpanded(bot.id, botIndex, sessions.length);
                const hue = botHue(bot);
                const isRunning = runningBotIds.has(bot.id);
                const isFailed = !isRunning && failedBotIds.has(bot.id);
                const hasUnread =
                  !isRunning && !isFailed && sessions.some((s) => unreadThreadIds[s.id]);
                const orbState: OrbState = isRunning
                  ? "running"
                  : isFailed
                    ? "failed"
                    : hasUnread
                      ? "unread"
                      : "idle";
                const botHasActiveSession = sessions.some((s) => s.id === activeThreadId);

                return (
                  <li key={bot.id} style={botHueStyle(hue)} className="px-1.5">
                    {/* Bot parent row (28px height, 12px outer gutter via px-1.5 + px-1.5) */}
                    <div
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setContextMenu({
                          target: { kind: "bot", bot },
                          point: { x: e.clientX, y: e.clientY },
                        });
                      }}
                      className="group/bot relative flex items-center min-h-[38px] py-1 px-1.5 rounded-[7px] hover:bg-hover transition-colors duration-[90ms]"
                    >
                      <button
                        type="button"
                        onClick={() => toggleBotExpanded(bot.id, expanded)}
                        aria-label={expanded ? `Collapse ${bot.name}` : `Expand ${bot.name}`}
                        aria-expanded={expanded}
                        className="w-4 h-4 mr-1 inline-flex items-center justify-center rounded text-muted hover:text-primary cursor-pointer shrink-0"
                      >
                        <ChevronRight
                          size={12}
                          strokeWidth={1.75}
                          className={cn(
                            "transition-transform duration-[140ms]",
                            expanded && "rotate-90",
                          )}
                        />
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          const targetSession = sessions[0];
                          if (targetSession) {
                            onSelectThread(targetSession.id, e.metaKey || e.ctrlKey);
                            onCloseMobile();
                          }
                          if (!expanded) expandBot(bot.id);
                        }}
                        className="flex items-center gap-2 min-w-0 flex-1 h-full text-left cursor-pointer"
                      >
                        <Orb seed={bot.handle} hue={hue} size={24} state={orbState} />
                        <span className="flex flex-col min-w-0 flex-1">
                          <span
                            className={cn(
                              "text-[13px] leading-[18px] truncate",
                              botHasActiveSession
                                ? "text-primary font-medium"
                                : "text-primary/90 group-hover/bot:text-primary",
                            )}
                          >
                            {bot.name}
                          </span>
                          <BotStepLine botId={bot.id} />
                        </span>
                      </button>

                      {/* Right slot: running spinner OR provider glyph (swaps to + new session on hover) */}
                      <div className="shrink-0 flex items-center ml-1">
                        {isRunning ? null : (
                          <>
                            <span className="group-hover/bot:hidden inline-flex items-center text-muted/70" title={`Runs on ${bot.provider}`}>
                              <ProviderLogo provider={bot.provider} className="w-3.5 h-3.5" />
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                expandBot(bot.id);
                                onCreateSession(bot);
                                onCloseMobile();
                              }}
                              title={`New session with ${bot.name}`}
                              aria-label={`New session with ${bot.name}`}
                              className="hidden group-hover/bot:inline-flex items-center justify-center w-5 h-5 rounded-[4px] text-muted hover:text-primary hover:bg-active cursor-pointer"
                            >
                              <Plus size={13} strokeWidth={1.75} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Bot sessions subtree */}
                    <AnimatePresence initial={false}>
                      {expanded && (
                        <motion.div
                          initial={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
                          transition={{
                            duration: reduced ? DURATIONS.reducedFade : DURATIONS.menu,
                            ease: EASE_OUT,
                          }}
                          className="overflow-hidden"
                        >
                          <ul className="list-none m-0 p-0 ml-[14px] pl-2.5 border-l border-subtle my-0.5 space-y-0.5">
                            {sessions.map((session) => {
                              const isActive = activeThreadId === session.id;
                              const isSplitOpen = Boolean(
                                openThreadIds?.has(session.id) && !isActive,
                              );
                              const isUnread = Boolean(unreadThreadIds[session.id] && !isActive);
                              const isRenaming = renamingId === session.id;
                              const title = formatSessionTitle(session, bot);
                              const canDelete = sessions.length > 1;

                              return (
                                <li
                                  key={session.id}
                                  onContextMenu={(e) => {
                                    e.preventDefault();
                                    setContextMenu({
                                      target: { kind: "session", session, bot, canDelete },
                                      point: { x: e.clientX, y: e.clientY },
                                    });
                                  }}
                                  className="group/sess relative flex items-center h-7"
                                >
                                  {isActive && (
                                    <motion.div
                                      layoutId="sidebar-active-row"
                                      transition={reduced ? { duration: 0.08 } : SPRING_LAYOUT}
                                      className="absolute inset-0 rounded-[6px] bg-active"
                                    >
                                      <span
                                        className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-full bot-accent-line"
                                        aria-hidden="true"
                                      />
                                    </motion.div>
                                  )}

                                  {isRenaming ? (
                                    <input
                                      ref={renameInputRef}
                                      type="text"
                                      value={renameDraft}
                                      onChange={(e) => setRenameDraft(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === "Enter") {
                                          e.preventDefault();
                                          void commitRename(session, bot);
                                        } else if (e.key === "Escape") {
                                          e.preventDefault();
                                          e.stopPropagation();
                                          cancelRename();
                                        }
                                      }}
                                      onBlur={() => void commitRename(session, bot)}
                                      aria-label="Rename session"
                                      maxLength={80}
                                      className="relative z-10 w-full h-6 px-2 rounded-[5px] bg-app border border-brand text-[12.5px] text-primary outline-none"
                                    />
                                  ) : (
                                    <>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          onSelectThread(session.id, e.metaKey || e.ctrlKey);
                                          onCloseMobile();
                                        }}
                                        onDoubleClick={(e) => {
                                          e.stopPropagation();
                                          beginRename(session, bot);
                                        }}
                                        title={`${title} — Double-click to rename · ⌘-click to split`}
                                        className={cn(
                                          "relative z-10 w-full h-full px-2 rounded-[6px] flex items-center gap-1.5 text-left text-[12.5px] transition-colors duration-[90ms] cursor-pointer",
                                          isActive
                                            ? "text-primary font-medium"
                                            : isSplitOpen
                                              ? "bg-elevated/55 text-primary hover:bg-hover"
                                              : "text-secondary hover:bg-hover hover:text-primary",
                                        )}
                                      >
                                        <span className="truncate flex-1">{title}</span>
                                        {isUnread && (
                                          <span
                                            className="w-1.5 h-1.5 rounded-full shrink-0 bot-accent-line group-hover/sess:hidden"
                                            aria-label="Unread"
                                          />
                                        )}
                                        {isSplitOpen && !isUnread && (
                                          <span
                                            className="w-1.5 h-1.5 rounded-full shrink-0 bg-muted/60 group-hover/sess:hidden"
                                            aria-label="Open in split"
                                          />
                                        )}
                                      </button>

                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          const rect = e.currentTarget.getBoundingClientRect();
                                          setContextMenu({
                                            target: { kind: "session", session, bot, canDelete },
                                            point: { x: rect.right, y: rect.bottom + 4 },
                                          });
                                        }}
                                        aria-label={`Session options for ${title}`}
                                        className="relative z-20 hidden group-hover/sess:inline-flex focus-visible:inline-flex items-center justify-center w-5 h-5 mr-1 rounded-[4px] text-muted hover:text-primary hover:bg-hover shrink-0 cursor-pointer"
                                      >
                                        <MoreHorizontal size={13} strokeWidth={1.75} />
                                      </button>
                                    </>
                                  )}
                                </li>
                              );
                            })}

                            {/* + New session row */}
                            <li>
                              <button
                                type="button"
                                onClick={() => {
                                  onCreateSession(bot);
                                  onCloseMobile();
                                }}
                                className="w-full h-7 px-2 rounded-[6px] flex items-center gap-1.5 text-[12px] text-muted hover:text-primary hover:bg-hover transition-colors duration-[90ms] cursor-pointer"
                              >
                                <Plus size={12.5} strokeWidth={1.75} className="shrink-0" />
                                <span>New session</span>
                              </button>
                            </li>
                          </ul>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* CHANNELS section */}
        <section aria-label="Channels">
          <div className="px-3 mb-1 flex items-center justify-between">
            <span className="text-meta text-muted">Channels</span>
            <IconButton
              label="New channel"
              tooltip="New channel"
              size="xs"
              disabled={bots.length === 0}
              icon={<Plus size={13} strokeWidth={1.75} />}
              onClick={() => {
                onOpenNewChannel();
                onCloseMobile();
              }}
              className="w-5 h-5"
            />
          </div>

          {channels.length === 0 ? (
            <div className="px-3 py-1 text-[12px] text-muted">No channels yet</div>
          ) : (
            <ul className="list-none m-0 p-0 space-y-0.5">
              {channels.map((ch) => {
                const isActive = activeThreadId === ch.id;
                const isSplitOpen = Boolean(openThreadIds?.has(ch.id) && !isActive);
                const chRunning = ch.botIds.some((id) => runningBotIds.has(id));
                const chUnread = Boolean(unreadThreadIds[ch.id] && !isActive);

                return (
                  <li
                    key={ch.id}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setContextMenu({
                        target: { kind: "channel", channel: ch },
                        point: { x: e.clientX, y: e.clientY },
                      });
                    }}
                    className="group/ch relative flex items-center h-7 px-1.5"
                  >
                    <div className="relative flex items-center w-full h-full">
                      {isActive && (
                        <motion.div
                          layoutId="sidebar-active-row"
                          transition={reduced ? { duration: 0.08 } : SPRING_LAYOUT}
                          className="absolute inset-0 rounded-[6px] bg-active"
                        />
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          onSelectThread(ch.id, e.metaKey || e.ctrlKey);
                          onCloseMobile();
                        }}
                        title={`#${ch.name} (${ch.botIds.length} bots) — ⌘-click to split`}
                        className={cn(
                          "relative z-10 w-full h-full px-1.5 rounded-[6px] flex items-center gap-2 text-left text-[13px] transition-colors duration-[90ms] cursor-pointer",
                          isActive
                            ? "text-primary font-medium"
                            : isSplitOpen
                              ? "bg-elevated/55 text-primary hover:bg-hover"
                              : "text-secondary hover:bg-hover hover:text-primary",
                        )}
                      >
                        <Hash size={13.5} strokeWidth={1.75} className="text-muted shrink-0" />
                        <span className="truncate flex-1">{ch.name}</span>

                        {chRunning ? (
                          <Spinner size={11} className="text-secondary" />
                        ) : chUnread ? (
                          <span className="w-1.5 h-1.5 rounded-full bg-primary shrink-0 group-hover/ch:hidden" />
                        ) : null}

                        <span className="hidden group-hover/ch:inline text-[11px] text-muted tabular-nums shrink-0">
                          {ch.botIds.length}
                        </span>
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* Footer nav: Routines, Skills, Settings + New bot */}
      <nav
        aria-label="Workspace navigation"
        className="px-1.5 py-2 border-t border-subtle space-y-0.5 shrink-0"
      >
        {(
          [
            {
              kind: "routines" as const,
              label: "Routines",
              Icon: Clock,
              count: enabledRoutinesCount,
            },
            {
              kind: "skills" as const,
              label: "Skills",
              Icon: BookOpen,
              count: skills.length,
            },
            {
              kind: "library" as const,
              label: "Library",
              Icon: Library,
              count: 0,
            },
            {
              kind: "usage" as const,
              label: "Usage",
              Icon: Activity,
              count: 0,
            },
            {
              kind: "settings" as const,
              label: "Settings",
              Icon: Settings,
              count: 0,
            },
          ] as const
        ).map(({ kind, label, Icon, count }) => {
          const isActive = activeView.kind === kind;
          return (
            <div key={kind} className="relative h-7">
              {isActive && (
                <motion.div
                  layoutId="sidebar-active-row"
                  transition={reduced ? { duration: 0.08 } : SPRING_LAYOUT}
                  className="absolute inset-0 rounded-[6px] bg-active"
                />
              )}
              <button
                type="button"
                onClick={() => {
                  onSelectNav(kind);
                  onCloseMobile();
                }}
                className={cn(
                  "relative z-10 w-full h-full px-2 rounded-[6px] flex items-center gap-2 text-[13px] transition-colors duration-[90ms] cursor-pointer",
                  isActive
                    ? "text-primary font-medium"
                    : "text-secondary hover:bg-hover hover:text-primary",
                )}
              >
                <Icon size={14} strokeWidth={1.75} className="text-muted shrink-0" />
                <span className="flex-1 text-left truncate">{label}</span>
                {count > 0 && (
                  <span className="text-[11px] text-muted tabular-nums">{count}</span>
                )}
              </button>
            </div>
          );
        })}

        <div className="pt-1.5 px-0.5">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              onOpenNewBot();
              onCloseMobile();
            }}
            leftIcon={<Plus size={13.5} strokeWidth={1.75} />}
            className="w-full justify-center"
          >
            New bot
          </Button>
        </div>
      </nav>

      {/* Right-edge resize handle (desktop only) */}
      {!isMobileDrawer && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize sidebar"
          onMouseDown={startResize}
          onDoubleClick={() => onWidthChange(SIDEBAR_DEFAULT_WIDTH)}
          title="Drag to resize · Double-click to reset"
          className={cn(
            "absolute top-0 right-0 bottom-0 w-[4px] -mr-[2px] cursor-col-resize z-20 transition-colors duration-[90ms]",
            dragging ? "bg-brand/60" : "hover:bg-strong/70",
          )}
        />
      )}
    </aside>
  );

  return (
    <>
      {/* Desktop collapsible sidebar with fixed inner width (never reflows mid-animation) */}
      <motion.div
        initial={false}
        animate={{ width: open ? width : 0 }}
        transition={
          dragging
            ? { duration: 0 }
            : {
                duration: reduced ? DURATIONS.reducedFade : DURATIONS.panel,
                ease: EASE_OUT,
              }
        }
        aria-hidden={!open}
        inert={!open}
        className="hidden md:block h-full shrink-0 overflow-hidden bg-sidebar"
      >
        {renderAside(width, false)}
      </motion.div>

      {/* Mobile slide-over drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduced ? DURATIONS.reducedFade : DURATIONS.panel, ease: EASE_OUT }}
            className="md:hidden fixed inset-0 z-50 flex bg-overlay backdrop-blur-[2px]"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) onCloseMobile();
            }}
          >
            <motion.div
              initial={reduced ? { opacity: 0 } : { x: -24, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={reduced ? { opacity: 0 } : { x: -24, opacity: 0 }}
              transition={{ duration: reduced ? DURATIONS.reducedFade : DURATIONS.panel, ease: EASE_OUT }}
              className="h-full"
            >
              {renderAside(268, true)}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Shared anchored Context Menu */}
      <Menu
        open={Boolean(contextMenu)}
        onOpenChange={(next) => {
          if (!next) setContextMenu(null);
        }}
        anchorPoint={contextMenu?.point ?? null}
        items={contextMenuItems}
        width={204}
        aria-label="Sidebar item options"
      />
    </>
  );
}
