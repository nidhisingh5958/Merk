import type { ArchitectureAnalysis } from '../architecture/types';
import type { DependencyGraph, DependencyNode } from '../dependencies/types';
import { getIncomingNeighbors, getOutgoingNeighbors } from '../graph/navigation/graphTraversal';
import type { HealthAnalysis } from '../health/types';
import type { ProjectNode, ScanResult } from '../scanner/types';
import type {
  AiArchitectureSummary,
  AiFileRef,
  AiGraphStatistic,
  AiHealthSummary,
  AiNodeNeighborhood,
  AiProjectSummary,
} from './types';

const MAX_NEIGHBORS_PER_SIDE = 8;
const MAX_TOP_CONNECTED = 5;

/**
 * Builds each individual piece of AiContext from Merk's already-computed
 * data — the "how to construct one fact" layer. contextBuilder.ts is the
 * "which facts does this question need" layer on top of these; keeping
 * the two separate means adding a new kind of context piece here never
 * requires touching the relevance-selection logic, and vice versa.
 */

export function buildProjectSummary(
  scanResult: ScanResult,
  dependencyGraph: DependencyGraph | undefined,
  architectureAnalyses: readonly ArchitectureAnalysis[],
): AiProjectSummary {
  const primary = architectureAnalyses[0];
  return {
    name: scanResult.roots.map((r) => r.name).join(', ') || 'workspace',
    framework: primary?.framework ?? 'unknown',
    architecture: primary?.architecture ?? 'mixed-unknown',
    fileCount: countFiles(scanResult),
    dependencyCount: dependencyGraph?.edges.length ?? 0,
  };
}

function countFiles(scanResult: ScanResult): number {
  let count = 0;
  const stack: ProjectNode[] = [...scanResult.roots];
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (node.type === 'file') {
      count++;
    }
    if (node.children) {
      stack.push(...node.children);
    }
  }
  return count;
}

/** Finds which architecture layer (if any) a node id belongs to, across
 * every analyzed root — a node only ever appears in one root's layers, so
 * the first analysis that claims it wins. */
export function findLayerForNode(
  nodeId: string,
  architectureAnalyses: readonly ArchitectureAnalysis[],
): string | undefined {
  for (const analysis of architectureAnalyses) {
    const layer = analysis.layers.find((l) => l.nodeIds.includes(nodeId));
    if (layer) {
      return layer.name;
    }
  }
  return undefined;
}

/** The direct incoming/outgoing dependency neighborhood of one file —
 * returns undefined if the node isn't a known dependency-graph node (e.g.
 * dependency analysis hasn't run yet, or the node is a directory). */
export function buildNodeNeighborhood(
  nodeId: string,
  dependencyGraph: DependencyGraph,
  architectureAnalyses: readonly ArchitectureAnalysis[],
  healthAnalyses: readonly HealthAnalysis[] = [],
): AiNodeNeighborhood | undefined {
  const node = dependencyGraph.nodes.find((n) => n.id === nodeId);
  if (!node) {
    return undefined;
  }
  const nodesById = new Map(dependencyGraph.nodes.map((n) => [n.id, n]));
  const toRefs = (ids: Set<string>): AiFileRef[] =>
    Array.from(ids)
      .slice(0, MAX_NEIGHBORS_PER_SIDE)
      .map((id) => refFor(id, nodesById));

  const hotspot = healthAnalyses.flatMap((h) => h.hotspots).find((h) => h.nodeId === nodeId);
  const isIsolated = healthAnalyses.some((h) => h.isolatedFiles.some((f) => f.nodeId === nodeId));

  return {
    nodeId: node.id,
    path: node.path,
    language: node.language,
    layer: findLayerForNode(nodeId, architectureAnalyses),
    incoming: toRefs(getIncomingNeighbors(nodeId, dependencyGraph.edges)),
    outgoing: toRefs(getOutgoingNeighbors(nodeId, dependencyGraph.edges)),
    hotspot: hotspot
      ? { score: hotspot.score, level: hotspot.level, reasons: hotspot.reasons }
      : undefined,
    isIsolated: isIsolated || undefined,
  };
}

function refFor(nodeId: string, nodesById: ReadonlyMap<string, DependencyNode>): AiFileRef {
  const node = nodesById.get(nodeId);
  return { nodeId, path: node?.path ?? nodeId };
}

export function buildArchitectureSummary(analysis: ArchitectureAnalysis): AiArchitectureSummary {
  return {
    architecture: analysis.architecture,
    confidence: analysis.confidence,
    score: analysis.score,
    framework: analysis.framework,
    evidence: analysis.evidence,
    layers: analysis.layers.map((l) => ({
      name: l.name,
      role: l.role,
      fileCount: l.nodeIds.length,
    })),
    warnings: analysis.warnings,
    alternatives: analysis.alternatives,
  };
}

/** The most-connected files by total (incoming + outgoing) degree — the
 * basis for "which parts of the project are most tightly connected"
 * questions (task's own example list). Pure O(V+E) pass, reusing the same
 * neighbor-lookup helpers as buildNodeNeighborhood rather than a separate
 * degree-counting algorithm. */
export function buildTopConnected(dependencyGraph: DependencyGraph): AiGraphStatistic[] {
  const stats = dependencyGraph.nodes.map((node) => {
    const degree =
      getIncomingNeighbors(node.id, dependencyGraph.edges).size +
      getOutgoingNeighbors(node.id, dependencyGraph.edges).size;
    return { nodeId: node.id, path: node.path, degree };
  });
  return stats
    .filter((s) => s.degree > 0)
    .sort((a, b) => b.degree - a.degree)
    .slice(0, MAX_TOP_CONNECTED);
}

const MAX_HEALTH_HOTSPOTS = 5;

/** Trims a full HealthAnalysis down to what's worth sending the model
 * (task section 16) — see AiHealthSummary's own doc comment for why this
 * is bounded rather than the full per-file coupling list. */
export function buildHealthSummary(health: HealthAnalysis): AiHealthSummary {
  return {
    structuralHealthScore: health.structuralHealth.score,
    circularDependencyCount: health.metrics.circularDependencyCount,
    isolatedFileCount: health.isolatedFiles.length,
    highCouplingFileCount: health.coupling.filter((c) => c.level === 'high').length,
    topHotspots: health.hotspots.slice(0, MAX_HEALTH_HOTSPOTS).map((h) => ({
      path: h.path,
      score: h.score,
      level: h.level,
      incomingDegree: h.incomingDegree,
      outgoingDegree: h.outgoingDegree,
    })),
    architectureDirectionScore: health.architectureHealth?.directionScore,
    boundaryViolationCount: health.architectureHealth?.boundaryViolationCount,
  };
}
