import type { DependencyEdge, DependencyNode } from '../dependencies/types';
import { findConnectedComponents, traverseByDepth } from '../graph/navigation/graphTraversal';
import type { ProjectNode, ProjectRoot } from '../scanner/types';
import type { CouplingInfo, HealthMetrics } from './types';

/** Flattens a ProjectNode tree — a small local helper rather than reusing
 * architecture/layerRoles.ts's flattenNodes, since importing across
 * subsystems for a five-line tree walk would be a heavier coupling than
 * the duplication is worth (same tradeoff GraphView.tsx already makes
 * with its own local collectDirectoryIds). */
function flattenTree(node: ProjectNode): ProjectNode[] {
  const out: ProjectNode[] = [node];
  for (const child of node.children ?? []) {
    out.push(...flattenTree(child));
  }
  return out;
}

export interface ScopedDependencyData {
  nodes: readonly DependencyNode[];
  edges: readonly DependencyEdge[];
  unresolvedCount: number;
}

/**
 * Core counts (task section 2) — every one drawn from data Merk already
 * computed (the scanned tree, the already-filtered-to-this-root
 * dependency subset — see HealthAnalyzer.ts's scopeToRoot) or a single
 * O(V+E) traversal reused from graph/navigation. Never rescans the
 * filesystem or reparses a file.
 */
export function computeMetrics(
  root: ProjectRoot,
  scoped: ScopedDependencyData | undefined,
  cycles: readonly (readonly string[])[],
  coupling: readonly CouplingInfo[],
  orphanFileCount: number,
): HealthMetrics {
  const flat = flattenTree(root);
  const totalFiles = flat.filter((n) => n.type === 'file').length;
  const totalDirectories = flat.filter((n) => n.type === 'directory').length;

  const totalSourceFiles = scoped?.nodes.length ?? 0;
  const totalDependencyEdges = scoped?.edges.length ?? 0;
  const unresolvedDependencies = scoped?.unresolvedCount ?? 0;

  const connectedComponentCount = scoped
    ? findConnectedComponents(
        scoped.nodes.map((n) => n.id),
        scoped.edges,
      ).length
    : 0;

  return {
    totalFiles,
    totalDirectories,
    totalSourceFiles,
    totalDependencyEdges,
    // Every edge in the graph already represents a successfully resolved
    // import (see dependencies/types.ts's DependencyEdge — unresolved
    // ones never become edges, they go to unresolvedDependencies
    // instead), so the edge count *is* the resolved-dependency count.
    resolvedDependencies: totalDependencyEdges,
    unresolvedDependencies,
    circularDependencyCount: cycles.length,
    connectedComponentCount,
    orphanFileCount,
    maxDependencyDepth: scoped ? computeMaxDependencyDepth(scoped.edges, coupling) : 0,
    averageDependenciesPerFile: totalSourceFiles > 0 ? totalDependencyEdges / totalSourceFiles : 0,
  };
}

/**
 * The longest outward dependency chain Merk can find, measured as: for
 * every source file with zero incoming edges (nothing in this project
 * depends on it — a natural "entry" into the dependency graph), the
 * furthest any file is reachable by following outgoing edges from it;
 * the metric is the largest such distance across every candidate root.
 *
 * Only starting from zero-incoming nodes (rather than every node) keeps
 * this closer to O(R·(V+E)) for R actual roots instead of O(V·(V+E)) for
 * every node — and is also the more meaningful definition: "how deep
 * does the dependency chain go, starting from where code is actually
 * entered." Returns 0 if there are no such roots at all (e.g. every file
 * has at least one incoming edge, or there are no source files).
 */
function computeMaxDependencyDepth(
  edges: readonly DependencyEdge[],
  coupling: readonly CouplingInfo[],
): number {
  const roots = coupling.filter((c) => c.incomingDegree === 0);
  let maxDepth = 0;
  for (const root of roots) {
    const depths = traverseByDepth(root.nodeId, edges, 'outgoing', Infinity);
    for (const depth of depths.values()) {
      if (depth > maxDepth) {
        maxDepth = depth;
      }
    }
  }
  return maxDepth;
}
