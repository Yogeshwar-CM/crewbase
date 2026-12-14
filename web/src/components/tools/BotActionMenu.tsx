import { useMemo, useState, type ReactNode } from "react";
import { ChevronDown, Sparkles } from "lucide-react";
import { listLeaves, loadSavedLayout } from "../../layout";
import { crewStore, formatSessionTitle, getBotSessions, useCrewStore } from "../../store";
import type { Bot } from "../../types";
import { Orb, botHue } from "../Orb";
import { Button, Menu, type MenuEntry } from "../ui";

export interface BotActionMenuProps {
  label: string;
  icon?: ReactNode;
  variant?: "primary" | "secondary" | "ghost";
  disabled?: boolean;
  /** Called to build the prompt right when a bot is chosen (can be async to fetch diff if needed). */
  buildPrompt: (bot: Bot) => string | Promise<string>;
  /** Optional fallback if no bots exist or posting directly isn't applicable. */
  ariaLabel?: string;
}

export function BotActionMenu({
  label,
  icon,
  variant = "secondary",
  disabled = false,
  buildPrompt,
  ariaLabel,
}: BotActionMenuProps) {
  const { bots, threads, messagesByThread, maximizedPaneId } = useCrewStore();
  const [sending, setSending] = useState(false);

  // Order bots nicely and resolve each bot's most recent DM session (by latest message or latest created session)
  const botTargets = useMemo(() => {
    return bots.map((bot) => {
      const sessions = getBotSessions(threads, bot.id);
      let latest = sessions[0] ?? null;
      let latestTs = latest?.createdAt ?? "";
      for (const session of sessions) {
        const msgs = messagesByThread[session.id];
        const lastMsg = msgs && msgs.length > 0 ? msgs[msgs.length - 1] : null;
        const ts = lastMsg?.createdAt ?? session.createdAt;
        if (ts.localeCompare(latestTs) > 0) {
          latest = session;
          latestTs = ts;
        }
      }
      return { bot, session: latest };
    });
  }, [bots, threads, messagesByThread]);

  const handlePickBot = async (bot: Bot, existingSessionId: string | null) => {
    if (sending) return;
    setSending(true);
    try {
      const prompt = (await buildPrompt(bot)).trim();
      if (!prompt) return;

      let targetThreadId = existingSessionId;
      let targetThread = targetThreadId
        ? threads.find((t) => t.id === targetThreadId) ?? null
        : null;

      if (!targetThread) {
        targetThread = await crewStore.createSession(bot.id);
        targetThreadId = targetThread?.id ?? null;
      }

      if (!targetThreadId || !targetThread) return;

      const ok = await crewStore.sendMessage(targetThreadId, prompt);
      if (!ok) return;

      // Focus an existing chat pane displaying this session if one is open in the layout
      const savedLayout = loadSavedLayout();
      if (savedLayout) {
        const leaves = listLeaves(savedLayout);
        const match = leaves.find(
          (l) => l.pane.kind === "thread" && l.pane.threadId === targetThreadId,
        );
        if (match) {
          crewStore.setFocusedPaneId(match.id);
          if (maximizedPaneId && maximizedPaneId !== match.id) {
            crewStore.setMaximizedPaneId(match.id);
          }
        }
      }

      const sessionTitle = formatSessionTitle(targetThread, bot);
      crewStore.pushToast(`Sent to ${bot.name} (${sessionTitle})`, "success");
    } finally {
      setSending(false);
    }
  };

  const items: MenuEntry[] =
    botTargets.length === 0
      ? [
          {
            id: "no-bots",
            label: "Create a bot first",
            disabled: true,
            onSelect: () => {},
          },
        ]
      : [
          { type: "label", label: "Send to bot's latest session" },
          ...botTargets.map(({ bot, session }) => ({
            id: bot.id,
            label: bot.name,
            description: session
              ? `@${bot.handle} · ${formatSessionTitle(session, bot)}`
              : `@${bot.handle} · New session`,
            icon: <Orb seed={bot.handle} hue={botHue(bot)} size={15} />,
            onSelect: () => {
              void handlePickBot(bot, session?.id ?? null);
            },
          })),
        ];

  return (
    <Menu
      items={items}
      align="end"
      side="bottom"
      width={240}
      aria-label={ariaLabel ?? label}
      trigger={
        <Button
          variant={variant}
          size="sm"
          disabled={disabled || bots.length === 0 || sending}
          loading={sending}
          leftIcon={icon ?? <Sparkles size={12.5} strokeWidth={1.75} />}
          rightIcon={<ChevronDown size={12} strokeWidth={1.75} className="opacity-70" />}
          className="h-6 px-2 text-[11.5px]"
        >
          {label}
        </Button>
      }
    />
  );
}
