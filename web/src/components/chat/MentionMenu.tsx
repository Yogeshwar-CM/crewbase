import { useEffect, useRef, type RefObject } from "react";
import type { Bot } from "../../types";
import { Orb, botHue } from "../Orb";
import { cn, Popover } from "../ui";

export interface MentionMenuProps {
  open: boolean;
  bots: Bot[];
  activeIndex: number;
  anchorRef: RefObject<HTMLElement | null>;
  anchorPoint: { x: number; y: number } | null;
  onSelect: (bot: Bot) => void;
  onHoverIndex: (index: number) => void;
  onClose: () => void;
}

export function MentionMenu({
  open,
  bots,
  activeIndex,
  anchorRef,
  anchorPoint,
  onSelect,
  onHoverIndex,
  onClose,
}: MentionMenuProps) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const clampedIdx = bots.length > 0 ? Math.min(activeIndex, bots.length - 1) : 0;

  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>('[data-active="true"]');
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [open, clampedIdx]);

  return (
    <Popover
      open={open && bots.length > 0}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      anchorRef={anchorRef}
      anchorPoint={anchorPoint}
      side="top"
      align="start"
      sideOffset={8}
      role="listbox"
      aria-label="Mention a bot"
      className="w-[300px] py-1"
    >
      <div className="px-2.5 pt-1 pb-1.5 text-meta text-muted border-b border-subtle select-none">
        Mention a bot
      </div>
      <div ref={listRef} className="max-h-56 overflow-y-auto py-1">
        {bots.map((bot, idx) => {
          const isActive = idx === clampedIdx;
          return (
            <button
              key={bot.id}
              type="button"
              role="option"
              aria-selected={isActive}
              data-active={isActive ? "true" : undefined}
              onMouseEnter={() => onHoverIndex(idx)}
              onMouseDown={(e) => {
                e.preventDefault();
                onSelect(bot);
              }}
              className={cn(
                "w-[calc(100%-8px)] mx-1 px-2 py-1.5 rounded-[5px] flex items-center gap-2 text-left cursor-pointer",
                "transition-colors duration-[90ms]",
                isActive ? "bg-hover text-primary" : "text-secondary hover:bg-hover hover:text-primary",
              )}
            >
              <Orb seed={bot.handle} hue={botHue(bot)} size={18} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[12px] font-medium text-primary shrink-0">
                    @{bot.handle}
                  </span>
                  <span className="text-[12px] text-secondary truncate">{bot.name}</span>
                </div>
                {bot.job && (
                  <div className="text-[11px] text-muted truncate">{bot.job}</div>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </Popover>
  );
}
