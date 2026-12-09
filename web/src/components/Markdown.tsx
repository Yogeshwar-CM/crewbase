import { Fragment, useState, type ReactNode } from "react";
import { CheckIcon, CopyIcon } from "./Icons";

function isSafeHref(raw: string): boolean {
  const trimmed = raw.trim().toLowerCase();
  return (
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("mailto:")
  );
}

/**
 * Renders inline markdown tokens (code, bold, italic, links, @mentions)
 * strictly as React elements — never uses dangerouslySetInnerHTML.
 */
function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  // Matches: `code`, [label](url), **bold**, __bold__, *italic*, _italic_, or bare https?:// links
  const tokenRe =
    /(`[^`\n]+`)|(\[([^\]]+)\]\(([^)\s]+)\))|(\*\*([^*\n]+)\*\*)|(__([^_\n]+)__)|(\*([^*\n]+)\*)|((?:^|(?<=\s))_([^_\n]+)_(?=$|[\s.,!?:;]))|(https?:\/\/[^\s<>()]+)|((?:^|(?<=\s))@[a-z0-9][a-z0-9-]{0,31}\b)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const key = `${keyPrefix}-${idx++}`;

    if (match[1]) {
      const code = match[1].slice(1, -1);
      nodes.push(
        <code
          key={key}
          className="px-1.5 py-0.5 rounded bg-code-bg border border-border-subtle font-mono text-[0.86em] text-fg"
        >
          {code}
        </code>,
      );
    } else if (match[2]) {
      const label = match[3];
      const href = match[4];
      if (isSafeHref(href)) {
        nodes.push(
          <a
            key={key}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-accent-text underline decoration-accent/40 underline-offset-2 hover:decoration-accent"
          >
            {renderInline(label, `${key}-l`)}
          </a>,
        );
      } else {
        nodes.push(match[0]);
      }
    } else if (match[5]) {
      nodes.push(
        <strong key={key} className="font-semibold text-fg">
          {renderInline(match[6], `${key}-b`)}
        </strong>,
      );
    } else if (match[7]) {
      nodes.push(
        <strong key={key} className="font-semibold text-fg">
          {renderInline(match[8], `${key}-b2`)}
        </strong>,
      );
    } else if (match[9]) {
      nodes.push(
        <em key={key} className="italic">
          {renderInline(match[10], `${key}-i`)}
        </em>,
      );
    } else if (match[11]) {
      nodes.push(
        <em key={key} className="italic">
          {renderInline(match[12], `${key}-i2`)}
        </em>,
      );
    } else if (match[13]) {
      let url = match[13];
      let trailing = "";
      while (/[.,!?:;)]$/.test(url)) {
        trailing = url.slice(-1) + trailing;
        url = url.slice(0, -1);
      }
      nodes.push(
        <Fragment key={key}>
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-accent-text underline decoration-accent/40 underline-offset-2 hover:decoration-accent break-all"
          >
            {url}
          </a>
          {trailing}
        </Fragment>,
      );
    } else if (match[14]) {
      nodes.push(
        <span
          key={key}
          className="inline-block px-1 py-0 rounded bg-accent-soft text-accent-text font-medium"
        >
          {match[14]}
        </span>,
      );
    }

    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="my-2 rounded-lg overflow-hidden border border-border-subtle bg-code-bg">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-border-subtle text-[11px] text-fg-muted">
        <span className="font-mono">{lang || "text"}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-hover text-fg-muted hover:text-fg transition-colors"
          aria-label="Copy code"
        >
          {copied ? <CheckIcon className="w-3 h-3 text-success" /> : <CopyIcon className="w-3 h-3" />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <pre className="p-3 overflow-x-auto text-[12.5px] leading-relaxed font-mono text-fg m-0">
        <code>{code}</code>
      </pre>
    </div>
  );
}

interface MarkdownProps {
  text: string;
  className?: string;
}

export function Markdown({ text, className = "" }: MarkdownProps) {
  if (!text) return null;

  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Skip blank lines
    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code block
    const fence = line.match(/^```(\S*)\s*$/);
    if (fence) {
      const lang = fence[1] ?? "";
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length && lines[i].startsWith("```")) i++;
      blocks.push(<CodeBlock key={`cb-${blockKey++}`} lang={lang} code={codeLines.join("\n")} />);
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})\s*$/.test(line.trim())) {
      blocks.push(<hr key={`hr-${blockKey++}`} className="my-2.5 border-border-subtle" />);
      i++;
      continue;
    }

    // Heading (#, ##, ###)
    const heading = line.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      const level = heading[1].length;
      const content = renderInline(heading[2], `h-${blockKey}`);
      const sizeClass =
        level === 1
          ? "text-base font-semibold mt-3 mb-1.5"
          : level === 2
            ? "text-[14.5px] font-semibold mt-2.5 mb-1"
            : "text-[13.5px] font-semibold mt-2 mb-1";
      blocks.push(
        <div key={`h-${blockKey++}`} className={`${sizeClass} text-fg`}>
          {content}
        </div>,
      );
      i++;
      continue;
    }

    // Blockquote
    if (line.startsWith("> ") || line === ">") {
      const quoteLines: string[] = [];
      while (i < lines.length && (lines[i].startsWith("> ") || lines[i] === ">")) {
        quoteLines.push(lines[i].replace(/^>\s?/, ""));
        i++;
      }
      const k = blockKey++;
      blocks.push(
        <blockquote
          key={`q-${k}`}
          className="my-2 pl-3 border-l-2 border-border-strong text-fg-secondary space-y-1"
        >
          {quoteLines.map((ql, idx) => (
            <p key={idx} className="m-0">
              {renderInline(ql, `q-${k}-${idx}`)}
            </p>
          ))}
        </blockquote>,
      );
      continue;
    }

    // Unordered list
    if (/^\s*[-*•]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*•]\s+/, ""));
        i++;
      }
      const k = blockKey++;
      blocks.push(
        <ul key={`ul-${k}`} className="my-1.5 pl-5 list-disc space-y-0.5">
          {items.map((item, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInline(item, `ul-${k}-${idx}`)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ""));
        i++;
      }
      const k = blockKey++;
      blocks.push(
        <ol key={`ol-${k}`} className="my-1.5 pl-5 list-decimal space-y-0.5">
          {items.map((item, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInline(item, `ol-${k}-${idx}`)}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    // Regular paragraph (consume consecutive plain lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !lines[i].startsWith("```") &&
      !/^#{1,4}\s+/.test(lines[i]) &&
      !/^\s*[-*•]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i]) &&
      !lines[i].startsWith("> ") &&
      lines[i] !== ">"
    ) {
      paraLines.push(lines[i]);
      i++;
    }
    const k = blockKey++;
    blocks.push(
      <p key={`p-${k}`} className="my-1.5 first:mt-0 last:mb-0 leading-relaxed whitespace-pre-wrap break-words">
        {paraLines.map((pl, idx) => (
          <Fragment key={idx}>
            {idx > 0 && <br />}
            {renderInline(pl, `p-${k}-${idx}`)}
          </Fragment>
        ))}
      </p>,
    );
  }

  return <div className={`text-[14px] text-fg ${className}`}>{blocks}</div>;
}
