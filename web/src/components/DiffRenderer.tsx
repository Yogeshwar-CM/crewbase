import { useMemo } from "react";

interface ParsedDiffLine {
  kind: "meta" | "hunk" | "add" | "del" | "ctx";
  oldLine: number | null;
  newLine: number | null;
  text: string;
}

function parseUnifiedDiff(diff: string): ParsedDiffLine[] {
  const lines = diff.split("\n");
  const out: ParsedDiffLine[] = [];
  let oldNum = 0;
  let newNum = 0;

  for (const line of lines) {
    if (
      line.startsWith("diff --git ") ||
      line.startsWith("index ") ||
      line.startsWith("--- ") ||
      line.startsWith("+++ ") ||
      line.startsWith("new file mode") ||
      line.startsWith("deleted file mode") ||
      line.startsWith("rename from ") ||
      line.startsWith("rename to ") ||
      line.startsWith("Binary files ")
    ) {
      out.push({ kind: "meta", oldLine: null, newLine: null, text: line });
      continue;
    }

    if (line.startsWith("@@")) {
      const m = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
      if (m) {
        oldNum = Number.parseInt(m[1], 10);
        newNum = Number.parseInt(m[2], 10);
      }
      out.push({ kind: "hunk", oldLine: null, newLine: null, text: line });
      continue;
    }

    if (line.startsWith("+")) {
      out.push({ kind: "add", oldLine: null, newLine: newNum++, text: line.slice(1) });
    } else if (line.startsWith("-")) {
      out.push({ kind: "del", oldLine: oldNum++, newLine: null, text: line.slice(1) });
    } else if (line.startsWith(" ")) {
      out.push({ kind: "ctx", oldLine: oldNum++, newLine: newNum++, text: line.slice(1) });
    } else if (line.length > 0) {
      out.push({ kind: "ctx", oldLine: null, newLine: null, text: line });
    }
  }
  return out;
}

export function DiffRenderer({ diff, emptyMessage = "No diff to display." }: { diff: string; emptyMessage?: string }) {
  const rows = useMemo(() => (diff.trim() ? parseUnifiedDiff(diff) : []), [diff]);

  if (rows.length === 0) {
    return (
      <div className="h-full flex items-center justify-center text-xs text-fg-muted p-6">
        {emptyMessage}
      </div>
    );
  }

  return (
    <div className="font-mono text-[12px] leading-[1.55] overflow-auto h-full bg-code-bg">
      <div className="min-w-max py-1">
        {rows.map((row, idx) => {
          if (row.kind === "meta") {
            const isFileBoundary = row.text.startsWith("diff --git ");
            return (
              <div
                key={idx}
                className={`px-3 py-0.5 text-[11px] text-fg-muted select-text ${
                  isFileBoundary ? "mt-2 first:mt-0 border-t border-b border-border-subtle bg-elevated/70 text-fg-secondary font-medium py-1" : ""
                }`}
              >
                {row.text}
              </div>
            );
          }

          if (row.kind === "hunk") {
            return (
              <div
                key={idx}
                className="px-3 py-1 text-[11px] bg-sky-500/8 text-sky-300/90 border-y border-border-subtle/70 select-text"
              >
                {row.text}
              </div>
            );
          }

          const rowBg =
            row.kind === "add"
              ? "bg-emerald-500/10 text-emerald-200"
              : row.kind === "del"
                ? "bg-rose-500/10 text-rose-200"
                : "text-fg-secondary";

          const marker = row.kind === "add" ? "+" : row.kind === "del" ? "-" : " ";
          const markerColor =
            row.kind === "add"
              ? "text-emerald-400"
              : row.kind === "del"
                ? "text-rose-400"
                : "text-fg-muted/40";

          return (
            <div key={idx} className={`flex items-stretch hover:brightness-110 ${rowBg}`}>
              <span className="w-10 shrink-0 text-right pr-2 select-none text-[11px] text-fg-muted/55 border-r border-border-subtle/40">
                {row.oldLine ?? ""}
              </span>
              <span className="w-10 shrink-0 text-right pr-2 select-none text-[11px] text-fg-muted/55 border-r border-border-subtle/40">
                {row.newLine ?? ""}
              </span>
              <span className={`w-5 shrink-0 text-center select-none font-semibold ${markerColor}`}>
                {marker}
              </span>
              <span className="pr-4 whitespace-pre select-text">{row.text}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
