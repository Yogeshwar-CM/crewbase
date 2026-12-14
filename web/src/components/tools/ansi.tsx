import { Fragment, type CSSProperties, type ReactNode } from "react";

const DARK_PALETTE: Record<number, string> = {
  30: "#71717a",
  31: "#f87171",
  32: "#4ade80",
  33: "#fbbf24",
  34: "#60a5fa",
  35: "#c084fc",
  36: "#22d3ee",
  37: "#e4e4e7",
  90: "#71717a",
  91: "#fca5a5",
  92: "#86efac",
  93: "#fde68a",
  94: "#93c5fd",
  95: "#d8b4fe",
  96: "#67e8f9",
  97: "#ffffff",
};

const LIGHT_PALETTE: Record<number, string> = {
  30: "#52525b",
  31: "#b91c1c",
  32: "#15803d",
  33: "#a16207",
  34: "#1d4ed8",
  35: "#7e22ce",
  36: "#0e7490",
  37: "#27272a",
  90: "#71717a",
  91: "#dc2626",
  92: "#16a34a",
  93: "#b45309",
  94: "#2563eb",
  95: "#9333ea",
  96: "#0891b2",
  97: "#18181b",
};

function ansi256ToCss(n: number, isLight: boolean): string {
  if (n < 16) {
    const code = n < 8 ? 30 + n : 90 + (n - 8);
    return (isLight ? LIGHT_PALETTE : DARK_PALETTE)[code];
  }
  if (n >= 232) {
    const gray = 8 + (n - 232) * 10;
    return `rgb(${gray}, ${gray}, ${gray})`;
  }
  const idx = n - 16;
  const r = Math.floor(idx / 36);
  const g = Math.floor((idx % 36) / 6);
  const b = idx % 6;
  const step = (v: number) => (v === 0 ? 0 : 55 + v * 40);
  return `rgb(${step(r)}, ${step(g)}, ${step(b)})`;
}

function linkifySegment(text: string, keyPrefix: string): ReactNode {
  const urlRe = /https?:\/\/[^\s<>()"'\x00-\x1f]+/g;
  const parts: ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  let i = 0;

  while ((match = urlRe.exec(text)) !== null) {
    if (match.index > last) {
      parts.push(text.slice(last, match.index));
    }
    let url = match[0];
    let trailing = "";
    while (/[.,!?:;)\]]$/.test(url)) {
      trailing = url.slice(-1) + trailing;
      url = url.slice(0, -1);
    }
    if (url.startsWith("http://") || url.startsWith("https://")) {
      parts.push(
        <Fragment key={`${keyPrefix}-u-${i++}`}>
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="underline decoration-current/45 underline-offset-2 hover:decoration-current"
          >
            {url}
          </a>
          {trailing}
        </Fragment>,
      );
    } else {
      parts.push(match[0]);
    }
    last = urlRe.lastIndex;
  }

  if (last === 0) return text;
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

export function renderAnsiWithLinks(text: string, isLight: boolean): ReactNode {
  // Strip OSC sequences and non-SGR CSI control sequences, normalize CR
  const clean = text
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "")
    .replace(/\x1b\[[0-9;?]*[A-LN-Za-ln-z]/g, "")
    .replace(/\r(?!\n)/g, "");

  const palette = isLight ? LIGHT_PALETTE : DARK_PALETTE;
  const parts = clean.split(/(\x1b\[[0-9;]*m)/g);

  let fg: string | undefined;
  let bg: string | undefined;
  let bold = false;
  let dim = false;
  let italic = false;
  let underline = false;
  let inverse = false;

  const out: ReactNode[] = [];

  for (let idx = 0; idx < parts.length; idx++) {
    const part = parts[idx];
    const m = part.match(/^\x1b\[([0-9;]*)m$/);
    if (m) {
      const codes = (m[1] || "0").split(";").map((c) => Number.parseInt(c || "0", 10));
      for (let i = 0; i < codes.length; i++) {
        const code = codes[i];
        if (code === 0) {
          fg = undefined;
          bg = undefined;
          bold = false;
          dim = false;
          italic = false;
          underline = false;
          inverse = false;
        } else if (code === 1) bold = true;
        else if (code === 2) dim = true;
        else if (code === 3) italic = true;
        else if (code === 4) underline = true;
        else if (code === 7) inverse = true;
        else if (code === 22) {
          bold = false;
          dim = false;
        } else if (code === 23) italic = false;
        else if (code === 24) underline = false;
        else if (code === 27) inverse = false;
        else if (code === 39) fg = undefined;
        else if (code === 49) bg = undefined;
        else if (palette[code]) {
          fg = palette[code];
        } else if (code >= 40 && code <= 47) {
          bg = palette[code - 10];
        } else if (code >= 100 && code <= 107) {
          bg = palette[code - 10];
        } else if ((code === 38 || code === 48) && codes[i + 1] === 5 && codes[i + 2] !== undefined) {
          const css = ansi256ToCss(codes[i + 2], isLight);
          if (code === 38) fg = css;
          else bg = css;
          i += 2;
        } else if (
          (code === 38 || code === 48) &&
          codes[i + 1] === 2 &&
          codes[i + 4] !== undefined
        ) {
          const css = `rgb(${codes[i + 2]}, ${codes[i + 3]}, ${codes[i + 4]})`;
          if (code === 38) fg = css;
          else bg = css;
          i += 4;
        }
      }
      continue;
    }

    if (!part) continue;

    const style: CSSProperties = {};
    if (inverse) {
      style.color = bg ?? "var(--code-bg)";
      style.backgroundColor = fg ?? "var(--text-primary)";
    } else {
      if (fg) style.color = fg;
      if (bg) style.backgroundColor = bg;
    }
    if (dim) style.opacity = 0.65;

    const cls = [
      bold && "font-semibold",
      italic && "italic",
      underline && "underline underline-offset-2",
    ]
      .filter(Boolean)
      .join(" ");

    const content = linkifySegment(part, `seg-${idx}`);
    if (cls || Object.keys(style).length > 0) {
      out.push(
        <span key={idx} className={cls || undefined} style={style}>
          {content}
        </span>,
      );
    } else {
      out.push(<Fragment key={idx}>{content}</Fragment>);
    }
  }

  return out;
}
