import { Fragment, memo, type ReactNode } from "react";
import { motion } from "motion/react";
import { CodeBlock } from "./chat/CodeBlock";
import { cn, useReducedMotion } from "./ui";

function isSafeHref(raw: string): boolean {
  const trimmed = raw.trim().toLowerCase();
  return (
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("mailto:")
  );
}

function StreamingCaret() {
  const reduced = useReducedMotion();
  return (
    <motion.span
      aria-hidden="true"
      data-streaming-caret="true"
      animate={reduced ? { opacity: 0.85 } : { opacity: [1, 1, 0, 0] }}
      transition={
        reduced
          ? undefined
          : {
              duration: 0.95,
              repeat: Infinity,
              ease: "linear",
              times: [0, 0.49, 0.5, 1],
            }
      }
      style={{
        backgroundColor: "oklch(var(--bot-tint-l) var(--bot-tint-c) var(--bot-hue, 265))",
      }}
      className="inline-block w-[2px] h-[1.05em] ml-[2px] align-[-0.14em] rounded-[1px]"
    />
  );
}

/**
 * Renders inline markdown tokens (`code`, links, **bold**, *italic*, ~~strike~~,
 * bare https?:// URLs, and @mentions) strictly as React elements.
 * Never uses dangerouslySetInnerHTML.
 */
function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const tokenRe =
    /(`[^`\n]+`)|(\[([^\]]+)\]\(([^)\s]+)\))|(\*\*([^*\n]+)\*\*)|(__([^_\n]+)__)|(~~([^~\n]+)~~)|(\*([^*\n]+)\*)|((?:^|(?<=\s))_([^_\n]+)_(?=$|[\s.,!?:;]))|(https?:\/\/[^\s<>()]+)|((?:^|(?<=\s))@[a-z0-9][a-z0-9-]{0,31}\b)/g;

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
          className="px-1.5 py-[1px] rounded-[5px] bg-code-bg border border-subtle font-mono text-[12.5px] text-primary"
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
            className="text-brand-fg underline decoration-brand/40 underline-offset-2 hover:decoration-brand transition-colors duration-[90ms]"
          >
            {renderInline(label, `${key}-l`)}
          </a>,
        );
      } else {
        nodes.push(match[0]);
      }
    } else if (match[5]) {
      nodes.push(
        <strong key={key} className="font-semibold text-primary">
          {renderInline(match[6], `${key}-b`)}
        </strong>,
      );
    } else if (match[7]) {
      nodes.push(
        <strong key={key} className="font-semibold text-primary">
          {renderInline(match[8], `${key}-b2`)}
        </strong>,
      );
    } else if (match[9]) {
      nodes.push(
        <del key={key} className="text-muted line-through">
          {renderInline(match[10], `${key}-s`)}
        </del>,
      );
    } else if (match[11]) {
      nodes.push(
        <em key={key} className="italic">
          {renderInline(match[12], `${key}-i`)}
        </em>,
      );
    } else if (match[13]) {
      nodes.push(
        <em key={key} className="italic">
          {renderInline(match[14], `${key}-i2`)}
        </em>,
      );
    } else if (match[15]) {
      let url = match[15];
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
            className="text-brand-fg underline decoration-brand/40 underline-offset-2 hover:decoration-brand break-all transition-colors duration-[90ms]"
          >
            {url}
          </a>
          {trailing}
        </Fragment>,
      );
    } else if (match[16]) {
      nodes.push(
        <span
          key={key}
          className="inline-flex items-center px-1.5 py-[0.5px] rounded-[4px] bg-elevated border border-subtle font-mono text-[12.5px] font-medium text-primary"
        >
          {match[16]}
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

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  return /^\s*\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/.test(line);
}

type ParsedBlock =
  | { kind: "code"; key: string; lang: string; code: string }
  | { kind: "hr"; key: string }
  | { kind: "heading"; key: string; level: number; text: string }
  | { kind: "blockquote"; key: string; lines: string[] }
  | { kind: "ul"; key: string; items: string[] }
  | { kind: "ol"; key: string; items: string[] }
  | { kind: "table"; key: string; headers: string[]; rows: string[][] }
  | { kind: "paragraph"; key: string; lines: string[] };

function parseMarkdownBlocks(text: string): ParsedBlock[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ParsedBlock[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code block (gracefully handles unclosed blocks while streaming)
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
      blocks.push({
        kind: "code",
        key: `cb-${blockKey++}`,
        lang,
        code: codeLines.join("\n"),
      });
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})\s*$/.test(line.trim())) {
      blocks.push({ kind: "hr", key: `hr-${blockKey++}` });
      i++;
      continue;
    }

    // Heading (# to ####)
    const heading = line.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      blocks.push({
        kind: "heading",
        key: `h-${blockKey++}`,
        level: heading[1].length,
        text: heading[2],
      });
      i++;
      continue;
    }

    // GFM Table
    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = splitTableRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      blocks.push({
        kind: "table",
        key: `tbl-${blockKey++}`,
        headers,
        rows,
      });
      continue;
    }

    // Blockquote
    if (line.startsWith("> ") || line === ">") {
      const quoteLines: string[] = [];
      while (i < lines.length && (lines[i].startsWith("> ") || lines[i] === ">")) {
        quoteLines.push(lines[i].replace(/^>\s?/, ""));
        i++;
      }
      blocks.push({
        kind: "blockquote",
        key: `q-${blockKey++}`,
        lines: quoteLines,
      });
      continue;
    }

    // Unordered list
    if (/^\s*[-*•]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*•]\s+/, ""));
        i++;
      }
      blocks.push({
        kind: "ul",
        key: `ul-${blockKey++}`,
        items,
      });
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ""));
        i++;
      }
      blocks.push({
        kind: "ol",
        key: `ol-${blockKey++}`,
        items,
      });
      continue;
    }

    // Regular paragraph
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !lines[i].startsWith("```") &&
      !/^#{1,4}\s+/.test(lines[i]) &&
      !/^\s*[-*•]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i]) &&
      !lines[i].startsWith("> ") &&
      lines[i] !== ">" &&
      !/^(-{3,}|\*{3,}|_{3,})\s*$/.test(lines[i].trim()) &&
      !(lines[i].includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      paraLines.push(lines[i]);
      i++;
    }
    blocks.push({
      kind: "paragraph",
      key: `p-${blockKey++}`,
      lines: paraLines,
    });
  }

  return blocks;
}

export interface MarkdownProps {
  text: string;
  streaming?: boolean;
  className?: string;
}

export const Markdown = memo(function Markdown({
  text,
  streaming = false,
  className = "",
}: MarkdownProps) {
  if (!text) {
    return streaming ? (
      <div className={cn("text-chat text-primary", className)}>
        <StreamingCaret />
      </div>
    ) : null;
  }

  const blocks = parseMarkdownBlocks(text);
  const lastIdx = blocks.length - 1;
  let caretPlaced = false;

  const rendered = blocks.map((block, bIdx) => {
    const isLast = bIdx === lastIdx;
    const attachCaret = streaming && isLast;

    switch (block.kind) {
      case "code":
        return <CodeBlock key={block.key} lang={block.lang} code={block.code} />;

      case "hr":
        return <hr key={block.key} className="my-3 border-subtle" />;

      case "heading": {
        if (attachCaret) caretPlaced = true;
        const sizeClass =
          block.level === 1
            ? "text-[16px] leading-[1.35] font-semibold mt-4 mb-1.5 first:mt-0"
            : block.level === 2
              ? "text-[15px] leading-[1.4] font-semibold mt-3.5 mb-1.5 first:mt-0"
              : "text-[14px] leading-[1.45] font-semibold mt-3 mb-1 first:mt-0";
        return (
          <div key={block.key} className={cn(sizeClass, "text-primary tracking-[-0.01em]")}>
            {renderInline(block.text, block.key)}
            {attachCaret && <StreamingCaret />}
          </div>
        );
      }

      case "blockquote": {
        if (attachCaret) caretPlaced = true;
        return (
          <blockquote
            key={block.key}
            className="my-2.5 pl-3 border-l-2 border-strong text-secondary space-y-1"
          >
            {block.lines.map((ql, idx) => (
              <p key={idx} className="m-0">
                {renderInline(ql, `${block.key}-${idx}`)}
                {attachCaret && idx === block.lines.length - 1 && <StreamingCaret />}
              </p>
            ))}
          </blockquote>
        );
      }

      case "ul": {
        if (attachCaret) caretPlaced = true;
        return (
          <ul key={block.key} className="my-2 pl-5 list-disc space-y-1 marker:text-muted">
            {block.items.map((item, idx) => (
              <li key={idx} className="leading-[1.6]">
                {renderInline(item, `${block.key}-${idx}`)}
                {attachCaret && idx === block.items.length - 1 && <StreamingCaret />}
              </li>
            ))}
          </ul>
        );
      }

      case "ol": {
        if (attachCaret) caretPlaced = true;
        return (
          <ol key={block.key} className="my-2 pl-5 list-decimal space-y-1 marker:text-muted">
            {block.items.map((item, idx) => (
              <li key={idx} className="leading-[1.6]">
                {renderInline(item, `${block.key}-${idx}`)}
                {attachCaret && idx === block.items.length - 1 && <StreamingCaret />}
              </li>
            ))}
          </ol>
        );
      }

      case "table": {
        return (
          <div
            key={block.key}
            className="my-2.5 overflow-x-auto rounded-[8px] border border-subtle bg-surface/40"
          >
            <table className="w-full border-collapse text-[13px] tabular-nums">
              <thead>
                <tr className="border-b border-subtle bg-elevated/60">
                  {block.headers.map((h, idx) => (
                    <th
                      key={idx}
                      className="px-3 py-1.5 text-left text-[12px] font-medium text-secondary whitespace-nowrap"
                    >
                      {renderInline(h, `${block.key}-th-${idx}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, rIdx) => (
                  <tr key={rIdx} className="border-b last:border-b-0 border-subtle">
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} className="px-3 py-1.5 text-primary align-top">
                        {renderInline(cell, `${block.key}-td-${rIdx}-${cIdx}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }

      case "paragraph": {
        if (attachCaret) caretPlaced = true;
        return (
          <p
            key={block.key}
            className="my-2 first:mt-0 last:mb-0 leading-[1.6] whitespace-pre-wrap break-words"
          >
            {block.lines.map((pl, idx) => (
              <Fragment key={idx}>
                {idx > 0 && <br />}
                {renderInline(pl, `${block.key}-${idx}`)}
              </Fragment>
            ))}
            {attachCaret && <StreamingCaret />}
          </p>
        );
      }
    }
  });

  return (
    <div className={cn("text-chat text-primary", className)}>
      {rendered}
      {streaming && !caretPlaced && (
        <div className="mt-1">
          <StreamingCaret />
        </div>
      )}
    </div>
  );
});
