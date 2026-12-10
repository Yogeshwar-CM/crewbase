import { Loader2 } from "lucide-react";
import { cn } from "./motion";

export interface SpinnerProps {
  size?: number;
  className?: string;
  label?: string;
}

export function Spinner({ size = 14, className, label }: SpinnerProps) {
  return (
    <Loader2
      size={size}
      strokeWidth={1.75}
      className={cn("animate-spin motion-reduce:animate-none shrink-0 text-current", className)}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  );
}
