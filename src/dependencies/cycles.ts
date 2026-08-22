import type { DependencyEdge, DependencyNode } from './types';

/**
 * Finds circular dependency clusters via Tarjan's strongly-connected-
 * components algorithm — O(V+E), and the standard approach for "does this
 * directed graph have cycles, and which nodes are in them" without
 * enumerating every individual simple cycle (which is exponential in the
 * worst case for a dense graph). Each SCC of size > 1, plus any single
 * node with a direct self-import, is reported as one cycle.
 *
 * Extracted from DependencyAnalyzer.ts (Part 5) into its own module in
 * Part 6 so IncrementalAnalyzer can recompute cycle information after an
 * incremental update using the exact same algorithm, without duplicating
 * it — cycle detection itself is cheap enough (no I/O) that recomputing it
 * from scratch on every update is simpler and still fast; only parsing and
 * resolution need to stay incremental.
 *
 * Recursive (one stack frame per node in a DFS branch) — fine for
 * realistic projects, but a pathological, very deep linear import chain
 * could exhaust the call stack. Documented as a known limitation rather
 * than solved here; an iterative rewrite is the fix if it's ever hit.
 */
export function findCycles(
  nodes: readonly DependencyNode[],
  edges: readonly DependencyEdge[],
): string[][] {
  const adjacency = new Map<string, string[]>();
  for (const node of nodes) {
    adjacency.set(node.id, []);
  }
  for (const edge of edges) {
    adjacency.get(edge.source)?.push(edge.target);
  }

  let counter = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const cycles: string[][] = [];

  const strongConnect = (v: string): void => {
    indices.set(v, counter);
    lowlink.set(v, counter);
    counter++;
    stack.push(v);
    onStack.add(v);

    for (const w of adjacency.get(v) ?? []) {
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v)!, indices.get(w)!));
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const component: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        component.push(w);
      } while (w !== v);

      const isSelfLoop =
        component.length === 1 && (adjacency.get(component[0]) ?? []).includes(component[0]);
      if (component.length > 1 || isSelfLoop) {
        cycles.push(component.reverse());
      }
    }
  };

  for (const node of nodes) {
    if (!indices.has(node.id)) {
      strongConnect(node.id);
    }
  }

  return cycles;
}
