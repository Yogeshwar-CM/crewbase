import { useEffect, useRef, type RefObject } from "react";
import { Sparkles } from "lucide-react";
import type { Skill } from "../../types";
import { cn, Popover } from "../ui";

export interface SkillMenuProps {
  open: boolean;
  skills: Skill[];
  activeIndex: number;
  anchorRef: RefObject<HTMLElement | null>;
  anchorPoint: { x: number; y: number } | null;
  onSelect: (skill: Skill) => void;
  onHoverIndex: (index: number) => void;
  onClose: () => void;
}

export function SkillMenu({
  open,
  skills,
  activeIndex,
  anchorRef,
  anchorPoint,
  onSelect,
  onHoverIndex,
  onClose,
}: SkillMenuProps) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const clampedIdx = skills.length > 0 ? Math.min(activeIndex, skills.length - 1) : 0;

  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>('[data-active="true"]');
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [open, clampedIdx]);

  return (
    <Popover
      open={open && skills.length > 0}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      anchorRef={anchorRef}
      anchorPoint={anchorPoint}
      side="top"
      align="start"
      sideOffset={8}
      role="listbox"
      aria-label="Run a skill"
      className="w-[320px] py-1"
    >
      <div className="px-2.5 pt-1 pb-1.5 text-meta text-muted border-b border-subtle select-none">
        Skills
      </div>
      <div ref={listRef} className="max-h-56 overflow-y-auto py-1">
        {skills.map((skill, idx) => {
          const isActive = idx === clampedIdx;
          return (
            <button
              key={skill.name}
              type="button"
              role="option"
              aria-selected={isActive}
              data-active={isActive ? "true" : undefined}
              onMouseEnter={() => onHoverIndex(idx)}
              onMouseDown={(e) => {
                e.preventDefault();
                onSelect(skill);
              }}
              className={cn(
                "w-[calc(100%-8px)] mx-1 px-2 py-1.5 rounded-[5px] flex items-start gap-2 text-left cursor-pointer",
                "transition-colors duration-[90ms]",
                isActive ? "bg-hover text-primary" : "text-secondary hover:bg-hover hover:text-primary",
              )}
            >
              <Sparkles
                size={13}
                strokeWidth={1.75}
                className="text-muted shrink-0 mt-0.5"
              />
              <div className="min-w-0 flex-1">
                <div className="font-mono text-[12px] font-medium text-primary truncate">
                  /{skill.name}
                </div>
                {skill.description && (
                  <div className="text-[11px] text-muted truncate mt-0.5">
                    {skill.description}
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </Popover>
  );
}
