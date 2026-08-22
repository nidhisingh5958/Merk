import dagre from '@dagrejs/dagre';
import type { DependencyGraph } from '../dependencies/types';
import type { LayoutResult } from './types';

/**
 * Layout for the dependency graph — a general directed graph that may
 * contain multiple parents, cycles, shared dependencies, and disconnected
 * components, so it is deliberately *not* run through the tree layout in
 * layout.ts (which assumes a single parent per node and would silently
 * misrepresent or drop extra edges).
 *
 * Uses dagre (`@dagrejs/dagre`, the actively maintained fork of the
 * original `dagre` — which has been unmaintained since ~2020) for a
 * layered/hierarchical directed-graph layout: it's mature, was already the
 * layout React Flow's own examples point to for exactly this use case, and
 * — importantly for this task's "cycles are expected, don't crash" case —
 * has well-established, well-tested handling for cyclic graphs: it breaks
 * cycles internally to compute layer ranks (a standard greedy
 * feedback-arc-set pass), then lays out every original edge, including
 * "back edges" that visually run against the main flow direction. That's
 * the expected way to *see* a cycle in a layered diagram, not a bug to
 * work around.
 *
 * Kept as its own module/function specifically so it can be swapped for a
 * different directed-graph layout later without touching
 * dependencyGraphTransform or any rendering code — same seam as
 * layout.ts/treeToGraph.ts in Part 4.
 */

export type DependencyLayoutOptions = {
  nodeWidth?: number;
  nodeHeight?: number;
  /** Horizontal gap between nodes in the same layer. */
  nodeSpacing?: number;
  /** Vertical gap between layers. */
  rankSpacing?: number;
};

const DEFAULTS: Required<DependencyLayoutOptions> = {
  nodeWidth: 200,
  nodeHeight: 56,
  nodeSpacing: 40,
  rankSpacing: 90,
};

/**
 * Computes a position for every node in `graph`. Deterministic for a given
 * graph and options — dagre's layered layout depends only on graph
 * structure and insertion order, not on randomness or timing.
 */
export function computeDependencyGraphLayout(
  graph: DependencyGraph,
  options: DependencyLayoutOptions = {},
): LayoutResult {
  const opts = { ...DEFAULTS, ...options };
  const positions = new Map<string, { x: number; y: number }>();

  if (graph.nodes.length === 0) {
    return positions;
  }

  const g = new dagre.graphlib.Graph();
  g.setGraph({
    rankdir: 'TB',
    nodesep: opts.nodeSpacing,
    ranksep: opts.rankSpacing,
  });
  g.setDefaultEdgeLabel(() => ({}));

  for (const node of graph.nodes) {
    g.setNode(node.id, { width: opts.nodeWidth, height: opts.nodeHeight });
  }
  for (const edge of graph.edges) {
    // A direct self-import (A imports A) has source === target, which
    // dagre's layered layout can't meaningfully place as a rank edge —
    // skip it here; it's still surfaced to the user via
    // DependencyGraph.cycles and the node's own "part of a cycle" state.
    if (edge.source !== edge.target) {
      g.setEdge(edge.source, edge.target);
    }
  }

  dagre.layout(g);

  for (const node of graph.nodes) {
    const positioned = g.node(node.id);
    // dagre's x/y are each node's *center*, same as d3-hierarchy's tree()
    // output in layout.ts. Used directly as a React Flow node's top-left
    // position, this shifts everything by a constant half-node offset —
    // harmless, since it's uniform across every node and fitView frames
    // the result regardless (same tradeoff layout.ts already makes).
    positions.set(node.id, { x: positioned?.x ?? 0, y: positioned?.y ?? 0 });
  }

  return positions;
}
