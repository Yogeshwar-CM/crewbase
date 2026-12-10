import type { SseStatus } from "../api";
import type { ActiveView, Bot, RoutineView, Skill, Thread } from "../types";
import {
  ClockIcon,
  CloseIcon,
  CrewLogo,
  GearIcon,
  HashIcon,
  PlusIcon,
  SparklesIcon,
  SplitRightIcon,
} from "./Icons";
import { BotAvatar } from "./BotAvatar";
import { ProviderBadge } from "./ProviderBadge";

interface SidebarProps {
  bots: Bot[];
  threads: Thread[];
  routines: RoutineView[];
  skills: Skill[];
  runningBotIds: Set<string>;
  openThreadIds?: Set<string>;
  activeView: ActiveView;
  sseStatus: SseStatus;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onSelectBotDm: (bot: Bot, openInSplit?: boolean) => void;
  onSelectThread: (threadId: string, openInSplit?: boolean) => void;
  onOpenNewBot: () => void;
  onOpenNewChannel: () => void;
  onSelectNav: (kind: "routines" | "skills" | "settings") => void;
}

export function Sidebar({
  bots,
  threads,
  routines,
  skills,
  runningBotIds,
  openThreadIds,
  activeView,
  sseStatus,
  mobileOpen,
  onCloseMobile,
  onSelectBotDm,
  onSelectThread,
  onOpenNewBot,
  onOpenNewChannel,
  onSelectNav,
}: SidebarProps) {
  const channels = threads.filter((t) => t.kind === "channel");
  const enabledRoutinesCount = routines.filter((r) => r.enabled).length;

  const activeThreadId = activeView.kind === "thread" ? activeView.threadId : null;

  const isBotDmActive = (bot: Bot) => {
    if (!activeThreadId) return false;
    const dm = threads.find(
      (t) => t.kind === "dm" && t.botIds.length === 1 && t.botIds[0] === bot.id,
    );
    return dm?.id === activeThreadId;
  };

  const statusColor =
    sseStatus === "connected"
      ? "bg-success"
      : sseStatus === "reconnecting" || sseStatus === "connecting"
        ? "bg-amber-400 animate-pulse"
        : "bg-fg-muted/40";

  const statusTitle =
    sseStatus === "connected"
      ? "Live updates connected"
      : sseStatus === "reconnecting"
        ? "Reconnecting to event stream…"
        : sseStatus === "connecting"
          ? "Connecting…"
          : "Disconnected";

  const isMacDesktop =
    typeof window !== "undefined" &&
    (window as { crewbaseDesktop?: { platform?: string } }).crewbaseDesktop?.platform === "darwin";

  const content = (
    <aside className="w-[256px] shrink-0 h-full flex flex-col bg-sidebar border-r border-border-subtle select-none">
      {/* Brand header */}
      <div
        className={`h-12 ${isMacDesktop ? "pl-[78px] pr-3.5" : "px-3.5"} flex items-center justify-between border-b border-border-subtle shrink-0 app-drag`}
      >
        <div className="flex items-center gap-2 min-w-0 app-no-drag">
          <CrewLogo className="w-5 h-5 text-fg shrink-0" />
          <span className="text-[14px] font-semibold tracking-tight text-fg truncate">
            crewbase
          </span>
        </div>
        <div className="flex items-center gap-2 app-no-drag">
          <span
            className={`w-2 h-2 rounded-full ${statusColor}`}
            title={statusTitle}
            aria-label={statusTitle}
          />
          {mobileOpen && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="md:hidden p-1 rounded text-fg-muted hover:text-fg hover:bg-hover"
              aria-label="Close sidebar"
            >
              <CloseIcon className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable sections: Bots + Channels */}
      <div className="flex-1 overflow-y-auto px-2 py-3 space-y-5">
        {/* Bots section */}
        <div>
          <div className="px-2 mb-1 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
              Bots
            </span>
            <button
              type="button"
              onClick={onOpenNewBot}
              className="p-0.5 rounded text-fg-muted hover:text-fg hover:bg-hover transition-colors"
              title="New bot"
              aria-label="New bot"
            >
              <PlusIcon className="w-3.5 h-3.5" />
            </button>
          </div>

          {bots.length === 0 ? (
            <button
              type="button"
              onClick={onOpenNewBot}
              className="w-full px-2.5 py-2 rounded-lg text-left text-xs text-fg-muted hover:text-fg hover:bg-hover border border-dashed border-border-default transition-colors"
            >
              + Create your first bot
            </button>
          ) : (
            <ul className="space-y-0.5 list-none m-0 p-0">
              {bots.map((bot) => {
                const active = isBotDmActive(bot);
                const dm = threads.find(
                  (t) => t.kind === "dm" && t.botIds.length === 1 && t.botIds[0] === bot.id,
                );
                const isOpenInSplit = Boolean(dm && openThreadIds?.has(dm.id) && !active);
                const isRunning = runningBotIds.has(bot.id);
                return (
                  <li key={bot.id} className="group/item relative flex items-center">
                    <button
                      type="button"
                      onClick={(e) => {
                        onSelectBotDm(bot, e.metaKey || e.ctrlKey);
                        onCloseMobile();
                      }}
                      title={`${bot.name} (@${bot.handle}) — ⌘-click to open in split`}
                      className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left transition-colors ${
                        active
                          ? "bg-active text-fg font-medium"
                          : isOpenInSplit
                            ? "bg-elevated/60 text-fg hover:bg-hover"
                            : "text-fg-secondary hover:bg-hover hover:text-fg"
                      }`}
                    >
                      <span className="relative shrink-0">
                        <BotAvatar icon={bot.emoji} name={bot.name} provider={bot.provider} size="sm" />
                        {isRunning && (
                          <span
                            className="absolute -top-0.5 -right-0.5 flex h-2 w-2"
                            title="Running"
                          >
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-success opacity-75" />
                            <span className="relative inline-flex rounded-full h-2 w-2 bg-success" />
                          </span>
                        )}
                      </span>
                      <span className="text-[13px] truncate flex-1">{bot.name}</span>
                      <span className="group-hover/item:hidden">
                        <ProviderBadge provider={bot.provider} compact />
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectBotDm(bot, true);
                        onCloseMobile();
                      }}
                      title={`Open ${bot.name} in split pane`}
                      className="hidden group-hover/item:flex absolute right-1.5 p-1 rounded bg-elevated hover:bg-active border border-border-subtle text-fg-secondary hover:text-fg transition-colors"
                    >
                      <SplitRightIcon className="w-3 h-3" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Channels section */}
        <div>
          <div className="px-2 mb-1 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
              Channels
            </span>
            <button
              type="button"
              onClick={onOpenNewChannel}
              disabled={bots.length === 0}
              className="p-0.5 rounded text-fg-muted hover:text-fg hover:bg-hover disabled:opacity-35 transition-colors"
              title="New channel"
              aria-label="New channel"
            >
              <PlusIcon className="w-3.5 h-3.5" />
            </button>
          </div>

          {channels.length === 0 ? (
            <div className="px-2 py-1.5 text-xs text-fg-muted">
              No channels yet
            </div>
          ) : (
            <ul className="space-y-0.5 list-none m-0 p-0">
              {channels.map((ch) => {
                const active = activeThreadId === ch.id;
                const isOpenInSplit = Boolean(openThreadIds?.has(ch.id) && !active);
                const chRunning = ch.botIds.some((id) => runningBotIds.has(id));
                return (
                  <li key={ch.id} className="group/item relative flex items-center">
                    <button
                      type="button"
                      onClick={(e) => {
                        onSelectThread(ch.id, e.metaKey || e.ctrlKey);
                        onCloseMobile();
                      }}
                      title={`#${ch.name} — ⌘-click to open in split`}
                      className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left transition-colors ${
                        active
                          ? "bg-active text-fg font-medium"
                          : isOpenInSplit
                            ? "bg-elevated/60 text-fg hover:bg-hover"
                            : "text-fg-secondary hover:bg-hover hover:text-fg"
                      }`}
                    >
                      <HashIcon className="w-3.5 h-3.5 text-fg-muted shrink-0" />
                      <span className="text-[13px] truncate flex-1">{ch.name}</span>
                      <span className="group-hover/item:hidden">
                        {chRunning ? (
                          <span className="w-1.5 h-1.5 rounded-full bg-success animate-pulse shrink-0 block" />
                        ) : (
                          <span className="text-[11px] text-fg-muted shrink-0">{ch.botIds.length}</span>
                        )}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectThread(ch.id, true);
                        onCloseMobile();
                      }}
                      title={`Open #${ch.name} in split pane`}
                      className="hidden group-hover/item:flex absolute right-1.5 p-1 rounded bg-elevated hover:bg-active border border-border-subtle text-fg-secondary hover:text-fg transition-colors"
                    >
                      <SplitRightIcon className="w-3 h-3" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {/* Bottom navigation */}
      <nav
        aria-label="Workspace navigation"
        className="p-2 border-t border-border-subtle space-y-0.5 shrink-0"
      >
        <button
          type="button"
          onClick={() => {
            onSelectNav("routines");
            onCloseMobile();
          }}
          className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13.5px] transition-colors ${
            activeView.kind === "routines"
              ? "bg-active text-fg font-medium"
              : "text-fg-secondary hover:bg-hover hover:text-fg"
          }`}
        >
          <ClockIcon className="w-4 h-4 text-fg-muted shrink-0" />
          <span className="flex-1 text-left">Routines</span>
          {enabledRoutinesCount > 0 && (
            <span className="text-[11px] text-fg-muted tabular-nums">{enabledRoutinesCount}</span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            onSelectNav("skills");
            onCloseMobile();
          }}
          className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13.5px] transition-colors ${
            activeView.kind === "skills"
              ? "bg-active text-fg font-medium"
              : "text-fg-secondary hover:bg-hover hover:text-fg"
          }`}
        >
          <SparklesIcon className="w-4 h-4 text-fg-muted shrink-0" />
          <span className="flex-1 text-left">Skills</span>
          {skills.length > 0 && (
            <span className="text-[11px] text-fg-muted tabular-nums">{skills.length}</span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            onSelectNav("settings");
            onCloseMobile();
          }}
          className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13.5px] transition-colors ${
            activeView.kind === "settings"
              ? "bg-active text-fg font-medium"
              : "text-fg-secondary hover:bg-hover hover:text-fg"
          }`}
        >
          <GearIcon className="w-4 h-4 text-fg-muted shrink-0" />
          <span className="flex-1 text-left">Settings</span>
        </button>
      </nav>
    </aside>
  );

  return (
    <>
      <div className="hidden md:block h-full">{content}</div>
      {mobileOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 flex bg-black/55"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onCloseMobile();
          }}
        >
          {content}
        </div>
      )}
    </>
  );
}
