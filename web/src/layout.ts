export type PaneKind = "thread" | "diff" | "files" | "prs" | "terminal";

export interface PaneConfig {
  kind: PaneKind;
  threadId?: string | null;
  cwd?: string;
  /** Files pane: a file to open when the pane appears. */
  focusPath?: string;
}

export interface LeafNode {
  type: "leaf";
  id: string;
  pane: PaneConfig;
}

export interface SplitNode {
  type: "split";
  id: string;
  direction: "horizontal" | "vertical";
  ratio: number;
  a: LayoutNode;
  b: LayoutNode;
}

export type LayoutNode = LeafNode | SplitNode;

export interface SavedLayoutPreset {
  id: string;
  name: string;
  root: LayoutNode;
}

let seq = 0;
export function nextNodeId(prefix = "pane"): string {
  seq += 1;
  return `${prefix}-${Date.now().toString(36)}-${seq.toString(36)}`;
}

export function makeLeaf(pane: PaneConfig, id = nextNodeId("pane")): LeafNode {
  return { type: "leaf", id, pane };
}

export function listLeaves(node: LayoutNode): LeafNode[] {
  if (node.type === "leaf") return [node];
  return [...listLeaves(node.a), ...listLeaves(node.b)];
}

export function findLeaf(node: LayoutNode, id: string): LeafNode | null {
  if (node.type === "leaf") return node.id === id ? node : null;
  return findLeaf(node.a, id) ?? findLeaf(node.b, id);
}

export function updatePane(
  node: LayoutNode,
  targetId: string,
  patch: Partial<PaneConfig>,
): LayoutNode {
  if (node.type === "leaf") {
    if (node.id !== targetId) return node;
    return { ...node, pane: { ...node.pane, ...patch } };
  }
  const a = updatePane(node.a, targetId, patch);
  const b = updatePane(node.b, targetId, patch);
  if (a === node.a && b === node.b) return node;
  return { ...node, a, b };
}

export function splitPane(
  node: LayoutNode,
  targetId: string,
  direction: "horizontal" | "vertical",
  newPane: PaneConfig,
): { root: LayoutNode; newPaneId: string } {
  const newPaneId = nextNodeId("pane");
  const split = (cur: LayoutNode): LayoutNode => {
    if (cur.type === "leaf") {
      if (cur.id !== targetId) return cur;
      return {
        type: "split",
        id: nextNodeId("split"),
        direction,
        ratio: 0.5,
        a: cur,
        b: makeLeaf(newPane, newPaneId),
      };
    }
    const a = split(cur.a);
    const b = split(cur.b);
    if (a === cur.a && b === cur.b) return cur;
    return { ...cur, a, b };
  };
  return { root: split(node), newPaneId };
}

export function closePane(node: LayoutNode, targetId: string): LayoutNode {
  if (node.type === "leaf") return node;
  if (node.a.type === "leaf" && node.a.id === targetId) return node.b;
  if (node.b.type === "leaf" && node.b.id === targetId) return node.a;
  const a = closePane(node.a, targetId);
  const b = closePane(node.b, targetId);
  if (a === node.a && b === node.b) return node;
  return { ...node, a, b };
}

export function setSplitRatio(node: LayoutNode, splitId: string, ratio: number): LayoutNode {
  const clamped = Math.max(0.16, Math.min(0.84, ratio));
  if (node.type === "leaf") return node;
  if (node.id === splitId) {
    return { ...node, ratio: clamped };
  }
  const a = setSplitRatio(node.a, splitId, clamped);
  const b = setSplitRatio(node.b, splitId, clamped);
  if (a === node.a && b === node.b) return node;
  return { ...node, a, b };
}

export type BuiltinPresetId = "single" | "dual" | "workbench" | "review" | "quad";

export function buildPresetLayout(
  preset: BuiltinPresetId,
  opts: { primaryThreadId: string | null; secondaryThreadId: string | null; cwd?: string },
): { root: LayoutNode; activePaneId: string } {
  const { primaryThreadId, secondaryThreadId, cwd } = opts;
  const p1 = makeLeaf({ kind: "thread", threadId: primaryThreadId, cwd });

  if (preset === "single") {
    return { root: p1, activePaneId: p1.id };
  }

  if (preset === "dual") {
    const p2 = makeLeaf({ kind: "thread", threadId: secondaryThreadId ?? primaryThreadId, cwd });
    return {
      root: { type: "split", id: nextNodeId("split"), direction: "horizontal", ratio: 0.5, a: p1, b: p2 },
      activePaneId: p1.id,
    };
  }

  if (preset === "workbench") {
    const diffPane = makeLeaf({ kind: "diff", cwd });
    const termPane = makeLeaf({ kind: "terminal", cwd });
    const rightCol: SplitNode = {
      type: "split",
      id: nextNodeId("split"),
      direction: "vertical",
      ratio: 0.62,
      a: diffPane,
      b: termPane,
    };
    return {
      root: { type: "split", id: nextNodeId("split"), direction: "horizontal", ratio: 0.52, a: p1, b: rightCol },
      activePaneId: p1.id,
    };
  }

  if (preset === "review") {
    const prPane = makeLeaf({ kind: "prs", cwd });
    const diffPane = makeLeaf({ kind: "diff", cwd });
    const right: SplitNode = {
      type: "split",
      id: nextNodeId("split"),
      direction: "horizontal",
      ratio: 0.54,
      a: diffPane,
      b: p1,
    };
    return {
      root: { type: "split", id: nextNodeId("split"), direction: "horizontal", ratio: 0.3, a: prPane, b: right },
      activePaneId: prPane.id,
    };
  }

  // quad (Herdr-style 2x2)
  const p2 = makeLeaf({ kind: "thread", threadId: secondaryThreadId ?? primaryThreadId, cwd });
  const filesPane = makeLeaf({ kind: "files", cwd });
  const termPane = makeLeaf({ kind: "terminal", cwd });
  const top: SplitNode = {
    type: "split",
    id: nextNodeId("split"),
    direction: "horizontal",
    ratio: 0.5,
    a: p1,
    b: p2,
  };
  const bottom: SplitNode = {
    type: "split",
    id: nextNodeId("split"),
    direction: "horizontal",
    ratio: 0.5,
    a: filesPane,
    b: termPane,
  };
  return {
    root: { type: "split", id: nextNodeId("split"), direction: "vertical", ratio: 0.56, a: top, b: bottom },
    activePaneId: p1.id,
  };
}

const LAYOUT_KEY = "crewbase.workspace.layout.v1";
const PRESETS_KEY = "crewbase.workspace.presets.v1";

export function loadSavedLayout(): LayoutNode | null {
  try {
    const raw = window.localStorage.getItem(LAYOUT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LayoutNode;
    if (parsed && (parsed.type === "leaf" || parsed.type === "split")) return parsed;
    return null;
  } catch {
    return null;
  }
}

export function saveLayout(root: LayoutNode): void {
  try {
    window.localStorage.setItem(LAYOUT_KEY, JSON.stringify(root));
  } catch {
    // ignore
  }
}

export function loadCustomPresets(): SavedLayoutPreset[] {
  try {
    const raw = window.localStorage.getItem(PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomPresets(presets: SavedLayoutPreset[]): void {
  try {
    window.localStorage.setItem(PRESETS_KEY, JSON.stringify(presets));
  } catch {
    // ignore
  }
}
