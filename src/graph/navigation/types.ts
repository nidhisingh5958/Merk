/**
 * Types for the graph navigation layer: traversal, filtering, focus,
 * search, and history over an already-built graph (structure or
 * dependency). Deliberately generic over a minimal `{source, target}`
 * edge shape rather than importing DependencyEdge/GraphEdgeData — the
 * algorithms in this folder don't care which graph they're walking, only
 * that it's a set of directed edges between string ids. That's what makes
 * them reusable for both modes and independently testable with tiny
 * synthetic graphs instead of a real DependencyGraph or ProjectNode tree.
 */

export interface DirectedEdge {
  source: string;
  target: string;
}

export type TraversalDirection = 'incoming' | 'outgoing' | 'both';

/** The discrete depth choices the UI offers — 4 is labeled "4+" but is a
 * plain depth bound like the others; "all" means unlimited. See
 * graphFocus.ts's depthLimitToMaxDepth for the numeric conversion. */
export type DepthLimit = 'all' | 1 | 2 | 3 | 4;
