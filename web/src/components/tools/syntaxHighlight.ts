export type TokenKind = "keyword" | "string" | "comment" | "number" | "plain";

export interface HighlightToken {
  kind: TokenKind;
  text: string;
}

export const TOKEN_CLASSES: Record<TokenKind, string> = {
  keyword: "text-brand-fg font-medium",
  string: "text-success-text",
  comment: "text-muted italic",
  number: "text-warning-text",
  plain: "text-primary",
};

type LangFamily = "js" | "json" | "md" | "py" | "sh" | "plain";

function resolveFamily(lang: string): LangFamily {
  const l = lang.toLowerCase();
  if (l === "typescript" || l === "tsx" || l === "javascript" || l === "jsx" || l === "ts" || l === "js") {
    return "js";
  }
  if (l === "json" || l === "jsonc") return "json";
  if (l === "markdown" || l === "md" || l === "mdx") return "md";
  if (l === "python" || l === "py") return "py";
  if (l === "bash" || l === "sh" || l === "zsh" || l === "shell") return "sh";
  return "plain";
}

const JS_KEYWORDS = new Set([
  "as", "async", "await", "break", "case", "catch", "class", "const", "continue",
  "debugger", "default", "delete", "do", "else", "enum", "export", "extends",
  "false", "finally", "for", "from", "function", "if", "implements", "import",
  "in", "instanceof", "interface", "let", "new", "null", "of", "package",
  "private", "protected", "public", "readonly", "return", "static", "super",
  "switch", "this", "throw", "true", "try", "type", "typeof", "undefined",
  "var", "void", "while", "with", "yield", "satisfies", "declare", "keyof",
]);

const PY_KEYWORDS = new Set([
  "False", "None", "True", "and", "as", "assert", "async", "await", "break",
  "class", "continue", "def", "del", "elif", "else", "except", "finally", "for",
  "from", "global", "if", "import", "in", "is", "lambda", "nonlocal", "not",
  "or", "pass", "raise", "return", "try", "while", "with", "yield", "match", "case",
]);

const SH_KEYWORDS = new Set([
  "if", "then", "else", "elif", "fi", "case", "esac", "for", "select", "while",
  "until", "do", "done", "in", "function", "time", "coproc", "local", "export",
  "readonly", "unset", "return", "exit", "break", "continue", "true", "false",
  "source", "echo", "printf", "cd", "set", "shift", "trap",
]);

const JSON_KEYWORDS = new Set(["true", "false", "null"]);

interface ParserState {
  blockComment: boolean;
  quote: string | null; // "`" in js, or "\"\"\"" / "'''" in py
}

function pushToken(tokens: HighlightToken[], kind: TokenKind, text: string): void {
  if (!text) return;
  const last = tokens[tokens.length - 1];
  if (last && last.kind === kind) {
    last.text += text;
  } else {
    tokens.push({ kind, text });
  }
}

function tokenizeJsLine(line: string, state: ParserState): HighlightToken[] {
  const tokens: HighlightToken[] = [];
  let i = 0;

  while (i < line.length) {
    if (state.blockComment) {
      const end = line.indexOf("*/", i);
      if (end === -1) {
        pushToken(tokens, "comment", line.slice(i));
        return tokens;
      }
      pushToken(tokens, "comment", line.slice(i, end + 2));
      state.blockComment = false;
      i = end + 2;
      continue;
    }

    if (state.quote === "`") {
      let j = i;
      while (j < line.length) {
        if (line[j] === "\\") {
          j += 2;
          continue;
        }
        if (line[j] === "`") {
          j += 1;
          state.quote = null;
          break;
        }
        j += 1;
      }
      pushToken(tokens, "string", line.slice(i, j));
      i = j;
      continue;
    }

    const ch = line[i];
    const next = line[i + 1];

    if (ch === "/" && next === "/") {
      pushToken(tokens, "comment", line.slice(i));
      return tokens;
    }

    if (ch === "/" && next === "*") {
      const end = line.indexOf("*/", i + 2);
      if (end === -1) {
        pushToken(tokens, "comment", line.slice(i));
        state.blockComment = true;
        return tokens;
      }
      pushToken(tokens, "comment", line.slice(i, end + 2));
      i = end + 2;
      continue;
    }

    if (ch === '"' || ch === "'" || ch === "`") {
      const delim = ch;
      let j = i + 1;
      let closed = false;
      while (j < line.length) {
        if (line[j] === "\\") {
          j += 2;
          continue;
        }
        if (line[j] === delim) {
          j += 1;
          closed = true;
          break;
        }
        j += 1;
      }
      if (!closed && delim === "`") {
        state.quote = "`";
      }
      pushToken(tokens, "string", line.slice(i, j));
      i = j;
      continue;
    }

    if (/[0-9]/.test(ch) && (i === 0 || !/[A-Za-z0-9_$]/.test(line[i - 1]))) {
      const match = line.slice(i).match(/^(?:0[xXbBoO][0-9a-fA-F_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?n?)/);
      if (match) {
        pushToken(tokens, "number", match[0]);
        i += match[0].length;
        continue;
      }
    }

    if (/[A-Za-z_$]/.test(ch)) {
      const match = line.slice(i).match(/^[A-Za-z_$][A-Za-z0-9_$]*/);
      if (match) {
        const word = match[0];
        pushToken(tokens, JS_KEYWORDS.has(word) ? "keyword" : "plain", word);
        i += word.length;
        continue;
      }
    }

    pushToken(tokens, "plain", ch);
    i += 1;
  }

  return tokens;
}

function tokenizeJsonLine(line: string): HighlightToken[] {
  const tokens: HighlightToken[] = [];
  let i = 0;
  while (i < line.length) {
    const ch = line[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < line.length) {
        if (line[j] === "\\") {
          j += 2;
          continue;
        }
        if (line[j] === '"') {
          j += 1;
          break;
        }
        j += 1;
      }
      const rest = line.slice(j).trimStart();
      const isKey = rest.startsWith(":");
      pushToken(tokens, isKey ? "keyword" : "string", line.slice(i, j));
      i = j;
      continue;
    }
    if (ch === "-" || /[0-9]/.test(ch)) {
      const match = line.slice(i).match(/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/);
      if (match && (i === 0 || !/[A-Za-z0-9_]/.test(line[i - 1]))) {
        pushToken(tokens, "number", match[0]);
        i += match[0].length;
        continue;
      }
    }
    if (/[a-z]/.test(ch)) {
      const match = line.slice(i).match(/^[a-z]+/);
      if (match) {
        pushToken(tokens, JSON_KEYWORDS.has(match[0]) ? "keyword" : "plain", match[0]);
        i += match[0].length;
        continue;
      }
    }
    pushToken(tokens, "plain", ch);
    i += 1;
  }
  return tokens;
}

function tokenizePythonLine(line: string, state: ParserState): HighlightToken[] {
  const tokens: HighlightToken[] = [];
  let i = 0;
  while (i < line.length) {
    if (state.quote) {
      const end = line.indexOf(state.quote, i);
      if (end === -1) {
        pushToken(tokens, "string", line.slice(i));
        return tokens;
      }
      pushToken(tokens, "string", line.slice(i, end + 3));
      state.quote = null;
      i = end + 3;
      continue;
    }

    const ch = line[i];
    if (ch === "#") {
      pushToken(tokens, "comment", line.slice(i));
      return tokens;
    }

    const triple = line.slice(i, i + 3);
    if (triple === '"""' || triple === "'''") {
      const end = line.indexOf(triple, i + 3);
      if (end === -1) {
        pushToken(tokens, "string", line.slice(i));
        state.quote = triple;
        return tokens;
      }
      pushToken(tokens, "string", line.slice(i, end + 3));
      i = end + 3;
      continue;
    }

    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < line.length) {
        if (line[j] === "\\") {
          j += 2;
          continue;
        }
        if (line[j] === ch) {
          j += 1;
          break;
        }
        j += 1;
      }
      pushToken(tokens, "string", line.slice(i, j));
      i = j;
      continue;
    }

    if (/[0-9]/.test(ch) && (i === 0 || !/[A-Za-z0-9_]/.test(line[i - 1]))) {
      const match = line.slice(i).match(/^(?:0[xXbBoO][0-9a-fA-F_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?j?)/);
      if (match) {
        pushToken(tokens, "number", match[0]);
        i += match[0].length;
        continue;
      }
    }

    if (/[A-Za-z_]/.test(ch)) {
      const match = line.slice(i).match(/^[A-Za-z_][A-Za-z0-9_]*/);
      if (match) {
        const word = match[0];
        pushToken(tokens, PY_KEYWORDS.has(word) ? "keyword" : "plain", word);
        i += word.length;
        continue;
      }
    }

    pushToken(tokens, "plain", ch);
    i += 1;
  }
  return tokens;
}

function tokenizeShellLine(line: string): HighlightToken[] {
  const tokens: HighlightToken[] = [];
  let i = 0;
  while (i < line.length) {
    const ch = line[i];
    if (ch === "#" && (i === 0 || /\s/.test(line[i - 1]))) {
      pushToken(tokens, "comment", line.slice(i));
      return tokens;
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < line.length) {
        if (ch === '"' && line[j] === "\\") {
          j += 2;
          continue;
        }
        if (line[j] === ch) {
          j += 1;
          break;
        }
        j += 1;
      }
      pushToken(tokens, "string", line.slice(i, j));
      i = j;
      continue;
    }
    if (ch === "$") {
      const match = line.slice(i).match(/^\$(?:\{[^}]+\}|[A-Za-z_][A-Za-z0-9_]*|[0-9?*@#$-])/);
      if (match) {
        pushToken(tokens, "keyword", match[0]);
        i += match[0].length;
        continue;
      }
    }
    if (/[0-9]/.test(ch) && (i === 0 || /[\s=([,]/.test(line[i - 1]))) {
      const match = line.slice(i).match(/^\d+(?=\s|$|[;|&)])/);
      if (match) {
        pushToken(tokens, "number", match[0]);
        i += match[0].length;
        continue;
      }
    }
    if (/[A-Za-z_]/.test(ch) && (i === 0 || /[\s;|&(]/.test(line[i - 1]))) {
      const match = line.slice(i).match(/^[A-Za-z_][A-Za-z0-9_-]*/);
      if (match) {
        pushToken(tokens, SH_KEYWORDS.has(match[0]) ? "keyword" : "plain", match[0]);
        i += match[0].length;
        continue;
      }
    }
    pushToken(tokens, "plain", ch);
    i += 1;
  }
  return tokens;
}

function tokenizeMarkdownLine(line: string, state: ParserState): HighlightToken[] {
  if (/^\s*```/.test(line)) {
    state.quote = state.quote === "```" ? null : "```";
    return [{ kind: "comment", text: line }];
  }
  if (state.quote === "```") {
    return [{ kind: "string", text: line }];
  }
  if (/^#{1,6}\s/.test(line)) {
    return [{ kind: "keyword", text: line }];
  }
  if (/^\s*>/.test(line)) {
    return [{ kind: "comment", text: line }];
  }

  const tokens: HighlightToken[] = [];
  const re = /(`[^`]+`)|(\[[^\]]+\]\([^)]+\))|(\b\d+(?:\.\d+)?\b)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(line)) !== null) {
    if (match.index > last) pushToken(tokens, "plain", line.slice(last, match.index));
    if (match[1]) pushToken(tokens, "string", match[1]);
    else if (match[2]) pushToken(tokens, "keyword", match[2]);
    else if (match[3]) pushToken(tokens, "number", match[3]);
    last = re.lastIndex;
  }
  if (last < line.length) pushToken(tokens, "plain", line.slice(last));
  return tokens;
}

const MAX_HIGHLIGHT_LINES = 6000;

export function highlightLines(lines: string[], language: string): HighlightToken[][] {
  const family = resolveFamily(language);
  if (family === "plain" || lines.length > MAX_HIGHLIGHT_LINES) {
    return lines.map((text) => [{ kind: "plain", text }]);
  }

  const state: ParserState = { blockComment: false, quote: null };
  return lines.map((line) => {
    switch (family) {
      case "js":
        return tokenizeJsLine(line, state);
      case "json":
        return tokenizeJsonLine(line);
      case "py":
        return tokenizePythonLine(line, state);
      case "sh":
        return tokenizeShellLine(line);
      case "md":
        return tokenizeMarkdownLine(line, state);
    }
  });
}
