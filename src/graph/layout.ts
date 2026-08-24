import { stratify, tree } from 'd3-hierarchy';
import type { GraphData, GraphNodeData, LayoutResult, NodePosition } from './types';

/**
 * Automatic top-down tree layout, built on d3-hierarchy's `tree()` — a
 * mature, lightweight (no DOM/rendering dependency) layout algorithm
 * purpose-built for exactly this shape of data: a rooted tree, not a
 * general DAG. Kept as its own module (per the task) so the algorithm can
 * be swapped or upgraded later without touching treeToGraph.ts or any
 * rendering code.
 *
 * This is specifically the *tree* layout — for the dependency graph, which
 * is a general directed graph that may contain cycles, see
 * dependencyLayout.ts instead. `NodePosition`/`LayoutResult` are shared
 * between both (see types.ts) so the two stay interchangeable from a
 * rendering caller's point of view.
 */

export type LayoutOptions = {
  /** Assumed rendered node width, used to size horizontal sibling spacing. */
  nodeWidth?: number;
  /** Assumed rendered node height, used to size vertical level spacing. */
  nodeHeight?: number;
  /** Extra horizontal gap between adjacent sibling nodes. */
  siblingSpacing?: number;
  /** Extra vertical gap between depth levels. */
  levelSpacing?: number;
  /** Horizontal gap between independent workspace-root trees. */
  rootSpacing?: number;
};

const DEFAULTS: Required<LayoutOptions> = {
  nodeWidth: 180,
  nodeHeight: 56,
  siblingSpacing: 32,
  levelSpacing: 80,
  rootSpacing: 96,
};

/** Sentinel key for the synthetic "no parent" bucket in the parent→children
 * index below. Never collides with a real node id, which are always
 * `${rootId}:${relativePath}` (see WorkspaceScanner). */
const TOP_LEVEL = Symbol('top-level');

/**
 * Computes a position for every node in `graph`, laying out each
 * workspace-root tree independently (d3's `tree()` layout assumes a single
 * root) and placing the resulting subtrees side by side.
 *
 * Deterministic: the same GraphData and options always produce the same
 * positions, since it depends only on tree structure and sibling order —
 * no randomness, no timing, no external state.
 */
export function computeTreeLayout(graph: GraphData, options: LayoutOptions = {}): LayoutResult {
  const opts = { ...DEFAULTS, ...options };
  const dx = opts.nodeWidth + opts.siblingSpacing;
  const dy = opts.nodeHeight + opts.levelSpacing;

  const positions = new Map<string, NodePosition>();
  if (graph.nodes.length === 0) {
    return positions;
  }

  const childrenByParent = new Map<string | typeof TOP_LEVEL, GraphNodeData[]>();
  for (const node of graph.nodes) {
    const key = node.parentId ?? TOP_LEVEL;
    const siblings = childrenByParent.get(key);
    if (siblings) {
      siblings.push(node);
    } else {
      childrenByParent.set(key, [node]);
    }
  }

  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const roots = childrenByParent.get(TOP_LEVEL) ?? [];

  const treeLayout = tree<GraphNodeData>().nodeSize([dx, dy]);
  let cursorX = 0;

  for (const root of roots) {
    const subtreeNodes = collectSubtree(root.id, childrenByParent, byId);

    const hierarchyRoot = stratify<GraphNodeData>()
      .id((d) => d.id)
      .parentId((d) => d.parentId)(subtreeNodes);

    const laidOut = treeLayout(hierarchyRoot);
    const descendants = laidOut.descendants();

    let minX = Infinity;
    let maxX = -Infinity;
    for (const point of descendants) {
      minX = Math.min(minX, point.x);
      maxX = Math.max(maxX, point.x);
    }

    const offsetX = cursorX - minX;
    for (const point of descendants) {
      positions.set(point.data.id, { x: point.x + offsetX, y: point.y });
    }

    cursorX += maxX - minX + dx + opts.rootSpacing;
  }

  return positions;
}

function collectSubtree(
  rootId: string,
  childrenByParent: ReadonlyMap<string | typeof TOP_LEVEL, GraphNodeData[]>,
  byId: ReadonlyMap<string, GraphNodeData>,
): GraphNodeData[] {
  const result: GraphNodeData[] = [byId.get(rootId)!];
  const queue = [rootId];
  let head = 0;
  while (head < queue.length) {
    const currentId = queue[head++];
    for (const child of childrenByParent.get(currentId) ?? []) {
      result.push(child);
      queue.push(child.id);
    }
  }
  return result;
}
