import type { DependencyEdge, DependencyNode } from '../dependencies/types';
import type { CouplingInfo, CouplingLevel } from './types';

/**
 * Per-file coupling (task section 3). A single pass over `edges` tallying
 * in/out counts per node id — O(V+E) — rather than calling
 * graph/navigation's getIncomingNeighbors/getOutgoingNeighbors once per
 * node (each of which rebuilds an adjacency map from scratch, making a
 * per-node loop O(V*E)). Those helpers are the right tool for "give me
 * one node's neighbors"; this is a different job — every node's degree,
 * all at once — so a dedicated single pass is both simpler and the
 * O(V+E) the task explicitly asks for (section 18).
 */
export function computeCoupling(
  nodes: readonly DependencyNode[],
  edges: readonly DependencyEdge[],
): CouplingInfo[] {
  const incoming = new Map<string, number>();
  const outgoing = new Map<string, number>();
  for (const node of nodes) {
    incoming.set(node.id, 0);
    outgoing.set(node.id, 0);
  }
  for (const edge of edges) {
    if (outgoing.has(edge.source)) {
      outgoing.set(edge.source, (outgoing.get(edge.source) ?? 0) + 1);
    }
    if (incoming.has(edge.target)) {
      incoming.set(edge.target, (incoming.get(edge.target) ?? 0) + 1);
    }
  }

  const degrees = nodes.map((node) => (incoming.get(node.id) ?? 0) + (outgoing.get(node.id) ?? 0));
  const { mean, stdDev } = meanAndStdDev(degrees);

  return nodes.map((node) => {
    const incomingDegree = incoming.get(node.id) ?? 0;
    const outgoingDegree = outgoing.get(node.id) ?? 0;
    const totalDegree = incomingDegree + outgoingDegree;
    return {
      nodeId: node.id,
      path: node.path,
      incomingDegree,
      outgoingDegree,
      totalDegree,
      level: classifyCouplingLevel(totalDegree, mean, stdDev),
    };
  });
}

/**
 * A file's coupling "level" relative to *this project's own* distribution
 * of degrees — never an absolute cross-project threshold, since what
 * counts as "highly connected" varies enormously by project size (task
 * section 3). High = more than one standard deviation above the mean;
 * medium = above the mean but within one standard deviation; low =
 * at-or-below the mean. When every file has the same degree (stdDev = 0),
 * nothing is statistically an outlier, so everything is 'low'.
 */
export function classifyCouplingLevel(
  totalDegree: number,
  mean: number,
  stdDev: number,
): CouplingLevel {
  if (stdDev <= 0) {
    return 'low';
  }
  if (totalDegree > mean + stdDev) {
    return 'high';
  }
  if (totalDegree > mean) {
    return 'medium';
  }
  return 'low';
}

export function meanAndStdDev(values: readonly number[]): { mean: number; stdDev: number } {
  if (values.length === 0) {
    return { mean: 0, stdDev: 0 };
  }
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
  return { mean, stdDev: Math.sqrt(variance) };
}
