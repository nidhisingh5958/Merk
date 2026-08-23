import type { ArchitectureAnalysis } from '../architecture/types';
import type { DependencyGraph } from '../dependencies/types';
import type { HealthAnalysis } from '../health/types';
import type { ScanResult } from '../scanner/types';

export interface OverviewStats {
  files: number;
  directories: number;
  sourceFiles: number;
  dependencies: number;
  dependencyEdges: number;
  cycles: number;
  isolatedFiles: number;
}

export interface LanguageStat {
  label: string;
  percentage: number;
  count: number;
}

export interface ProjectArea {
  name: string;
  path: string;
  size: number;
  sourceFiles: number;
  score: number;
}

export interface OverviewEntryPoint {
  path: string;
  label: string;
  kind: 'likely-entry';
}

export interface OverviewImportantModule {
  path: string;
  dependents: number;
  score: number;
}

export interface OverviewWarningSummary {
  count: number;
  label: string;
  items: Array<{ message: string; relatedNodeIds: readonly string[] }>;
}

export interface OverviewCycleSummary {
  count: number;
  samples: string[];
}

export interface ProjectOverview {
  projectName: string;
  workspaceRoot: string;
  framework: string;
  architecture: string;
  architectureLabel: string;
  architectureScore: number | undefined;
  architectureConfidence: string | undefined;
  stats: OverviewStats;
  languages: LanguageStat[];
  projectAreas: ProjectArea[];
  entryPoints: OverviewEntryPoint[];
  importantModules: OverviewImportantModule[];
  healthScore: number;
  healthDisclaimer: string;
  cycles: OverviewCycleSummary;
  warnings: OverviewWarningSummary;
  recommendations: string[];
  currentRootId?: string;
  currentRootName?: string;
}

export interface OverviewInput {
  tree: ScanResult;
  graph?: DependencyGraph;
  architectureAnalysis?: ArchitectureAnalysis;
  healthAnalysis?: HealthAnalysis;
}
