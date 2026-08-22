import { traverseByDepth } from './graphTraversal';
import type { DepthLimit, DirectedEdge, TraversalDirection } from './types';

/** Numeric depth bound for traverseByDepth — `DepthLimit` is the UI-facing
 * discrete choice ('all' | 1 | 2 | 3 | 4, where 4 is displayed as "4+"),
 * this is what the traversal algorithm actually wants. */
export function depthLimitToMaxDepth(depth: DepthLimit): number {
  return depth === 'all' ? Infinity : depth;
}

export interface FocusOptions {
  direction: TraversalDirection;
  depth: DepthLimit;
}

export interface FocusResult {
  /** `nodeId` plus everything reachable within `options`. */
  nodeIds: ReadonlySet<string>;
  /** Distance from `nodeId`, for depth-based styling (0 = the focused node itself). */
  depths: ReadonlyMap<string, number>;
}

/**
 * The "Focus" feature (task section 3): isolate a node's dependency
 * neighborhood by direction and depth. A thin, semantically-named
 * wrapper over traverseByDepth — kept as its own module (per the
 * suggested structure) so the *feature* ("what does Focus mean") stays
 * separate from the *algorithm* it's built on, which graphFilters.ts and
 * other future features can also reuse independently.
 */
export function computeFocus(
  nodeId: string,
  edges: readonly DirectedEdge[],
  options: FocusOptions,
): FocusResult {
  const depths = traverseByDepth(
    nodeId,
    edges,
    options.direction,
    depthLimitToMaxDepth(options.depth),
  );
  return { nodeIds: new Set(depths.keys()), depths };
}
