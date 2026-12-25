import type { ReactNode } from "react";
import { cn } from "./motion";

export interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  compact = false,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center text-center",
        compact ? "px-4 py-8 gap-2" : "px-6 py-12 gap-3",
        className,
      )}
    >
      {icon && <div className="mb-1 text-muted">{icon}</div>}
      <h3
        className={cn("m-0 text-primary", compact ? "text-ui font-semibold" : "text-empty-title plate")}
        data-t={!compact && typeof title === "string" ? title : undefined}
      >
        {title}
      </h3>
      {description && (
        <p className="m-0 max-w-sm text-ui-sm text-secondary leading-relaxed">{description}</p>
      )}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}
