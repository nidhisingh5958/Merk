/**
 * Pure, generic filtering primitives shared by every filter kind the task
 * asks for (structure node-type, dependency language, extension, and the
 * cycle/connected-component views) — one small set of building blocks
 * instead of near-duplicate filter functions per criterion.
 */

/**
 * Keeps items whose `keyOf(item)` is in `allowed`. `allowed === null`
 * means "no filter active" (keep everything) — the natural default state
 * for every checkbox-style filter in this task (all languages checked,
 * all node types checked, etc.), so callers don't need a separate
 * "isFilterActive" flag alongside the allowed-set itself.
 */
export function filterByKey<T, K extends string>(
  items: readonly T[],
  keyOf: (item: T) => K | undefined,
  allowed: ReadonlySet<K> | null,
): T[] {
  if (allowed === null) {
    return [...items];
  }
  return items.filter((item) => {
    const key = keyOf(item);
    return key !== undefined && allowed.has(key);
  });
}

/**
 * Tallies items by `keyOf(item)`, skipping items where it's undefined —
 * the "extension filter should be generated from the actual project...
 * show counts" requirement, generic enough to also drive a language-count
 * or node-type-count breakdown with the same function.
 */
export function countByKey<T, K extends string>(
  items: readonly T[],
  keyOf: (item: T) => K | undefined,
): Map<K, number> {
  const counts = new Map<K, number>();
  for (const item of items) {
    const key = keyOf(item);
    if (key === undefined) {
      continue;
    }
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/** Keeps only items whose id is in `allowedIds` — the shared shape behind
 * "connected component only" and "focused neighborhood only" filtering,
 * wherever the caller already has the id set (from getConnectedComponent
 * or traverseByDepth) and just needs to apply it. */
export function filterToIds<T extends { id: string }>(
  items: readonly T[],
  allowedIds: ReadonlySet<string>,
): T[] {
  return items.filter((item) => allowedIds.has(item.id));
}

/** Every node id that appears in at least one cycle group. */
export function getCyclicNodeIds(cycles: readonly (readonly string[])[]): Set<string> {
  const ids = new Set<string>();
  for (const cycle of cycles) {
    for (const id of cycle) {
      ids.add(id);
    }
  }
  return ids;
}

/**
 * Every edge id whose endpoints belong to the *same* cycle group. Being
 * cyclic somewhere in the graph isn't enough for an edge to count here —
 * two nodes can each be part of an unrelated cycle without the edge
 * between them being part of either.
 */
export function getCyclicEdgeIds<E extends { id: string; source: string; target: string }>(
  cycles: readonly (readonly string[])[],
  edges: readonly E[],
): Set<string> {
  const edgeIds = new Set<string>();
  for (const cycle of cycles) {
    const group = new Set(cycle);
    for (const edge of edges) {
      if (group.has(edge.source) && group.has(edge.target)) {
        edgeIds.add(edge.id);
      }
    }
  }
  return edgeIds;
}
