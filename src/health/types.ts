/**
 * Types for the codebase-health/insights subsystem.
 *
 * Like architecture/types.ts and ai/types.ts, this file has zero runtime
 * dependency on React, VS Code, AI, or filesystem access — it only
 * describes data shapes. HealthAnalyzer.ts (the one file that assembles
 * these) consumes already-computed ProjectNode trees, DependencyGraphs,
 * and ArchitectureAnalyses handed to it by GraphViewPanel; it never scans
 * a workspace or reparses a file itself.
 */
import type { ArchitectureWarning } from '../architecture/types';

// ---------------------------------------------------------------------
// Core metrics (task section 2)
// ---------------------------------------------------------------------

export interface HealthMetrics {
  /** Every file node in the scanned tree, any type Merk recognizes or not
   * (matches ScanStats.fileCount's own definition). */
  totalFiles: number;
  totalDirectories: number;
  /** Files Merk actually parsed as a dependency-graph node (TS/JS/Dart/
   * Python) — a subset of totalFiles. */
  totalSourceFiles: number;
  totalDependencyEdges: number;
  resolvedDependencies: number;
  unresolvedDependencies: number;
  /** Number of cycles (SCCs) — reused verbatim from
   * DependencyGraph.cycles, never recomputed (task section 6). */
  circularDependencyCount: number;
  /** Weakly-connected components across the dependency graph (undirected
   * — see graph/navigation/graphTraversal.ts's findConnectedComponents,
   * reused rather than reimplemented). */
  connectedComponentCount: number;
  /** Source files with zero incoming AND zero outgoing dependency edges,
   * excluding recognized entry-point filenames (task section 5). */
  orphanFileCount: number;
  /** The longest outward BFS chain from any source file with zero
   * incoming edges (a natural "root" of the dependency graph) — see
   * metrics.ts's computeMaxDependencyDepth for the precise definition.
   * 0 when there are no source files or no such root exists (e.g. every
   * file has at least one incoming edge). */
  maxDependencyDepth: number;
  /** totalDependencyEdges / totalSourceFiles — the mean *outgoing* degree
   * across source files. 0 when there are no source files. */
  averageDependenciesPerFile: number;
}

// ---------------------------------------------------------------------
// Coupling (task section 3)
// ---------------------------------------------------------------------

export type CouplingLevel = 'low' | 'medium' | 'high';

export interface CouplingInfo {
  nodeId: string;
  path: string;
  /** Files that depend on this one. */
  incomingDegree: number;
  /** Files this one depends on. */
  outgoingDegree: number;
  totalDegree: number;
  /** Relative to this project's own distribution (mean/stddev of
   * totalDegree across every source file) — never an absolute, cross-
   * project threshold. See coupling.ts. Deliberately described as a
   * connectivity level, not a quality judgment (task section 3: "highly
   * connected module," not "bad code"). */
  level: CouplingLevel;
}

// ---------------------------------------------------------------------
// Hotspots (task section 4)
// ---------------------------------------------------------------------

export type HotspotReason =
  | 'high-incoming-dependencies'
  | 'high-outgoing-dependencies'
  | 'cycle-participation'
  | 'architecture-boundary-violation';

export type HotspotLevel = 'low' | 'medium' | 'high';

export interface Hotspot {
  nodeId: string;
  path: string;
  /** 0-100 heuristic score — see hotspots.ts for the documented weights.
   * Not an industry-standard metric; a transparent, locally-defined one. */
  score: number;
  level: HotspotLevel;
  reasons: readonly HotspotReason[];
  incomingDegree: number;
  outgoingDegree: number;
  cycleParticipation: boolean;
}

// ---------------------------------------------------------------------
// Isolated files (task section 5)
// ---------------------------------------------------------------------

export interface IsolatedFile {
  nodeId: string;
  path: string;
}

// ---------------------------------------------------------------------
// Cycle analysis (task section 6)
// ---------------------------------------------------------------------

export interface CycleInfo {
  nodeIds: readonly string[];
  paths: readonly string[];
  size: number;
}

export interface CycleAnalysisResult {
  cycleCount: number;
  largestCycleSize: number;
  /** Distinct source files that participate in at least one cycle. */
  filesInCycles: number;
  /** filesInCycles / totalSourceFiles — 0 when there are no source files.
   * "meaningful" per task section 6: only computed at all when there's at
   * least one source file to divide by. */
  cycleDensity: number;
  cycles: readonly CycleInfo[];
}

// ---------------------------------------------------------------------
// Architecture health (task section 7)
// ---------------------------------------------------------------------

export interface ArchitectureHealth {
  boundaryViolationCount: number;
  layerCycleCount: number;
  /**
   * (matching-direction cross-layer edges) / (matching + violating
   * cross-layer edges) × 100 — see architectureHealth.ts. undefined when
   * there are no cross-layer edges to measure at all (e.g. no dependency
   * graph loaded, or the winning pattern has no defined direction, like
   * MVC) — never fabricated as 100 or 0 in that case.
   */
  directionScore: number | undefined;
  warnings: readonly ArchitectureWarning[];
}

// ---------------------------------------------------------------------
// Structural health score (task section 9)
// ---------------------------------------------------------------------

export interface StructuralHealthScoreBreakdownItem {
  label: string;
  points: number;
}

export interface StructuralHealthScore {
  score: number;
  /** Always shown alongside the score (task section 9). */
  disclaimer: string;
  breakdown: readonly StructuralHealthScoreBreakdownItem[];
}

// ---------------------------------------------------------------------
// Recommendations (task section 10)
// ---------------------------------------------------------------------

export interface Recommendation {
  message: string;
  relatedNodeIds: readonly string[];
}

// ---------------------------------------------------------------------
// Top-level result (task section 8)
// ---------------------------------------------------------------------

export interface HealthAnalysis {
  rootId: string;
  rootName: string;
  metrics: HealthMetrics;
  /** One entry per source file — the basis for both the Hotspots list
   * (a filtered/sorted view of this) and the per-file NodeDetails
   * enhancement (task section 12) and Insights filters (task section 14). */
  coupling: readonly CouplingInfo[];
  hotspots: readonly Hotspot[];
  isolatedFiles: readonly IsolatedFile[];
  cycles: CycleAnalysisResult;
  /** undefined when there's no architecture analysis to derive it from,
   * or the winning architecture is 'mixed-unknown'. */
  architectureHealth?: ArchitectureHealth;
  structuralHealth: StructuralHealthScore;
  recommendations: readonly Recommendation[];
  generatedAt: string;
}
