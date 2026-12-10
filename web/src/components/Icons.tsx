import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

export function CrewLogo({ className = "w-5 h-5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true" {...props}>
      <rect x="2.25" y="2.25" width="19.5" height="19.5" rx="5.5" fill="currentColor" fillOpacity="0.1" stroke="currentColor" strokeWidth="1.5" />
      <path d="M7.5 8.5 11 12l-3.5 3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M12.75 8.5 16.25 12l-3.5 3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" strokeOpacity="0.55" />
    </svg>
  );
}

export function ClaudeLogo({ className = "w-3.5 h-3.5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true" {...props}>
      <path
        d="M12 2.5v4.2M12 17.3v4.2M2.5 12h4.2M17.3 12h4.2M5.28 5.28l2.97 2.97M15.75 15.75l2.97 2.97M18.72 5.28l-2.97 2.97M8.25 15.75l-2.97 2.97M8.35 3.4l1.62 3.88M14.03 16.72l1.62 3.88M3.4 15.65l3.88-1.62M16.72 9.97l3.88-1.62"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function CodexLogo({ className = "w-3.5 h-3.5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true" {...props}>
      <path
        d="M12 3.25 19.6 7.6v8.8L12 20.75 4.4 16.4V7.6L12 3.25Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M12 7.5 15.9 9.75v4.5L12 16.5l-3.9-2.25v-4.5L12 7.5Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function GeminiLogo({ className = "w-3.5 h-3.5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true" {...props}>
      <path
        d="M12 2.5c.9 5.3 4.2 8.6 9.5 9.5-5.3.9-8.6 4.2-9.5 9.5-.9-5.3-4.2-8.6-9.5-9.5 5.3-.9 8.6-4.2 9.5-9.5Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function OpenCodeLogo({ className = "w-3.5 h-3.5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true" {...props}>
      <rect x="3" y="4" width="18" height="16" rx="3" stroke="currentColor" strokeWidth="1.8" />
      <path d="M7.5 9.5 10.5 12l-3 2.5M12.5 14.5h4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function MockLogo({ className = "w-3.5 h-3.5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true" {...props}>
      <path d="M12 3 20 7.5v9L12 21 4 16.5v-9L12 3Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M12 12v9M12 12l8-4.5M12 12 4 7.5" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

export function PlusIcon({ className = "w-4 h-4", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <path d="M8 3.25v9.5M3.25 8h9.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function HashIcon({ className = "w-4 h-4", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <path d="M6.25 2.5 4.75 13.5M11.25 2.5l-1.5 11M2.75 6h10.5M2.25 10h10.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export function ClockIcon({ className = "w-4 h-4", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.5" />
      <path d="M8 4.75V8l2.25 1.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function SparklesIcon({ className = "w-4 h-4", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <path d="M8 2.25 9.35 6.1 13.25 7.5 9.35 8.9 8 12.75 6.65 8.9 2.75 7.5 6.65 6.1 8 2.25Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M12.5 2.25v2M11.5 3.25h2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}

export function GearIcon({ className = "w-4 h-4", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <circle cx="8" cy="8" r="2.25" stroke="currentColor" strokeWidth="1.4" />
      <path
        d="M8 1.75v1.4M8 12.85v1.4M1.75 8h1.4M12.85 8h1.4M3.58 3.58l1 1M11.42 11.42l1 1M12.42 3.58l-1 1M4.58 11.42l-1 1"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function ResetIcon({ className = "w-4 h-4", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <path d="M3 8a5 5 0 1 0 1.46-3.54L3 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M3 3v3h3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function SendIcon({ className = "w-4 h-4", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <path d="M8 13V3.25M8 3.25 4.25 7M8 3.25 11.75 7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function StopIcon({ className = "w-3.5 h-3.5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <rect x="4" y="4" width="8" height="8" rx="1.5" fill="currentColor" />
    </svg>
  );
}

export function CloseIcon({ className = "w-4 h-4", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <path d="M4.25 4.25 11.75 11.75M11.75 4.25l-7.5 7.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function ChevronRightIcon({ className = "w-3.5 h-3.5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <path d="M6 3.75 10.25 8 6 12.25" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function PlayIcon({ className = "w-3.5 h-3.5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <path d="M4.5 3.25 12.5 8l-8 4.75V3.25Z" fill="currentColor" />
    </svg>
  );
}

export function TrashIcon({ className = "w-3.5 h-3.5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <path d="M3 4.5h10M6 4.5V3a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5M4.5 4.5l.6 8.2a1 1 0 0 0 1 .93h3.8a1 1 0 0 0 1-.93l.6-8.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function CheckIcon({ className = "w-3.5 h-3.5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <path d="M3.25 8.5 6.5 11.75 12.75 4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function AlertIcon({ className = "w-4 h-4", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <path d="M8 2.25 14 13H2L8 2.25Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M8 6.25v3.25" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="8" cy="11.25" r="0.75" fill="currentColor" />
    </svg>
  );
}

export function WrenchIcon({ className = "w-3.5 h-3.5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <path
        d="M10.8 2.6a3.2 3.2 0 0 0-3.7 4.4L3 11.1a1.3 1.3 0 1 0 1.9 1.9l4.1-4.1a3.2 3.2 0 0 0 4.4-3.7l-1.8 1.8-1.6-.4-.4-1.6 1.2-2.4Z"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function CopyIcon({ className = "w-3.5 h-3.5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
      <path d="M10.5 5.5V4a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

export function MenuIcon({ className = "w-4 h-4", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <path d="M2.5 4h11M2.5 8h11M2.5 12h11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export function ArrowDownIcon({ className = "w-3.5 h-3.5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <path d="M8 3v10M8 13l-3.5-3.5M8 13l3.5-3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function SplitRightIcon({ className = "w-3.5 h-3.5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <rect x="2" y="2.5" width="12" height="11" rx="1.75" stroke="currentColor" strokeWidth="1.35" />
      <path d="M8 2.5v11" stroke="currentColor" strokeWidth="1.35" />
    </svg>
  );
}

export function SplitDownIcon({ className = "w-3.5 h-3.5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <rect x="2" y="2.5" width="12" height="11" rx="1.75" stroke="currentColor" strokeWidth="1.35" />
      <path d="M2 8h12" stroke="currentColor" strokeWidth="1.35" />
    </svg>
  );
}

export function GitDiffIcon({ className = "w-3.5 h-3.5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <path d="M8 3.25v4.5M5.75 5.5h4.5M5.75 11.5h4.5" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" />
    </svg>
  );
}

export function FolderIcon({ className = "w-3.5 h-3.5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <path d="M2 4.25A1.25 1.25 0 0 1 3.25 3h3l1.3 1.45h5.2A1.25 1.25 0 0 1 14 5.7v6.05A1.25 1.25 0 0 1 12.75 13h-9.5A1.25 1.25 0 0 1 2 11.75V4.25Z" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round" />
    </svg>
  );
}

export function FileIcon({ className = "w-3.5 h-3.5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <path d="M4 2.25h5.25L12.5 5.5v8.25H4a1 1 0 0 1-1-1v-9.5a1 1 0 0 1 1-1Z" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round" />
      <path d="M9 2.25V5.5h3.5" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
    </svg>
  );
}

export function PullRequestIcon({ className = "w-3.5 h-3.5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <circle cx="4.5" cy="4" r="1.5" stroke="currentColor" strokeWidth="1.35" />
      <circle cx="4.5" cy="12" r="1.5" stroke="currentColor" strokeWidth="1.35" />
      <circle cx="11.5" cy="12" r="1.5" stroke="currentColor" strokeWidth="1.35" />
      <path d="M4.5 5.5v5M11.5 10.5V6.25a2.25 2.25 0 0 0-2.25-2.25H8" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
      <path d="M9.25 2.5 7.75 4l1.5 1.5" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function TerminalIcon({ className = "w-3.5 h-3.5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <rect x="2" y="2.75" width="12" height="10.5" rx="1.75" stroke="currentColor" strokeWidth="1.35" />
      <path d="M4.75 6.25 7 8 4.75 9.75M8.25 10h2.75" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function ChatIcon({ className = "w-3.5 h-3.5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <path d="M3 4.25A1.75 1.75 0 0 1 4.75 2.5h6.5A1.75 1.75 0 0 1 13 4.25v5A1.75 1.75 0 0 1 11.25 11H6.5L3.5 13.5V11h-.5A1.75 1.75 0 0 1 3 9.25v-5Z" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round" />
    </svg>
  );
}

export function RefreshIcon({ className = "w-3.5 h-3.5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <path d="M13 8a5 5 0 1 1-1.46-3.54L13 6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M13 3v3h-3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function MaximizeIcon({ className = "w-3.5 h-3.5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5 9.25 6.75M2.5 13.5l4.25-4.25" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function MinimizeIcon({ className = "w-3.5 h-3.5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <path d="M10 2.5v3.5h3.5M6 13.5V10H2.5M10 6l3.5-3.5M6 10l-3.5 3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function ExternalLinkIcon({ className = "w-3.5 h-3.5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <path d="M9.5 2.5h4v4M13.5 2.5 7.5 8.5M12 9v3.25A1.25 1.25 0 0 1 10.75 13.5H3.75A1.25 1.25 0 0 1 2.5 12.25v-7A1.25 1.25 0 0 1 3.75 4H7" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function LayoutGridIcon({ className = "w-3.5 h-3.5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <rect x="2" y="2" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.35" />
      <rect x="9" y="2" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.35" />
      <rect x="2" y="9" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.35" />
      <rect x="9" y="9" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.35" />
    </svg>
  );
}

export function GitBranchIcon({ className = "w-3.5 h-3.5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
      <circle cx="5" cy="3.75" r="1.5" stroke="currentColor" strokeWidth="1.35" />
      <circle cx="5" cy="12.25" r="1.5" stroke="currentColor" strokeWidth="1.35" />
      <circle cx="11.25" cy="6.25" r="1.5" stroke="currentColor" strokeWidth="1.35" />
      <path d="M5 5.25v5.5M11.25 7.75c0 2-1.5 2.75-6.25 2.75" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
    </svg>
  );
}
