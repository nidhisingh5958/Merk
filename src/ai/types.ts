/**
 * Types for the AI-assistant subsystem's context model (task section 4).
 *
 * Like every other subsystem in this codebase, this file — and the rest
 * of src/ai/ except providers/*.ts (which touch the network via `fetch`)
 * and the extension-host wiring in panels/GraphViewPanel.ts — imports no
 * React, React Flow, VS Code UI, or implementation classes from
 * scanner/dependencies/architecture, only their *types* (ScanResult,
 * DependencyGraph, ArchitectureAnalysis). That's the same "reuse the
 * output data, not the analyzer" pattern dependencies/types.ts already
 * uses against scanner/types.ts. Nothing here scans the workspace, parses
 * a file, or runs architecture detection — see contextBuilder.ts and
 * AiAssistant.ts, which only ever consume already-computed data handed to
 * them by GraphViewPanel.
 */
import type {
  Alternative,
  ArchitecturePattern,
  ArchitectureWarning,
  ConfidenceLevel,
  Evidence,
  FrameworkName,
} from '../architecture/types';
import type { SupportedLanguage } from '../dependencies/types';

export interface AiProjectSummary {
  name: string;
  framework: FrameworkName;
  architecture: ArchitecturePattern;
  fileCount: number;
  dependencyCount: number;
}

export interface AiFileRef {
  nodeId: string;
  path: string;
}

/** A file plus its direct dependency neighborhood — the unit both the
 * explicitly selected node and any entity the question mentions
 * ("What depends on AuthService?") get expanded into. */
export interface AiNodeNeighborhood {
  nodeId: string;
  path: string;
  language?: SupportedLanguage;
  /** Architecture layer name this file falls under, if the winning
   * architecture analysis places it in one. */
  layer?: string;
  incoming: readonly AiFileRef[];
  outgoing: readonly AiFileRef[];
  /** Part 10: present when Merk's health analysis flagged this file as a
   * hotspot — lets "Why is AuthService considered a hotspot?" be answered
   * from Merk's own deterministic reasons rather than the model guessing. */
  hotspot?: { score: number; level: string; reasons: readonly string[] };
  /** Part 10: present when this file has zero incoming and outgoing
   * dependency edges (and isn't a recognized entry point) — see
   * health/orphanDetection.ts. */
  isIsolated?: boolean;
}

export interface AiArchitectureSummary {
  architecture: ArchitecturePattern;
  confidence: ConfidenceLevel;
  score: number;
  framework: FrameworkName;
  evidence: readonly Evidence[];
  layers: readonly { name: string; role: string; fileCount: number }[];
  warnings: readonly ArchitectureWarning[];
  alternatives: readonly Alternative[];
}

export interface AiDependencyPath {
  fromLabel: string;
  toLabel: string;
  nodeIds: readonly string[];
  pathLabels: readonly string[];
}

export interface AiGraphStatistic {
  nodeId: string;
  path: string;
  degree: number;
}

/** Only ever present when the user has explicitly opted in and Merk has
 * already read + filtered the file's content — see sourceContext.ts and
 * task sections 3/13/14. Never populated automatically. */
export interface AiSourceFile {
  path: string;
  content: string;
  /** Set when the file's content was cut short to respect the size cap —
   * surfaced in the prompt so the model knows it's seeing a partial file. */
  truncated: boolean;
}

/**
 * Part 10 — a trimmed view of HealthAnalysis for the model: enough to
 * answer "what are the biggest hotspots" / "are there circular
 * dependencies" / "which files are most coupled" (task section 16)
 * without attaching the full per-file coupling list (bounded, same
 * "don't send everything" principle as task section 5). Every number
 * here is copied verbatim from HealthAnalyzer's deterministic output —
 * the model receives these facts, it never (re)calculates them.
 */
export interface AiHealthSummary {
  structuralHealthScore: number;
  circularDependencyCount: number;
  isolatedFileCount: number;
  highCouplingFileCount: number;
  topHotspots: readonly {
    path: string;
    score: number;
    level: string;
    incomingDegree: number;
    outgoingDegree: number;
  }[];
  architectureDirectionScore?: number;
  boundaryViolationCount?: number;
}

export interface AiContext {
  project: AiProjectSummary;
  selectedFile?: AiNodeNeighborhood;
  /** Entities extracted from the question text and resolved against the
   * dependency graph (task section 5's "AuthService" example). */
  mentionedEntities: readonly AiNodeNeighborhood[];
  architecture?: AiArchitectureSummary;
  dependencyPath?: AiDependencyPath;
  topConnected?: readonly AiGraphStatistic[];
  health?: AiHealthSummary;
  sourceFiles: readonly AiSourceFile[];
}

// ---------------------------------------------------------------------
// Graph references (task section 10)
// ---------------------------------------------------------------------

/**
 * A reference the *host* resolved from the model's answer text against
 * real graph node ids — never something the model itself is trusted to
 * invent an id for. See graphReferences.ts.
 */
export type GraphReference =
  | { kind: 'node'; nodeId: string; label: string }
  | { kind: 'path'; nodeIds: readonly string[]; label: string };
