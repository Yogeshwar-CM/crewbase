import { useEffect } from "react";
import { motion } from "motion/react";
import { X } from "lucide-react";
import type { Bot } from "../../types";
import { DURATIONS, EASE_OUT, IconButton, useReducedMotion } from "../ui";
import { InspectorContent } from "./InspectorContent";

export const INSPECTOR_WIDTH = 320;

// The inspector that is already open when the app loads appears in place;
// every later open slides in.
let shownOnce = false;

export interface InspectorPanelProps {
  open: boolean;
  threadId: string | null;
  onClose: () => void;
  onOpenBotSettings?: (bot: Bot) => void;
}

export function InspectorPanel({
  open,
  threadId,
  onClose,
  onOpenBotSettings,
}: InspectorPanelProps) {
  const reduced = useReducedMotion();
  const animateIn = shownOnce;
  useEffect(() => {
    shownOnce = true;
  }, []);

  return (
    <motion.div
      initial={animateIn ? { width: 0 } : false}
      animate={{ width: open ? INSPECTOR_WIDTH : 0 }}
      transition={{
        duration: reduced ? DURATIONS.reducedFade : DURATIONS.panel,
        ease: EASE_OUT,
      }}
      aria-hidden={!open}
      inert={!open}
      className="h-full shrink-0 overflow-hidden bg-sidebar"
    >
      <aside
        aria-label="Inspector"
        style={{ width: `${INSPECTOR_WIDTH}px` }}
        className="h-full flex flex-col border-l border-subtle bg-sidebar"
      >
        <div className="h-[34px] px-3 flex items-center justify-between border-b border-subtle shrink-0 select-none">
          <span className="text-[12px] font-medium text-secondary">Inspector</span>
          <IconButton
            label="Close inspector"
            tooltip="Close inspector"
            shortcut={["mod", "I"]}
            size="xs"
            icon={<X size={14} strokeWidth={1.75} />}
            onClick={onClose}
          />
        </div>
        <div className="flex-1 min-h-0 overflow-hidden">
          {/* Kept while closing so the panel slides out with its content. */}
          <InspectorContent threadId={threadId} onOpenBotSettings={onOpenBotSettings} />
        </div>
      </aside>
    </motion.div>
  );
}
