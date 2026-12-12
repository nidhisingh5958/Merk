import { stratify, tree, type HierarchyNode } from 'd3-hierarchy';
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
  const forest = groupIntoForest(graph);
  if (!forest) {
    return positions;
  }

  const treeLayout = tree<GraphNodeData>().nodeSize([dx, dy]);
  let cursorX = 0;

  for (const hierarchyRoot of forest) {
    const descendants = treeLayout(hierarchyRoot).descendants();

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

export type RadialLayoutOptions = {
  /** Assumed rendered node width, used to size each ring's circumference
   * so real (non-point-sized) node cards sharing a ring don't overlap. */
  nodeWidth?: number;
  /** Extra gap between adjacent siblings' cards on the same ring. */
  siblingSpacing?: number;
  /** Minimum radial distance between one ring and the next, regardless of
   * how few nodes either ring holds. */
  minLevelSpacing?: number;
  /** Horizontal gap between independent workspace-root circles. */
  rootSpacing?: number;
};

const RADIAL_DEFAULTS: Required<RadialLayoutOptions> = {
  nodeWidth: 180,
  siblingSpacing: 32,
  minLevelSpacing: 140,
  rootSpacing: 160,
};

/**
 * The same tree structure as computeTreeLayout, laid out radially instead
 * of top-down: the root at the center, each depth level on its own ring,
 * siblings spread around the full circle.
 *
 * d3-hierarchy's textbook radial-tree recipe (`tree().size([2*Math.PI,
 * radius])`, then polar-to-Cartesian) is deliberately *not* used verbatim
 * here: that recipe only manages *angular* spacing between zero-size
 * points — it has no notion of how wide a real rendered node card is, so
 * a ring with many siblings and a ring with one sibling get the *same*
 * radius (purely `depth * levelSpacing`), and real ~180px-wide cards on a
 * crowded ring overlap catastrophically (confirmed visually: 18 siblings
 * on one small-radius ring rendered as an unreadable stack).
 *
 * Instead, d3's `tree()` is used only for its angle assignment (`point.x`
 * — still the right tool for "spread N siblings evenly, clustered by
 * parent"); the radius for each depth is computed separately, sized to
 * the *circumference* actually needed to fit that depth's node count
 * without overlap, and clamped to be monotonically non-decreasing with
 * depth so rings never cross.
 */
export function computeRadialTreeLayout(
  graph: GraphData,
  options: RadialLayoutOptions = {},
): LayoutResult {
  const opts = { ...RADIAL_DEFAULTS, ...options };

  const positions = new Map<string, NodePosition>();
  const forest = groupIntoForest(graph);
  if (!forest) {
    return positions;
  }

  let cursorX = 0;

  for (const hierarchyRoot of forest) {
    const maxDepth = hierarchyRoot.height;
    const allDescendants = hierarchyRoot.descendants();

    const countByDepth = new Map<number, number>();
    for (const node of allDescendants) {
      countByDepth.set(node.depth, (countByDepth.get(node.depth) ?? 0) + 1);
    }

    const cardSpan = opts.nodeWidth + opts.siblingSpacing;
    const radiusByDepth = new Map<number, number>([[0, 0]]);
    let previousRadius = 0;
    for (let depth = 1; depth <= maxDepth; depth++) {
      const siblingCount = countByDepth.get(depth) ?? 1;
      const requiredCircumference = siblingCount * cardSpan;
      const requiredRadius = requiredCircumference / (2 * Math.PI);
      const radius = Math.max(previousRadius + opts.minLevelSpacing, requiredRadius);
      radiusByDepth.set(depth, radius);
      previousRadius = radius;
    }

    // Only `point.x` (the angle) is used from d3's own layout — the second
    // `size` dimension is irrelevant since the radius is substituted below.
    const treeLayout = tree<GraphNodeData>().size([2 * Math.PI, 1]);
    const descendants = treeLayout(hierarchyRoot).descendants();

    let minX = Infinity;
    let maxX = -Infinity;
    for (const point of descendants) {
      const angle = point.x - Math.PI / 2;
      const radius = radiusByDepth.get(point.depth) ?? 0;
      const cartesianX = radius * Math.cos(angle);
      const cartesianY = radius * Math.sin(angle);
      positions.set(point.data.id, { x: cartesianX, y: cartesianY });
      minX = Math.min(minX, cartesianX);
      maxX = Math.max(maxX, cartesianX);
    }

    // Unlike computeTreeLayout's left-aligned bounding box, a radial
    // layout's natural anchor is the root itself, whose pre-shift position
    // is always exactly (0, 0) (radius 0 at any angle) — so each circle is
    // centered at `cursorX`, not left-aligned there. minX/maxX are only
    // needed to size the gap before the *next* circle.
    if (cursorX !== 0) {
      for (const point of descendants) {
        const current = positions.get(point.data.id)!;
        positions.set(point.data.id, { x: current.x + cursorX, y: current.y });
      }
    }

    cursorX += maxX - minX + opts.rootSpacing;
  }

  return positions;
}

/** Groups `graph.nodes` by parentId and stratifies each workspace-root's
 * subtree into a d3 hierarchy — the structural step both layouts share;
 * only what each does with the resulting (x, y) differs. Returns null for
 * an empty graph, the shared "nothing to lay out" case. */
function groupIntoForest(graph: GraphData): HierarchyNode<GraphNodeData>[] | null {
  if (graph.nodes.length === 0) {
    return null;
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

  return roots.map((root) => {
    const subtreeNodes = collectSubtree(root.id, childrenByParent, byId);
    return stratify<GraphNodeData>()
      .id((d) => d.id)
      .parentId((d) => d.parentId)(subtreeNodes);
  });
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
