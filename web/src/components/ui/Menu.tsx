import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";
import { Check } from "lucide-react";
import { Kbd } from "./Kbd";
import { cn } from "./motion";
import { Popover, type PopoverAlign, type PopoverSide } from "./Popover";

export interface MenuOption {
  type?: "item";
  id: string;
  label: string;
  description?: string;
  icon?: ReactNode;
  shortcut?: string | string[];
  checked?: boolean;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

export interface MenuSeparator {
  type: "separator";
  id?: string;
}

export interface MenuLabel {
  type: "label";
  id?: string;
  label: string;
}

export type MenuEntry = MenuOption | MenuSeparator | MenuLabel;

export interface MenuProps {
  items: MenuEntry[];
  trigger?: ReactElement<Record<string, unknown>>;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  anchorRef?: RefObject<HTMLElement | null>;
  anchorPoint?: { x: number; y: number } | null;
  side?: PopoverSide;
  align?: PopoverAlign;
  sideOffset?: number;
  width?: number | string;
  header?: ReactNode;
  footer?: ReactNode;
  className?: string;
  "aria-label"?: string;
}

function isActionable(entry: MenuEntry): entry is MenuOption {
  return (!entry.type || entry.type === "item") && !entry.disabled;
}

export function Menu({
  items,
  trigger,
  open: controlledOpen,
  onOpenChange,
  anchorRef,
  anchorPoint,
  side = "bottom",
  align = "start",
  sideOffset = 6,
  width = 220,
  header,
  footer,
  className,
  "aria-label": ariaLabel = "Menu",
}: MenuProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;

  const setOpen = useCallback(
    (next: boolean) => {
      if (!isControlled) setInternalOpen(next);
      onOpenChange?.(next);
    },
    [isControlled, onOpenChange],
  );

  const actionableIds = useMemo(
    () => items.filter(isActionable).map((item) => item.id),
    [items],
  );

  const [activeId, setActiveId] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      setActiveId(actionableIds[0] ?? null);
    } else {
      setActiveId(null);
    }
  }, [open, actionableIds]);

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (actionableIds.length === 0) return;

      const currentIdx = activeId ? actionableIds.indexOf(activeId) : -1;

      if (e.key === "ArrowDown") {
        e.preventDefault();
        e.stopPropagation();
        const nextIdx = currentIdx < actionableIds.length - 1 ? currentIdx + 1 : 0;
        setActiveId(actionableIds[nextIdx]);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        e.stopPropagation();
        const nextIdx = currentIdx > 0 ? currentIdx - 1 : actionableIds.length - 1;
        setActiveId(actionableIds[nextIdx]);
      } else if (e.key === "Home") {
        e.preventDefault();
        e.stopPropagation();
        setActiveId(actionableIds[0]);
      } else if (e.key === "End") {
        e.preventDefault();
        e.stopPropagation();
        setActiveId(actionableIds[actionableIds.length - 1]);
      } else if (e.key === "Enter" || e.key === " ") {
        if (!activeId) return;
        const target = items.find((it): it is MenuOption => isActionable(it) && it.id === activeId);
        if (target) {
          e.preventDefault();
          e.stopPropagation();
          setOpen(false);
          target.onSelect();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, activeId, actionableIds, items, setOpen]);

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      trigger={trigger}
      anchorRef={anchorRef}
      anchorPoint={anchorPoint}
      side={side}
      align={align}
      sideOffset={sideOffset}
      role="menu"
      aria-label={ariaLabel}
      className={cn("py-1", className)}
    >
      {({ close }) => (
        <div
          ref={listRef}
          style={{ width: typeof width === "number" ? `${width}px` : width }}
          className="max-h-[360px] overflow-y-auto outline-none"
        >
          {header && (
            <div className="px-2.5 py-1.5 border-b border-subtle mb-1">{header}</div>
          )}

          {items.map((entry, idx) => {
            if (entry.type === "separator") {
              return (
                <div
                  key={entry.id ?? `sep-${idx}`}
                  role="separator"
                  className="my-1 h-px bg-subtle"
                />
              );
            }

            if (entry.type === "label") {
              return (
                <div
                  key={entry.id ?? `lbl-${idx}`}
                  className="px-2.5 pt-1.5 pb-1 text-meta text-muted select-none"
                >
                  {entry.label}
                </div>
              );
            }

            const isFocused = activeId === entry.id;
            return (
              <button
                key={entry.id}
                type="button"
                role="menuitem"
                disabled={entry.disabled}
                onMouseEnter={() => {
                  if (!entry.disabled) setActiveId(entry.id);
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (entry.disabled) return;
                  close();
                  entry.onSelect();
                }}
                className={cn(
                  "w-[calc(100%-8px)] mx-1 px-2 py-1.5 rounded-[5px] flex items-center justify-between gap-2 text-left text-[12.5px]",
                  "transition-colors duration-[90ms] cursor-pointer select-none",
                  "disabled:opacity-40 disabled:pointer-events-none",
                  entry.danger
                    ? isFocused
                      ? "bg-danger-soft text-danger-text"
                      : "text-danger-text/90 hover:bg-danger-soft"
                    : isFocused
                      ? "bg-hover text-primary"
                      : "text-secondary hover:bg-hover hover:text-primary",
                )}
              >
                <span className="flex items-center gap-2 min-w-0 flex-1">
                  {entry.icon && (
                    <span className="w-4 h-4 inline-flex items-center justify-center shrink-0 text-muted">
                      {entry.icon}
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate leading-tight">{entry.label}</span>
                    {entry.description && (
                      <span className="block truncate text-[11px] text-muted mt-0.5 leading-tight">
                        {entry.description}
                      </span>
                    )}
                  </span>
                </span>

                <span className="inline-flex items-center gap-1.5 shrink-0">
                  {entry.checked !== undefined && (
                    <span className="w-3.5 h-3.5 inline-flex items-center justify-center">
                      {entry.checked && <Check size={13} strokeWidth={2} className="text-primary" />}
                    </span>
                  )}
                  {entry.shortcut && <Kbd keys={entry.shortcut} size="xs" />}
                </span>
              </button>
            );
          })}

          {footer && (
            <div className="px-2 pt-1.5 pb-1 mt-1 border-t border-subtle">{footer}</div>
          )}
        </div>
      )}
    </Popover>
  );
}
