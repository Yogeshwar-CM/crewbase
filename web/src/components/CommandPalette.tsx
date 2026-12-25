import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import {
  Activity,
  BookOpen,
  Clock,
  Columns2,
  FileText,
  FolderTree,
  GitCompareArrows,
  GitPullRequest,
  Hash,
  LayoutGrid,
  Library,
  Maximize2,
  MessageSquare,
  Minimize2,
  Monitor,
  PanelLeft,
  PanelRight,
  Play,
  Plus,
  Rows2,
  Search,
  Settings,
  Terminal,
  X,
} from "lucide-react";
import type { BuiltinPresetId, PaneKind, SavedLayoutPreset } from "../layout";
import { crewStore, formatSessionTitle, getBotSessions } from "../store";
import { THEMES, type ThemePreference } from "../theme";
import { api } from "../api";
import type { Bot, MessageSearchHit, MoreSearchResults, RoutineView, Thread } from "../types";
import { Orb, botHue } from "./Orb";
import { cn, DURATIONS, EASE_OUT, Kbd, SPRING_LAYOUT, useReducedMotion } from "./ui";

export type PaletteGroup =
  | "Go to"
  | "Messages"
  | "Files"
  | "Routines"
  | "Open view"
  | "Layout"
  | "Create"
  | "Run"
  | "Toggle";

const GROUP_ORDER: PaletteGroup[] = [
  "Go to",
  "Messages",
  "Files",
  "Routines",
  "Open view",
  "Layout",
  "Create",
  "Run",
  "Toggle",
];

interface PaletteItem {
  id: string;
  group: PaletteGroup;
  title: string;
  subtitle?: string;
  keywords?: string;
  icon: ReactNode;
  shortcut?: string | string[];
  active?: boolean;
  /** Words to mark in the title (message hits). */
  highlight?: string;
  onSelect: () => void;
}

/** A message snippet as people read it: no Markdown marks, one line. */
export function plainSnippet(text: string): string {
  return text
    .replace(/```[a-z0-9_+-]*\s*/gi, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/`/g, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/(^|[\s(])[*_]([^*_\s][^*_]*?)[*_](?=[\s).,!?:;]|$)/g, "$1$2")
    .replace(/(^|\s)#{1,6}\s+/g, "$1")
    .replace(/(^|\s)(?:[-*+]|\d+\.)\s+(?=\S)/g, "$1")
    .replace(/(^|\s)>\s+/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function Highlighted({ text, query }: { text: string; query?: string }) {
  const q = query?.trim();
  if (!q) return <>{text}</>;
  const lower = text.toLowerCase();
  const needle = q.toLowerCase();
  const parts: ReactNode[] = [];
  let from = 0;
  for (let at = lower.indexOf(needle); at !== -1 && parts.length < 12; at = lower.indexOf(needle, from)) {
    if (at > from) parts.push(text.slice(from, at));
    parts.push(<mark key={at} className="hit">{text.slice(at, at + needle.length)}</mark>);
    from = at + needle.length;
  }
  parts.push(text.slice(from));
  return <>{parts}</>;
}

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  bots: Bot[];
  threads: Thread[];
  routines: RoutineView[];
  customPresets: SavedLayoutPreset[];
  focusedBot: Bot | null;
  focusedCwd: string;
  paneCount: number;
  isMaximized: boolean;
  sidebarOpen: boolean;
  inspectorOpen: boolean;
  themePreference: ThemePreference;
  onSelectThread: (threadId: string, openInSplit?: boolean) => void;
  onSelectNav: (kind: "routines" | "skills" | "settings" | "usage" | "library") => void;
  onOpenViewSplit: (kind: Exclude<PaneKind, "thread">) => void;
  onApplyPreset: (preset: BuiltinPresetId) => void;
  onApplyCustomPreset: (preset: SavedLayoutPreset) => void;
  onSplitRight: () => void;
  onSplitDown: () => void;
  onToggleMaximize: () => void;
  onClosePane: () => void;
  onCreateBot: () => void;
  onCreateSession: (bot: Bot) => void;
  onCreateChannel: () => void;
  onCreateRoutine: () => void;
  onCreateSkill: () => void;
  onRunRoutine: (routineId: string) => void;
  onSelectTheme: (pref: ThemePreference) => void;
  onToggleSidebar: () => void;
  onToggleInspector: () => void;
}

/**
 * Lightweight fuzzy subsequence scorer: rewards exact prefix, word starts, and contiguous runs.
 */
function fuzzyScore(query: string, target: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const t = target.toLowerCase();

  if (t === q) return 1000;
  if (t.startsWith(q)) return 600 - (t.length - q.length);
  const substrIdx = t.indexOf(q);
  if (substrIdx >= 0) {
    const boundaryBonus = substrIdx === 0 || /[\s\-_/:.#]/.test(t[substrIdx - 1]) ? 120 : 0;
    return 350 + boundaryBonus - substrIdx * 2;
  }

  let qi = 0;
  let score = 0;
  let streak = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      streak++;
      const boundary = ti === 0 || /[\s\-_/:.#]/.test(t[ti - 1]) ? 18 : 0;
      score += 10 + streak * 6 + boundary;
      qi++;
    } else {
      streak = 0;
    }
  }
  return qi === q.length ? score : 0;
}

function dirName(path: string): string {
  if (!path) return "workspace";
  const parts = path.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

export function CommandPalette({
  open,
  onClose,
  bots,
  threads,
  routines,
  customPresets,
  focusedBot,
  focusedCwd,
  paneCount,
  isMaximized,
  sidebarOpen,
  inspectorOpen,
  themePreference,
  onSelectThread,
  onSelectNav,
  onOpenViewSplit,
  onApplyPreset,
  onApplyCustomPreset,
  onSplitRight,
  onSplitDown,
  onToggleMaximize,
  onClosePane,
  onCreateBot,
  onCreateSession,
  onCreateChannel,
  onCreateRoutine,
  onCreateSkill,
  onRunRoutine,
  onSelectTheme,
  onToggleSidebar,
  onToggleInspector,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [messageHits, setMessageHits] = useState<MessageSearchHit[]>([]);
  const [moreHits, setMoreHits] = useState<MoreSearchResults>({ routines: [], files: [] });

  // Search message text on the server once the query is long enough, a moment after typing stops.
  useEffect(() => {
    const q = query.trim();
    if (!open || q.length < 2) {
      setMessageHits([]);
      setMoreHits({ routines: [], files: [] });
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      api
        .searchMessages(q)
        .then((hits) => {
          if (!cancelled) setMessageHits(hits);
        })
        .catch(() => {
          if (!cancelled) setMessageHits([]);
        });
      api
        .searchMore(q)
        .then((more) => {
          if (!cancelled) setMoreHits(more);
        })
        .catch(() => {
          if (!cancelled) setMoreHits({ routines: [], files: [] });
        });
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, open]);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const itemRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const reduced = useReducedMotion();

  const allItems = useMemo((): PaletteItem[] => {
    const items: PaletteItem[] = [];

    // 1. Go to: bots, sessions, channels, pages
    for (const bot of bots) {
      const sessions = getBotSessions(threads, bot.id);
      const latest = sessions[0];
      const hue = botHue(bot);
      if (latest) {
        items.push({
          id: `goto-bot-${bot.id}`,
          group: "Go to",
          title: bot.name,
          subtitle: `@${bot.handle} · ${bot.job}`,
          keywords: `bot ${bot.handle} ${bot.provider}`,
          icon: <Orb seed={bot.handle} hue={hue} size={16} />,
          onSelect: () => onSelectThread(latest.id, false),
        });
      }
      for (const s of sessions) {
        const label = formatSessionTitle(s, bot);
        // Include every named session (and General when bot has >1 session)
        if (sessions.length > 1 || label !== "General") {
          items.push({
            id: `goto-session-${s.id}`,
            group: "Go to",
            title: `${bot.name} › ${label}`,
            subtitle: "Session",
            keywords: `session thread ${bot.handle} ${bot.name} ${label}`,
            icon: <Orb seed={bot.handle} hue={hue} size={14} />,
            onSelect: () => onSelectThread(s.id, false),
          });
        }
      }
    }

    for (const ch of threads.filter((t) => t.kind === "channel")) {
      items.push({
        id: `goto-channel-${ch.id}`,
        group: "Go to",
        title: `#${ch.name}`,
        subtitle: `${ch.botIds.length} bots`,
        keywords: `channel ${ch.name}`,
        icon: <Hash size={15} strokeWidth={1.75} className="text-muted" />,
        onSelect: () => onSelectThread(ch.id, false),
      });
    }

    items.push(
      {
        id: "goto-routines",
        group: "Go to",
        title: "Routines",
        subtitle: "Scheduled bot runs",
        keywords: "cron schedule page",
        icon: <Clock size={15} strokeWidth={1.75} className="text-muted" />,
        onSelect: () => onSelectNav("routines"),
      },
      {
        id: "goto-skills",
        group: "Go to",
        title: "Skills",
        subtitle: "Reusable SKILL.md playbooks",
        keywords: "playbooks slash page",
        icon: <BookOpen size={15} strokeWidth={1.75} className="text-muted" />,
        onSelect: () => onSelectNav("skills"),
      },
      {
        id: "goto-settings",
        group: "Go to",
        title: "Settings",
        subtitle: "Providers, appearance, workspace",
        keywords: "preferences config theme page",
        icon: <Settings size={15} strokeWidth={1.75} className="text-muted" />,
        onSelect: () => onSelectNav("settings"),
      },
      {
        id: "goto-usage",
        group: "Go to",
        title: "Usage",
        subtitle: "Runs, tokens and cost per bot and model",
        keywords: "tokens cost stats analytics spend",
        icon: <Activity size={15} strokeWidth={1.75} className="text-muted" />,
        onSelect: () => onSelectNav("usage"),
      },
      {
        id: "goto-library",
        group: "Go to",
        title: "Library",
        subtitle: "Every file your bots made",
        keywords: "files images documents outputs artifacts",
        icon: <Library size={15} strokeWidth={1.75} className="text-muted" />,
        onSelect: () => onSelectNav("library"),
      },
    );

    // 2. Open view: Diff / Files / Terminal / PRs for focused bot's workspace in split
    const wsLabel = dirName(focusedCwd || focusedBot?.workspace || "");
    items.push(
      {
        id: "view-diff",
        group: "Open view",
        title: "Open Diff in split",
        subtitle: wsLabel,
        keywords: "git changes diff split",
        icon: <GitCompareArrows size={15} strokeWidth={1.75} className="text-muted" />,
        onSelect: () => onOpenViewSplit("diff"),
      },
      {
        id: "view-files",
        group: "Open view",
        title: "Open Files in split",
        subtitle: wsLabel,
        keywords: "explorer tree files split",
        icon: <FolderTree size={15} strokeWidth={1.75} className="text-muted" />,
        onSelect: () => onOpenViewSplit("files"),
      },
      {
        id: "view-terminal",
        group: "Open view",
        title: "Open Terminal in split",
        subtitle: wsLabel,
        keywords: "shell bash terminal split",
        icon: <Terminal size={15} strokeWidth={1.75} className="text-muted" />,
        onSelect: () => onOpenViewSplit("terminal"),
      },
      {
        id: "view-prs",
        group: "Open view",
        title: "Open PRs in split",
        subtitle: wsLabel,
        keywords: "pull requests github review split",
        icon: <GitPullRequest size={15} strokeWidth={1.75} className="text-muted" />,
        onSelect: () => onOpenViewSplit("prs"),
      },
    );

    // 3. Layout: presets, split, maximize, close pane
    const presetDefs: { id: BuiltinPresetId; title: string; subtitle: string }[] = [
      { id: "single", title: "Layout: Single", subtitle: "One pane" },
      { id: "dual", title: "Layout: Dual", subtitle: "Two sessions side by side" },
      { id: "workbench", title: "Layout: Workbench", subtitle: "Chat + Diff + Terminal" },
      { id: "review", title: "Layout: PR Review", subtitle: "PRs + Diff + Chat" },
      { id: "quad", title: "Layout: Quad", subtitle: "2×2 grid" },
    ];
    for (const p of presetDefs) {
      items.push({
        id: `layout-preset-${p.id}`,
        group: "Layout",
        title: p.title,
        subtitle: p.subtitle,
        keywords: `preset workspace grid ${p.id}`,
        icon: <LayoutGrid size={15} strokeWidth={1.75} className="text-muted" />,
        onSelect: () => onApplyPreset(p.id),
      });
    }
    for (const cp of customPresets) {
      items.push({
        id: `layout-custom-${cp.id}`,
        group: "Layout",
        title: `Layout: ${cp.name}`,
        subtitle: "Saved preset",
        keywords: `custom preset ${cp.name}`,
        icon: <LayoutGrid size={15} strokeWidth={1.75} className="text-muted" />,
        onSelect: () => onApplyCustomPreset(cp),
      });
    }
    items.push(
      {
        id: "layout-split-right",
        group: "Layout",
        title: "Split right",
        keywords: "pane horizontal split",
        icon: <Columns2 size={15} strokeWidth={1.75} className="text-muted" />,
        shortcut: ["mod", "\\"],
        onSelect: onSplitRight,
      },
      {
        id: "layout-split-down",
        group: "Layout",
        title: "Split down",
        keywords: "pane vertical split",
        icon: <Rows2 size={15} strokeWidth={1.75} className="text-muted" />,
        shortcut: ["mod", "shift", "\\"],
        onSelect: onSplitDown,
      },
      {
        id: "layout-maximize",
        group: "Layout",
        title: isMaximized ? "Restore pane layout" : "Maximize focused pane",
        keywords: "zoom expand fullscreen pane",
        icon: isMaximized ? (
          <Minimize2 size={15} strokeWidth={1.75} className="text-muted" />
        ) : (
          <Maximize2 size={15} strokeWidth={1.75} className="text-muted" />
        ),
        shortcut: ["mod", "shift", "M"],
        onSelect: onToggleMaximize,
      },
    );
    if (paneCount > 1) {
      items.push({
        id: "layout-close-pane",
        group: "Layout",
        title: "Close focused pane",
        keywords: "remove pane",
        icon: <X size={15} strokeWidth={1.75} className="text-muted" />,
        shortcut: ["mod", "W"],
        onSelect: onClosePane,
      });
    }

    // 4. Create: bot, session, channel, routine, skill
    const targetBot = focusedBot ?? bots[0] ?? null;
    items.push({
      id: "create-bot",
      group: "Create",
      title: "New bot",
      subtitle: "Add a persistent agent to your crew",
      keywords: "create agent",
      icon: <Plus size={15} strokeWidth={1.75} className="text-muted" />,
      onSelect: onCreateBot,
    });
    if (targetBot) {
      items.push({
        id: "create-session",
        group: "Create",
        title: `New session with ${targetBot.name}`,
        subtitle: `@${targetBot.handle}`,
        keywords: `new thread chat session ${targetBot.handle}`,
        icon: <Orb seed={targetBot.handle} hue={botHue(targetBot)} size={15} />,
        shortcut: ["mod", "N"],
        onSelect: () => onCreateSession(targetBot),
      });
    }
    if (bots.length > 0) {
      items.push({
        id: "create-channel",
        group: "Create",
        title: "New channel",
        subtitle: "Multi-bot room",
        keywords: "create room channel",
        icon: <Hash size={15} strokeWidth={1.75} className="text-muted" />,
        onSelect: onCreateChannel,
      });
    }
    items.push(
      {
        id: "create-routine",
        group: "Create",
        title: "New routine",
        subtitle: "Schedule a recurring bot run",
        keywords: "create cron schedule",
        icon: <Clock size={15} strokeWidth={1.75} className="text-muted" />,
        onSelect: onCreateRoutine,
      },
      {
        id: "create-skill",
        group: "Create",
        title: "New skill",
        subtitle: "Author a reusable slash playbook",
        keywords: "create playbook skill",
        icon: <BookOpen size={15} strokeWidth={1.75} className="text-muted" />,
        onSelect: onCreateSkill,
      },
    );

    // 5. Run: routine now
    for (const r of routines) {
      const bot = bots.find((b) => b.id === r.botId);
      items.push({
        id: `run-routine-${r.id}`,
        group: "Run",
        title: `Run routine: ${r.name}`,
        subtitle: bot ? `@${bot.handle} · ${r.schedule}` : r.schedule,
        keywords: `trigger execute routine ${r.name} ${bot?.handle ?? ""}`,
        icon: <Play size={14} strokeWidth={1.75} className="text-muted" />,
        onSelect: () => onRunRoutine(r.id),
      });
    }

    // 6. Toggle: theme, inspector, sidebar
    items.push(
      {
        id: "toggle-sidebar",
        group: "Toggle",
        title: sidebarOpen ? "Hide sidebar" : "Show sidebar",
        keywords: "toggle navigation panel",
        icon: <PanelLeft size={15} strokeWidth={1.75} className="text-muted" />,
        shortcut: ["mod", "B"],
        onSelect: onToggleSidebar,
      },
      {
        id: "toggle-inspector",
        group: "Toggle",
        title: inspectorOpen ? "Hide inspector" : "Show inspector",
        keywords: "toggle details right panel",
        icon: <PanelRight size={15} strokeWidth={1.75} className="text-muted" />,
        shortcut: ["mod", "I"],
        onSelect: onToggleInspector,
      },
    );

    for (const theme of THEMES) {
      items.push({
        id: `toggle-theme-${theme.id}`,
        group: "Toggle",
        title: `Theme: ${theme.label}`,
        subtitle: theme.description,
        keywords: `appearance color dark light theme ${theme.id} ${theme.mode}`,
        active: themePreference === theme.id,
        icon: (
          <span
            className="w-3.5 h-3.5 rounded-full border border-default shrink-0 relative overflow-hidden"
            style={{ backgroundColor: theme.swatch[0] }}
          >
            <span
              className="absolute right-0 bottom-0 w-2 h-2 rounded-tl-full"
              style={{ backgroundColor: theme.swatch[2] }}
            />
          </span>
        ),
        onSelect: () => onSelectTheme(theme.id),
      });
    }

    items.push({
      id: "toggle-theme-system",
      group: "Toggle",
      title: "Theme: System",
      subtitle: "Follow OS light/dark preference (Paper / Graphite)",
      keywords: "appearance auto system theme",
      active: themePreference === "system",
      icon: <Monitor size={15} strokeWidth={1.75} className="text-muted" />,
      onSelect: () => onSelectTheme("system"),
    });

    return items;
  }, [
    bots,
    threads,
    routines,
    customPresets,
    focusedBot,
    focusedCwd,
    paneCount,
    isMaximized,
    sidebarOpen,
    inspectorOpen,
    themePreference,
    onSelectThread,
    onSelectNav,
    onOpenViewSplit,
    onApplyPreset,
    onApplyCustomPreset,
    onSplitRight,
    onSplitDown,
    onToggleMaximize,
    onClosePane,
    onCreateBot,
    onCreateSession,
    onCreateChannel,
    onCreateRoutine,
    onCreateSkill,
    onRunRoutine,
    onSelectTheme,
    onToggleSidebar,
    onToggleInspector,
  ]);

  const grouped = useMemo(() => {
    const q = query.trim();
    if (!q) {
      const map = new Map<PaletteGroup, PaletteItem[]>();
      for (const g of GROUP_ORDER) map.set(g, []);
      for (const item of allItems) map.get(item.group)?.push(item);
      return GROUP_ORDER.map((group) => ({ group, items: map.get(group) ?? [] })).filter(
        (s) => s.items.length > 0,
      );
    }

    const scored = allItems
      .map((item) => {
        const titleScore = fuzzyScore(q, item.title) * 1.6;
        const subtitleScore = item.subtitle ? fuzzyScore(q, item.subtitle) * 0.9 : 0;
        const keywordScore = item.keywords ? fuzzyScore(q, item.keywords) * 0.75 : 0;
        const groupScore = fuzzyScore(q, item.group) * 0.65;
        const totalScore = Math.max(titleScore, subtitleScore, keywordScore, groupScore);
        return { item, score: totalScore };
      })
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score);

    const bestScore = scored[0]?.score ?? 0;
    const minScore = bestScore >= 400 ? 180 : 0;
    const filtered = scored.filter((e) => e.score >= minScore);

    const map = new Map<PaletteGroup, { items: PaletteItem[]; topScore: number }>();
    for (const entry of filtered) {
      const existing = map.get(entry.item.group);
      if (existing) {
        existing.items.push(entry.item);
      } else {
        map.set(entry.item.group, { items: [entry.item], topScore: entry.score });
      }
    }

    const sections = Array.from(map.entries())
      .sort((a, b) => b[1].topScore - a[1].topScore)
      .map(([group, data]) => ({ group, items: data.items }));
    if (messageHits.length) {
      const botNames = new Map(bots.map((b) => [b.id, b.name]));
      sections.push({
        group: "Messages",
        items: messageHits.map((hit) => ({
          id: `message:${hit.messageId}`,
          group: "Messages" as const,
          title: plainSnippet(hit.snippet),
          highlight: query.trim(),
          subtitle: `${hit.threadKind === "channel" ? `#${hit.threadName}` : hit.threadName} · ${
            hit.role === "user" ? "you" : (hit.botId && botNames.get(hit.botId)) || "bot"
          } · ${new Date(hit.createdAt).toLocaleDateString()}`,
          icon: <MessageSquare size={14} strokeWidth={1.75} />,
          onSelect: () => {
            onSelectThread(hit.threadId, false);
            crewStore.focusMessage(hit.threadId, hit.messageId);
          },
        })),
      });
    }
    if (moreHits.files.length) {
      sections.push({
        group: "Files",
        items: moreHits.files.map((hit) => ({
          id: `file:${hit.root}:${hit.path}`,
          group: "Files" as const,
          title: hit.name,
          subtitle: `${hit.path} · ${hit.botName}`,
          icon: <FileText size={14} strokeWidth={1.75} />,
          onSelect: () =>
            crewStore.requestSplitPane({ direction: "horizontal", kind: "files", cwd: hit.root, focusPath: hit.path }),
        })),
      });
    }
    // Routines whose name already matched are listed above; add the ones found by their prompt.
    const listed = new Set(sections.flatMap((sec) => sec.items.map((i) => i.id)));
    const routineHits = moreHits.routines.filter((r) => !listed.has(`run-routine-${r.id}`));
    if (routineHits.length) {
      const botNames = new Map(bots.map((b) => [b.id, b.name]));
      sections.push({
        group: "Routines",
        items: routineHits.map((r) => ({
          id: `routine-hit:${r.id}`,
          group: "Routines" as const,
          title: r.name,
          subtitle: `${botNames.get(r.botId) ?? "bot"} · ${r.prompt.replace(/\s+/g, " ").slice(0, 80)}`,
          icon: <Clock size={14} strokeWidth={1.75} />,
          onSelect: () => onSelectNav("routines"),
        })),
      });
    }
    return sections;
  }, [allItems, query, messageHits, moreHits, bots, onSelectThread, onSelectNav]);

  const flatItems = useMemo(() => grouped.flatMap((s) => s.items), [grouped]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) return;
    prevFocusRef.current = document.activeElement as HTMLElement | null;
    setQuery("");
    setActiveIndex(0);
    const raf = requestAnimationFrame(() => inputRef.current?.focus());
    return () => {
      cancelAnimationFrame(raf);
      prevFocusRef.current?.focus?.();
    };
  }, [open]);

  // Keep active item scrolled into view
  useEffect(() => {
    if (!open) return;
    const item = flatItems[activeIndex];
    if (!item) return;
    itemRefs.current.get(item.id)?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex, flatItems]);

  const executeItem = (item: PaletteItem) => {
    onClose();
    item.onSelect();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === "ArrowDown" || (e.ctrlKey && e.key === "n")) {
      e.preventDefault();
      if (flatItems.length > 0) {
        setActiveIndex((prev) => (prev + 1) % flatItems.length);
      }
    } else if (e.key === "ArrowUp" || (e.ctrlKey && e.key === "p")) {
      e.preventDefault();
      if (flatItems.length > 0) {
        setActiveIndex((prev) => (prev - 1 + flatItems.length) % flatItems.length);
      }
    } else if (e.key === "Enter") {
      const target = flatItems[activeIndex];
      if (target) {
        e.preventDefault();
        executeItem(target);
      }
    }
  };

  if (typeof document === "undefined") return null;

  let runningIndex = -1;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="palette-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduced ? DURATIONS.reducedFade : DURATIONS.dialog, ease: EASE_OUT }}
          className="fixed inset-0 z-[95] flex items-start justify-center pt-[12vh] px-4 bg-overlay backdrop-blur-[2px]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Command palette"
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.985 }}
            transition={{ duration: reduced ? DURATIONS.reducedFade : DURATIONS.dialog, ease: EASE_OUT }}
            style={{ boxShadow: "var(--shadow-modal)" }}
            onKeyDown={handleKeyDown}
            className="w-full max-w-[580px] rounded-[12px] bg-surface border border-default overflow-hidden flex flex-col max-h-[68vh]"
          >
            {/* Search input row */}
            <div className="h-11 px-3.5 flex items-center gap-2.5 border-b border-subtle shrink-0">
              <Search size={15} strokeWidth={1.75} className="text-muted shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search bots, sessions, views, themes, commands…"
                aria-label="Command search"
                aria-autocomplete="list"
                className="flex-1 min-w-0 bg-transparent text-[13.5px] text-primary placeholder:text-muted outline-none focus-visible:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    inputRef.current?.focus();
                  }}
                  aria-label="Clear search"
                  className="p-1 rounded text-muted hover:text-primary hover:bg-hover cursor-pointer"
                >
                  <X size={13} strokeWidth={1.75} />
                </button>
              )}
              <Kbd keys="esc" size="xs" />
            </div>

            {/* Grouped results */}
            <div
              role="listbox"
              aria-label="Commands"
              className="flex-1 overflow-y-auto p-1.5 space-y-2 min-h-[140px]"
            >
              {grouped.length === 0 ? (
                <div className="py-10 text-center text-[12.5px] text-muted">
                  No matching commands for “{query}”.
                </div>
              ) : (
                grouped.map((section) => (
                  <div key={section.group}>
                    <div className="px-2.5 pt-1 pb-1 text-meta text-muted select-none">
                      {section.group}
                    </div>
                    <div className="space-y-0.5">
                      {section.items.map((item) => {
                        runningIndex += 1;
                        const idx = runningIndex;
                        const selected = idx === activeIndex;

                        return (
                          <button
                            key={item.id}
                            ref={(el) => {
                              if (el) itemRefs.current.set(item.id, el);
                              else itemRefs.current.delete(item.id);
                            }}
                            type="button"
                            role="option"
                            aria-selected={selected}
                            onMouseEnter={() => setActiveIndex(idx)}
                            onClick={() => executeItem(item)}
                            className={cn(
                              "relative w-full h-8 px-2.5 rounded-[6px] flex items-center justify-between gap-2.5 text-left cursor-pointer select-none",
                              selected ? "text-primary" : "text-secondary hover:text-primary",
                            )}
                          >
                            {selected && (
                              <motion.div
                                layoutId="palette-active-item"
                                transition={reduced ? { duration: 0.08 } : SPRING_LAYOUT}
                                className="absolute inset-0 rounded-[6px] bg-brand-soft border border-brand/35"
                              />
                            )}

                            <span className="relative z-10 flex items-center gap-2.5 min-w-0 flex-1">
                              <span className="w-4 h-4 inline-flex items-center justify-center shrink-0">
                                {item.icon}
                              </span>
                              <span
                                className={`text-[13px] truncate shrink-0 max-w-[65%] ${item.highlight ? "font-normal" : "font-medium"}`}
                              >
                                <Highlighted text={item.title} query={item.highlight} />
                              </span>
                              {item.subtitle && (
                                <span className="text-[11.5px] text-muted truncate min-w-0">
                                  {item.subtitle}
                                </span>
                              )}
                            </span>

                            <span className="relative z-10 inline-flex items-center gap-1.5 shrink-0">
                              {item.active && (
                                <span className="text-[10.5px] font-medium text-brand-fg px-1.5 py-0.5 rounded bg-brand-soft">
                                  Active
                                </span>
                              )}
                              {item.shortcut && <Kbd keys={item.shortcut} size="xs" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Footer hints */}
            <div className="h-8 px-3 border-t border-subtle bg-sidebar/70 flex items-center justify-between text-[11px] text-muted shrink-0 select-none">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <Kbd keys="up" size="xs" />
                  <Kbd keys="down" size="xs" />
                  <span>Navigate</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <Kbd keys="enter" size="xs" />
                  <span>Select</span>
                </span>
              </div>
              <span className="tabular-nums">{flatItems.length} commands</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
