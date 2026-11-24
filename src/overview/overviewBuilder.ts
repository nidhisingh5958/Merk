import type { ArchitectureAnalysis } from '../architecture/types';
import {
  ARCHITECTURE_LABELS,
  FRAMEWORK_LABELS,
} from '../webview/components/architecture/architectureLabels';
import type { ProjectNode, ProjectRoot, ScanResult } from '../scanner/types';
import { detectLanguage, type DependencyGraph } from '../dependencies/types';
import { isLikelyEntryPoint } from '../health/orphanDetection';
import type { HealthAnalysis } from '../health/types';
import type {
  LanguageStat,
  OverviewInput,
  OverviewImportantModule,
  OverviewStats,
  ProjectArea,
  ProjectOverview,
  OverviewEntryPoint,
} from './types';

export function buildProjectOverview({
  tree,
  graph,
  architectureAnalysis,
  healthAnalysis,
}: OverviewInput): ProjectOverview {
  const root = tree.roots[0];
  const projectName = root?.name ?? 'workspace';
  const workspaceRoot = root?.path || '.';

  const stats = buildStats(tree, graph, healthAnalysis);
  const languages = buildLanguageStats(tree.roots);
  const projectAreas = buildProjectAreas(tree.roots);
  const entryPoints = buildEntryPoints(tree.roots);
  const importantModules = buildImportantModules(graph, healthAnalysis);

  const architecture = architectureAnalysis
    ? (ARCHITECTURE_LABELS[architectureAnalysis.architecture] ?? 'Mixed / Unclear')
    : 'Mixed / Unclear';
  const framework = architectureAnalysis
    ? (FRAMEWORK_LABELS[architectureAnalysis.framework] ?? 'Unknown')
    : 'Unknown';

  const healthScore = healthAnalysis?.structuralHealth.score ?? 100;
  const healthDisclaimer =
    healthAnalysis?.structuralHealth.disclaimer ??
    'Heuristic based on project structure and dependency relationships.';

  const cycleCount = healthAnalysis?.cycles.cycleCount ?? graph?.cycles.length ?? 0;
  const cycleSamples = (healthAnalysis?.cycles.cycles ?? [])
    .slice(0, 3)
    .map((cycle) => cycle.paths.join(' → '));

  const warnings = buildWarnings(architectureAnalysis, healthAnalysis);

  return {
    projectName,
    workspaceRoot,
    framework,
    architecture,
    architectureLabel: architecture,
    architectureScore: architectureAnalysis?.score,
    architectureConfidence: architectureAnalysis ? architectureAnalysis.confidence : undefined,
    stats,
    languages,
    projectAreas,
    entryPoints,
    importantModules,
    healthScore,
    healthDisclaimer,
    cycles: { count: cycleCount, samples: cycleSamples },
    warnings,
    recommendations: healthAnalysis?.recommendations.map((r) => r.message) ?? [],
    currentRootId: root?.id,
    currentRootName: root?.name,
  };
}

function buildStats(
  tree: ScanResult,
  graph: DependencyGraph | undefined,
  healthAnalysis: HealthAnalysis | undefined,
): OverviewStats {
  const totalFiles = tree.stats.fileCount > 0 ? tree.stats.fileCount : countAllFiles(tree.roots);
  const totalDirectories =
    tree.stats.directoryCount > 0 ? tree.stats.directoryCount : countAllDirectories(tree.roots);
  const sourceFiles = healthAnalysis?.metrics.totalSourceFiles ?? graph?.nodes.length ?? 0;
  const dependencyEdges = healthAnalysis?.metrics.totalDependencyEdges ?? graph?.edges.length ?? 0;
  const dependencies =
    healthAnalysis?.metrics.totalDependencyEdges ??
    graph?.stats.resolvedDependencies ??
    dependencyEdges;
  const cycles = healthAnalysis?.metrics.circularDependencyCount ?? graph?.cycles.length ?? 0;
  const isolatedFiles = healthAnalysis?.metrics.orphanFileCount ?? 0;

  return {
    files: totalFiles,
    directories: totalDirectories,
    sourceFiles,
    dependencies,
    dependencyEdges,
    cycles,
    isolatedFiles,
  };
}

function buildLanguageStats(roots: readonly ProjectRoot[]): LanguageStat[] {
  const totals = new Map<string, number>();
  const files = collectFiles(roots);

  for (const file of files) {
    const ext = (file.extension ?? '').toLowerCase();
    const label = ext ? ext.toUpperCase() : 'Other';
    totals.set(label, (totals.get(label) ?? 0) + 1);
  }

  const total = files.length || 1;
  return Array.from(totals.entries())
    .map(([label, count]) => ({ label, count, percentage: Math.round((count / total) * 100) }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);
}

/**
 * Ranked by recognized *source* file count, not raw file count — a
 * directory full of data/asset files (parquet, images, model checkpoints)
 * isn't a "project area" in the sense a reader cares about just because
 * it happens to contain the most files. Uses the same detectLanguage()
 * the dependency analyzer itself uses to decide what counts as source,
 * so this agrees with the rest of the app about what "source" means
 * rather than inventing its own, looser definition.
 */
function buildProjectAreas(roots: readonly ProjectRoot[]): ProjectArea[] {
  const areas: ProjectArea[] = [];
  for (const root of roots) {
    for (const child of flattenDirectories(root)) {
      const sourceFiles = countDescendantSourceFiles(child);
      if (sourceFiles === 0) continue;
      areas.push({
        name: child.name,
        path: child.path,
        size: countDescendantFiles(child),
        sourceFiles,
        score: Math.min(100, sourceFiles * 4),
      });
    }
  }
  return areas.sort((a, b) => b.sourceFiles - a.sourceFiles).slice(0, 6);
}

/**
 * Reuses health/orphanDetection.ts's isLikelyEntryPoint — the same strict,
 * already-tested basename patterns (exactly "main.ts"/"index.tsx"/etc.,
 * anchored start-to-end) rather than a separate, looser substring check.
 * The previous `lower.includes('main.')`-style matching flagged any file
 * whose name merely *contained* "main." anywhere (e.g. a vendored
 * "..._main.py" deep in a dependency), which is exactly the kind of false
 * positive a messy/mixed repo surfaces.
 */
function buildEntryPoints(roots: readonly ProjectRoot[]): OverviewEntryPoint[] {
  const result: OverviewEntryPoint[] = [];
  for (const root of roots) {
    walk(root, (node) => {
      if (node.type !== 'file') return;
      if (isLikelyEntryPoint(node.name)) {
        result.push({ path: node.path, label: node.name, kind: 'likely-entry' });
      }
    });
  }
  return result.slice(0, 6);
}

function buildImportantModules(
  graph: DependencyGraph | undefined,
  healthAnalysis: HealthAnalysis | undefined,
): OverviewImportantModule[] {
  const byPath = new Map<string, { path: string; incoming: number }>();
  if (graph) {
    for (const node of graph.nodes) {
      const incoming = graph.edges.filter((e) => e.target === node.id).length;
      byPath.set(node.path, { path: node.path, incoming });
    }
  }
  if (healthAnalysis) {
    for (const c of healthAnalysis.coupling) {
      const current = byPath.get(c.path) ?? { path: c.path, incoming: 0 };
      current.incoming = Math.max(current.incoming, c.incomingDegree);
      byPath.set(c.path, current);
    }
  }
  const entries = Array.from(byPath.values())
    .filter((entry) => entry.incoming > 0)
    .sort((a, b) => b.incoming - a.incoming)
    .slice(0, 5)
    .map((entry) => ({
      path: entry.path,
      dependents: entry.incoming,
      score: Math.min(100, entry.incoming * 12),
    }));
  return entries;
}

function buildWarnings(
  architectureAnalysis: ArchitectureAnalysis | undefined,
  healthAnalysis: HealthAnalysis | undefined,
): {
  count: number;
  label: string;
  items: Array<{ message: string; relatedNodeIds: readonly string[] }>;
} {
  const items =
    architectureAnalysis?.warnings ?? healthAnalysis?.architectureHealth?.warnings ?? [];
  const normalized = items.map((warning) => ({
    message: warning.message,
    relatedNodeIds: warning.relatedNodeIds,
  }));
  return {
    count: normalized.length,
    label: normalized.length > 0 ? 'Potential boundary issue' : 'No architecture warnings detected',
    items: normalized.slice(0, 5),
  };
}

function collectFiles(roots: readonly ProjectRoot[]): ProjectNode[] {
  const files: ProjectNode[] = [];
  for (const root of roots) {
    walk(root, (node) => {
      if (node.type === 'file') files.push(node);
    });
  }
  return files;
}

function walk(node: ProjectNode, visitor: (node: ProjectNode) => void): void {
  visitor(node);
  if (node.type === 'directory') {
    for (const child of node.children ?? []) walk(child, visitor);
  }
}

function flattenDirectories(node: ProjectNode): ProjectNode[] {
  const items: ProjectNode[] = [];
  if (node.type === 'directory') {
    items.push(node);
    for (const child of node.children ?? []) items.push(...flattenDirectories(child));
  }
  return items.filter((item) => item.type === 'directory');
}

function countDescendantFiles(node: ProjectNode): number {
  if (node.type !== 'directory') return 0;
  let total = 0;
  for (const child of node.children ?? []) {
    if (child.type === 'file') total += 1;
    else total += countDescendantFiles(child);
  }
  return total;
}

function countDescendantSourceFiles(node: ProjectNode): number {
  if (node.type !== 'directory') return 0;
  let total = 0;
  for (const child of node.children ?? []) {
    if (child.type === 'file') {
      if (detectLanguage(child.path)) total += 1;
    } else {
      total += countDescendantSourceFiles(child);
    }
  }
  return total;
}

function countAllFiles(roots: readonly ProjectRoot[]): number {
  return roots.reduce((count, root) => count + countProjectNodes(root, 'file'), 0);
}

function countAllDirectories(roots: readonly ProjectRoot[]): number {
  return roots.reduce((count, root) => count + countProjectNodes(root, 'directory'), 0);
}

function countProjectNodes(node: ProjectNode, type: ProjectNode['type']): number {
  let count = node.type === type ? 1 : 0;
  if (node.type === 'directory') {
    for (const child of node.children ?? []) {
      count += countProjectNodes(child, type);
    }
  }
  return count;
}
