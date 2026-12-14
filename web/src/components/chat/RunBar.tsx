import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Square } from "lucide-react";
import type { Bot, Run } from "../../types";
import { Orb, botHue, botHueStyle } from "../Orb";
import { cn, DURATIONS, EASE_OUT, Kbd, useReducedMotion } from "../ui";

export function formatElapsedClock(startedAt: string, nowMs: number): string {
  const start = new Date(startedAt).getTime();
  if (Number.isNaN(start)) return "0:00";
  const totalSec = Math.max(0, Math.floor((nowMs - start) / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export interface RunBarProps {
  activeRuns: Run[];
  botsById: Map<string, Bot>;
  onStop: () => void;
  className?: string;
}

export function RunBar({ activeRuns, botsById, onStop, className }: RunBarProps) {
  const reduced = useReducedMotion();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const isVisible = activeRuns.length > 0;

  useEffect(() => {
    if (!isVisible) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [isVisible]);

  const primaryRun = activeRuns[0] ?? null;
  const primaryBot = primaryRun ? botsById.get(primaryRun.botId) ?? null : null;
  const hue = primaryBot ? botHue(primaryBot) : 265;
  const extraCount = Math.max(0, activeRuns.length - 1);

  const statusPhrase =
    extraCount > 0
      ? `and ${extraCount} ${extraCount === 1 ? "other are" : "others are"} working`
      : primaryRun?.status === "queued"
        ? "is queued"
        : "is working";

  const elapsed = primaryRun ? formatElapsedClock(primaryRun.startedAt, nowMs) : "0:00";

  return (
    <AnimatePresence initial={false}>
      {isVisible && primaryRun && (
        <motion.div
          key="run-bar"
          initial={reduced ? { opacity: 0 } : { opacity: 0, height: 0, y: 4 }}
          animate={{ opacity: 1, height: "auto", y: 0 }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0, y: 4 }}
          transition={{
            duration: reduced ? DURATIONS.reducedFade : DURATIONS.menu,
            ease: EASE_OUT,
          }}
          className={cn("overflow-hidden mb-2", className)}
        >
          <div
            style={botHueStyle(hue)}
            data-run-bar="true"
            className="rounded-[8px] bg-surface border border-subtle overflow-hidden"
          >
            {/* Thin indeterminate shimmer line in bot's hue */}
            <div className="h-[1.5px] w-full bot-run-shimmer" aria-hidden="true" />

            <div className="px-3 py-1.5 flex items-center justify-between gap-3 text-[12px]">
              <div className="flex items-center gap-2 min-w-0">
                <Orb
                  seed={primaryBot?.handle ?? "bot"}
                  hue={hue}
                  size={16}
                  state="running"
                />
                <span className="font-medium bot-name-tint truncate">
                  {primaryBot?.name ?? "Bot"}
                </span>
                <span className="text-secondary truncate">{statusPhrase}</span>
                <span className="text-muted/60 shrink-0" aria-hidden="true">
                  ·
                </span>
                <span
                  className="font-mono text-[11.5px] text-muted tabular-nums shrink-0"
                  aria-label={`Elapsed time ${elapsed}`}
                >
                  {elapsed}
                </span>
              </div>

              <button
                type="button"
                onClick={onStop}
                aria-label="Stop running reply"
                className="inline-flex items-center gap-1.5 h-6 px-2 rounded-[5px] bg-elevated hover:bg-danger-soft text-secondary hover:text-danger-text border border-subtle hover:border-danger-border text-[11.5px] font-medium cursor-pointer transition-colors duration-[90ms] shrink-0"
              >
                <Square size={9} strokeWidth={2} fill="currentColor" />
                <span>Stop</span>
                <Kbd keys="esc" size="xs" className="ml-0.5 hidden sm:inline-flex" />
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
