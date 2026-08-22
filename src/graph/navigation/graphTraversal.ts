import type { DirectedEdge, TraversalDirection } from './types';

/**
 * Pure directed-graph algorithms: neighbors, depth-bounded BFS, shortest
 * path, and (weakly) connected components. No React, no `vscode`, no
 * knowledge of DependencyNode/GraphNodeData — see types.ts for why.
 */

function buildAdjacency(
  edges: readonly DirectedEdge[],
  direction: TraversalDirection,
): Map<string, Set<string>> {
  const adjacency = new Map<string, Set<string>>();
  const link = (from: string, to: string): void => {
    let set = adjacency.get(from);
    if (!set) {
      set = new Set();
      adjacency.set(from, set);
    }
    set.add(to);
  };
  for (const edge of edges) {
    if (direction === 'outgoing' || direction === 'both') {
      link(edge.source, edge.target);
    }
    if (direction === 'incoming' || direction === 'both') {
      link(edge.target, edge.source);
    }
  }
  return adjacency;
}

/** Direct (1-hop) predecessors of `nodeId` — files that import it. */
export function getIncomingNeighbors(nodeId: string, edges: readonly DirectedEdge[]): Set<string> {
  const result = new Set<string>();
  for (const edge of edges) {
    if (edge.target === nodeId) {
      result.add(edge.source);
    }
  }
  return result;
}

/** Direct (1-hop) successors of `nodeId` — files it imports. */
export function getOutgoingNeighbors(nodeId: string, edges: readonly DirectedEdge[]): Set<string> {
  const result = new Set<string>();
  for (const edge of edges) {
    if (edge.source === nodeId) {
      result.add(edge.target);
    }
  }
  return result;
}

/**
 * BFS from `nodeId`, following edges in `direction`, up to `maxDepth`
 * hops (pass `Infinity` for unlimited — see graphFocus.ts). Returns every
 * reached node id mapped to its shortest distance from `nodeId` (0 for
 * `nodeId` itself), which the caller can use both as a membership test
 * (`depths.has(id)`) and for depth-based styling.
 */
export function traverseByDepth(
  nodeId: string,
  edges: readonly DirectedEdge[],
  direction: TraversalDirection,
  maxDepth: number,
): Map<string, number> {
  const adjacency = buildAdjacency(edges, direction);
  const depths = new Map<string, number>([[nodeId, 0]]);
  let frontier = [nodeId];

  for (let depth = 1; depth <= maxDepth && frontier.length > 0; depth++) {
    const next: string[] = [];
    for (const current of frontier) {
      for (const neighbor of adjacency.get(current) ?? []) {
        if (!depths.has(neighbor)) {
          depths.set(neighbor, depth);
          next.push(neighbor);
        }
      }
    }
    frontier = next;
  }

  return depths;
}

/**
 * Unweighted directed shortest path from `from` to `to` via BFS — the
 * standard approach for "a" shortest path (not necessarily the only one)
 * in an unweighted graph, and safe on cyclic graphs since BFS's visited
 * set never revisits a node. Returns the path as an ordered list of node
 * ids (inclusive of both ends), or undefined if no directed path exists.
 * Deliberately does not enumerate every path — that's exponential in the
 * worst case and not what "find path" needs.
 */
export function findShortestPath(
  from: string,
  to: string,
  edges: readonly DirectedEdge[],
): string[] | undefined {
  if (from === to) {
    return [from];
  }

  const adjacency = buildAdjacency(edges, 'outgoing');
  const visited = new Set<string>([from]);
  const parent = new Map<string, string>();
  const queue = [from];

  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const neighbor of adjacency.get(current) ?? []) {
      if (visited.has(neighbor)) {
        continue;
      }
      visited.add(neighbor);
      parent.set(neighbor, current);
      if (neighbor === to) {
        const path = [to];
        let step = to;
        while (step !== from) {
          step = parent.get(step)!;
          path.push(step);
        }
        return path.reverse();
      }
      queue.push(neighbor);
    }
  }

  return undefined;
}

/**
 * Weakly-connected components: groups of nodes reachable from one another
 * when edge *direction* is ignored. Matches the task's own framing of
 * "independent subsystems" (auth vs. analytics vs. payments) — two files
 * belong together whether A imports B or B imports A; only the *absence*
 * of any path either way puts them in different groups. Isolated nodes
 * (no edges at all) each form their own singleton component.
 */
export function findConnectedComponents(
  nodeIds: readonly string[],
  edges: readonly DirectedEdge[],
): string[][] {
  const adjacency = buildAdjacency(edges, 'both');
  const visited = new Set<string>();
  const components: string[][] = [];

  for (const start of nodeIds) {
    if (visited.has(start)) {
      continue;
    }
    const component: string[] = [];
    const queue = [start];
    visited.add(start);
    while (queue.length > 0) {
      const current = queue.shift()!;
      component.push(current);
      for (const neighbor of adjacency.get(current) ?? []) {
        if (!visited.has(neighbor)) {
          visited.add(neighbor);
          queue.push(neighbor);
        }
      }
    }
    components.push(component);
  }

  return components;
}

/** The specific component containing `nodeId` — a thin convenience over
 * findConnectedComponents for "isolate just this neighborhood." Returns a
 * singleton set if `nodeId` has no edges, or an empty set if `nodeId`
 * isn't in `nodeIds` at all. */
export function getConnectedComponent(
  nodeId: string,
  nodeIds: readonly string[],
  edges: readonly DirectedEdge[],
): Set<string> {
  if (!nodeIds.includes(nodeId)) {
    return new Set();
  }
  for (const component of findConnectedComponents(nodeIds, edges)) {
    if (component.includes(nodeId)) {
      return new Set(component);
    }
  }
  return new Set([nodeId]);
}
