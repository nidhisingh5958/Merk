import type { ArchitectureAnalysis } from '../architecture/types';
import type { DependencyEdge, DependencyGraph, DependencyNode } from '../dependencies/types';
import type { ProjectRoot } from '../scanner/types';
import { computeArchitectureHealth } from './architectureHealth';
import { analyzeCycles } from './cycleAnalysis';
import { computeCoupling } from './coupling';
import { computeHotspots } from './hotspots';
import { computeMetrics } from './metrics';
import { findIsolatedFiles } from './orphanDetection';
import { computeStructuralHealth } from './scoring';
import type { HealthAnalysis, Recommendation } from './types';

/**
 * The pure health-analysis engine (task section 1): given an already-
 * scanned root, an already-computed dependency graph (possibly spanning
 * multiple roots — see scopeToRoot below), and that root's architecture
 * analysis, assembles the full HealthAnalysis. Every sub-computation
 * (metrics, coupling, hotspots, orphans, cycles, architecture health,
 * structural score) is a pure function over data already in memory —
 * nothing here scans the filesystem, parses a file, or reruns dependency/
 * architecture analysis. See HealthAnalyzer's caller in GraphViewPanel
 * for where the real (cached) inputs come from.
 */
export function analyzeHealth(
  root: ProjectRoot,
  dependencyGraph: DependencyGraph | undefined,
  architectureAnalysis: ArchitectureAnalysis | undefined,
): HealthAnalysis {
  const scoped = dependencyGraph ? scopeToRoot(dependencyGraph, root.id) : undefined;

  const coupling = scoped ? computeCoupling(scoped.nodes, scoped.edges) : [];
  const isolatedFiles = findIsolatedFiles(coupling);
  const cycles = analyzeCycles(
    scoped?.cycles ?? [],
    nodesById(scoped?.nodes ?? []),
    scoped?.nodes.length ?? 0,
  );
  const cycleNodeIds = new Set(cycles.cycles.flatMap((c) => c.nodeIds));

  const architectureHealth = computeArchitectureHealth(architectureAnalysis);
  const boundaryViolationNodeIds = new Set(
    (architectureHealth?.warnings ?? [])
      .filter((w) => w.type === 'boundary-violation')
      .flatMap((w) => w.relatedNodeIds),
  );

  const hotspots = computeHotspots(coupling, cycleNodeIds, boundaryViolationNodeIds);
  const highCouplingFileCount = coupling.filter((c) => c.level === 'high').length;

  const metrics = computeMetrics(
    root,
    scoped
      ? { nodes: scoped.nodes, edges: scoped.edges, unresolvedCount: scoped.unresolvedCount }
      : undefined,
    scoped?.cycles ?? [],
    coupling,
    isolatedFiles.length,
  );

  const structuralHealth = computeStructuralHealth({
    circularDependencyCount: metrics.circularDependencyCount,
    highCouplingFileCount,
    architectureWarningCount: architectureHealth
      ? architectureHealth.boundaryViolationCount + architectureHealth.layerCycleCount
      : 0,
    isolatedFileCount: isolatedFiles.length,
  });

  return {
    rootId: root.id,
    rootName: root.name,
    metrics,
    coupling,
    hotspots,
    isolatedFiles,
    cycles,
    architectureHealth,
    structuralHealth,
    recommendations: buildRecommendations(
      hotspots,
      cycles,
      architectureHealth,
      isolatedFiles.length,
    ),
    generatedAt: new Date().toISOString(),
  };
}

interface ScopedGraph {
  nodes: DependencyNode[];
  edges: DependencyEdge[];
  cycles: string[][];
  unresolvedCount: number;
}

/**
 * Narrows a (possibly multi-root) DependencyGraph down to just the nodes/
 * edges/cycles/unresolved-imports belonging to one workspace root —
 * mirroring the same node-id-prefix scoping ArchitectureDetector.ts
 * relies on (task section 15 of Part 8: never silently combine roots).
 * Dependency edges never cross workspace roots in practice, but this
 * filters edges by both endpoints defensively rather than assuming that.
 */
function scopeToRoot(graph: DependencyGraph, rootId: string): ScopedGraph {
  const prefix = `${rootId}:`;
  const nodes = graph.nodes.filter((n) => n.id.startsWith(prefix));
  const nodeIds = new Set(nodes.map((n) => n.id));
  const edges = graph.edges.filter((e) => nodeIds.has(e.source) && nodeIds.has(e.target));
  const cycles = graph.cycles
    .map((cycle) => cycle.filter((id) => nodeIds.has(id)))
    .filter((cycle) => cycle.length > 1);
  const unresolvedCount = graph.unresolvedDependencies.filter((u) =>
    nodeIds.has(u.sourceId),
  ).length;
  return { nodes, edges, cycles, unresolvedCount };
}

function nodesById(nodes: readonly DependencyNode[]): Map<string, DependencyNode> {
  return new Map(nodes.map((n) => [n.id, n]));
}

const MAX_RECOMMENDATIONS = 10;
/** A hotspot must clear this score before it's worth a recommendation —
 * matches hotspots.ts's own 'medium' threshold, so every recommended
 * hotspot is at least medium-level. */
const RECOMMENDATION_HOTSPOT_SCORE_THRESHOLD = 40;

/**
 * Deterministic, template-generated suggestions (task section 10) — no
 * AI involved (explicitly deferred, same as Part 8's explanation.ts).
 * Every recommendation carries the real node ids it's about, so the UI
 * can link straight back to the graph (task section 11) without any
 * text-matching/guessing step.
 */
function buildRecommendations(
  hotspots: HealthAnalysis['hotspots'],
  cycles: HealthAnalysis['cycles'],
  architectureHealth: HealthAnalysis['architectureHealth'],
  isolatedFileCount: number,
): Recommendation[] {
  const recommendations: Recommendation[] = [];

  for (const hotspot of hotspots) {
    if (hotspot.score < RECOMMENDATION_HOTSPOT_SCORE_THRESHOLD) {
      continue;
    }
    if (hotspot.reasons.includes('high-incoming-dependencies')) {
      recommendations.push({
        message: `${basename(hotspot.path)} has ${hotspot.incomingDegree} incoming dependencies. Consider whether its responsibilities can be split.`,
        relatedNodeIds: [hotspot.nodeId],
      });
    } else if (hotspot.reasons.includes('architecture-boundary-violation')) {
      recommendations.push({
        message: `${basename(hotspot.path)} is involved in an architecture boundary violation. Review whether it belongs in its current layer.`,
        relatedNodeIds: [hotspot.nodeId],
      });
    } else if (hotspot.reasons.includes('cycle-participation')) {
      recommendations.push({
        message: `${basename(hotspot.path)} participates in a circular dependency. Consider whether the cycle can be broken.`,
        relatedNodeIds: [hotspot.nodeId],
      });
    }
  }

  for (const cycle of cycles.cycles) {
    recommendations.push({
      message: `A circular dependency spans ${cycle.size} file${cycle.size === 1 ? '' : 's'}: ${cycle.paths.map(basename).join(' -> ')}.`,
      relatedNodeIds: cycle.nodeIds,
    });
  }

  if (architectureHealth && architectureHealth.boundaryViolationCount > 0) {
    recommendations.push({
      message: `${architectureHealth.boundaryViolationCount} potential architecture boundary violation${architectureHealth.boundaryViolationCount === 1 ? '' : 's'} found.`,
      relatedNodeIds: architectureHealth.warnings
        .filter((w) => w.type === 'boundary-violation')
        .flatMap((w) => w.relatedNodeIds),
    });
  }

  if (isolatedFileCount > 0) {
    recommendations.push({
      message: `${isolatedFileCount} file${isolatedFileCount === 1 ? ' is' : 's are'} potentially isolated (no detected incoming or outgoing dependencies).`,
      relatedNodeIds: [],
    });
  }

  return recommendations.slice(0, MAX_RECOMMENDATIONS);
}

function basename(filePath: string): string {
  return filePath.split('/').pop() ?? filePath;
}
