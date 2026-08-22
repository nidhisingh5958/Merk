/**
 * Types for the architecture-detection subsystem.
 *
 * Like scanner/types.ts and dependencies/types.ts, nothing in this file
 * (or in architecturePatterns.ts / layerRoles.ts / scoring.ts /
 * ArchitectureDetector.ts / detectors/*.ts) imports `vscode`, React, or
 * React Flow. The one file that does is ArchitectureAnalyzer.ts's caller
 * in src/panels/GraphViewPanel.ts, which supplies a FileContentReader
 * (reusing dependencies/vscodeAdapter.ts's existing one — no new `vscode`
 * boundary is needed for this subsystem) and already-computed
 * ProjectRoot[]/DependencyGraph data. See ArchitectureAnalyzer.ts for the
 * orchestration and layerDetection.ts/dependencyEvidence.ts for the pure
 * analysis this file's types describe the output of.
 */

export type ArchitecturePattern =
  | 'clean-architecture'
  | 'mvc'
  | 'mvvm'
  | 'layered'
  | 'feature-first'
  | 'hexagonal'
  | 'repository-service'
  | 'mixed-unknown';

export type ConfidenceLevel = 'low' | 'medium' | 'high';

export type FrameworkName =
  'flutter' | 'react' | 'nextjs' | 'node' | 'fastapi' | 'django' | 'spring' | 'unknown';

/** A role a directory can play within a layered architecture. Distinct
 * from ArchitecturePattern: a "domain" directory is evidence usable by
 * several candidate patterns (Clean Architecture, Hexagonal), not proof of
 * any one of them — see layerRoles.ts for the folder-name aliases each
 * role recognizes, and scoring.ts for how roles combine into a score per
 * pattern candidate. */
export type LayerRole =
  | 'presentation'
  | 'domain'
  | 'data'
  | 'core'
  | 'application'
  | 'models'
  | 'views'
  | 'viewmodels'
  | 'controllers'
  | 'services'
  | 'repositories'
  | 'features'
  | 'ports'
  | 'adapters';

export type EvidenceType =
  | 'folder-structure'
  | 'dependency-direction'
  | 'file-naming'
  | 'framework-convention'
  | 'feature-encapsulation';

/** One piece of evidence contributing to a candidate architecture's score.
 * `strength` is the number of points it contributes (see scoring.ts for
 * the point values and how they're combined) — kept on the evidence item
 * itself, not just the running total, so the UI can show *why* a score is
 * what it is (task section 5's transparency requirement). */
export interface Evidence {
  type: EvidenceType;
  description: string;
  strength: number;
  relatedPaths: readonly string[];
  relatedNodeIds: readonly string[];
}

/** A detected layer within the winning architecture. `nodeIds` always
 * references real ProjectNode/DependencyNode ids (the two id schemes are
 * identical — see scanner/types.ts) recovered from the actual scanned
 * tree; this subsystem never invents a node. */
export interface Layer {
  name: string;
  role: LayerRole;
  paths: readonly string[];
  nodeIds: readonly string[];
}

export interface Alternative {
  architecture: ArchitecturePattern;
  score: number;
  reason: string;
}

export type WarningType = 'boundary-violation' | 'layer-cycle';

export interface ArchitectureWarning {
  type: WarningType;
  message: string;
  relatedPaths: readonly string[];
  relatedNodeIds: readonly string[];
}

export interface FrameworkEvidence {
  description: string;
  relatedPaths: readonly string[];
}

export interface FrameworkDetectionResult {
  framework: FrameworkName;
  evidence: readonly FrameworkEvidence[];
}

export interface ArchitectureAnalysis {
  /** The ScanRoot/ProjectRoot id this analysis covers — architecture is
   * always computed per workspace root (task section 15: never silently
   * combine roots). */
  rootId: string;
  rootName: string;
  architecture: ArchitecturePattern;
  confidence: ConfidenceLevel;
  /** 0-100 heuristic score for the winning `architecture` — see
   * scoring.ts's header comment for why this is explicitly *not* a
   * statistically calibrated probability. */
  score: number;
  evidence: readonly Evidence[];
  layers: readonly Layer[];
  framework: FrameworkName;
  frameworkEvidence: readonly FrameworkEvidence[];
  warnings: readonly ArchitectureWarning[];
  alternatives: readonly Alternative[];
  /** Raw counts behind the "dependency direction matches expected
   * layering" evidence item — undefined when the winning pattern has no
   * defined direction (e.g. MVC) or there were no cross-layer edges to
   * measure at all. Kept separate from the summarized `evidence` text so
   * a consumer (see health/architectureHealth.ts, Part 10) can compute a
   * real percentage instead of parsing prose. */
  directionConsistency?: { matchingEdges: number; violatingEdges: number };
  /** Deterministic, template-generated prose summarizing the evidence —
   * see explanation.ts. No LLM involved (task section 13: explicitly
   * deferred to a later phase). */
  explanation: string;
  analyzedAt: string;
}
