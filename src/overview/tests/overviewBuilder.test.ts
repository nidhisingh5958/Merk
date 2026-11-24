import { describe, expect, it } from 'vitest';
import {
  buildCleanArchitectureAnalysis,
  buildHubAndCycleProject,
  dirNode,
  fileNode,
  projectRoot,
} from '../../health/tests/fixtures';
import { buildProjectOverview } from '../overviewBuilder';

function emptyScanResult(root: ReturnType<typeof projectRoot>) {
  return {
    roots: [root],
    stats: { fileCount: 0, directoryCount: 0, symlinkCount: 0, errorCount: 0, durationMs: 0 },
    errors: [],
    scannedAt: new Date().toISOString(),
  };
}

describe('buildProjectOverview', () => {
  it('captures project identity, stats, and architecture summary', () => {
    const { root, graph } = buildHubAndCycleProject();
    const architecture = buildCleanArchitectureAnalysis({ rootId: root.id, rootName: root.name });
    const overview = buildProjectOverview({
      tree: {
        roots: [root],
        stats: { fileCount: 0, directoryCount: 0, symlinkCount: 0, errorCount: 0, durationMs: 0 },
        errors: [],
        scannedAt: new Date().toISOString(),
      },
      graph,
      architectureAnalysis: architecture,
      healthAnalysis: {
        rootId: root.id,
        rootName: root.name,
        metrics: {
          totalFiles: 10,
          totalDirectories: 6,
          totalSourceFiles: 10,
          totalDependencyEdges: 7,
          resolvedDependencies: 7,
          unresolvedDependencies: 0,
          circularDependencyCount: 1,
          connectedComponentCount: 2,
          orphanFileCount: 1,
          maxDependencyDepth: 2,
          averageDependenciesPerFile: 1.2,
        },
        coupling: [],
        hotspots: [],
        isolatedFiles: [{ nodeId: 'root:src/utils/Orphan.ts', path: 'src/utils/Orphan.ts' }],
        cycles: {
          cycleCount: 1,
          largestCycleSize: 2,
          filesInCycles: 2,
          cycleDensity: 0.2,
          cycles: [],
        },
        architectureHealth: {
          boundaryViolationCount: 0,
          layerCycleCount: 0,
          directionScore: 80,
          warnings: [],
        },
        structuralHealth: {
          score: 92,
          disclaimer: 'Heuristic based on project structure and dependency relationships.',
          breakdown: [],
        },
        recommendations: [],
        generatedAt: new Date().toISOString(),
      },
    });

    expect(overview.projectName).toBe('demo-app');
    expect(overview.framework).toBe('React');
    expect(overview.architecture).toBe('Clean Architecture');
    expect(overview.stats.files).toBeGreaterThanOrEqual(10);
    expect(overview.cycles.count).toBe(1);
    expect(overview.warnings.count).toBe(0);
  });

  it('lists likely entry points and highly connected modules', () => {
    const { root, graph } = buildHubAndCycleProject();
    const architecture = buildCleanArchitectureAnalysis({
      rootId: root.id,
      rootName: root.name,
      framework: 'react',
    });
    const overview = buildProjectOverview({
      tree: {
        roots: [root],
        stats: { fileCount: 0, directoryCount: 0, symlinkCount: 0, errorCount: 0, durationMs: 0 },
        errors: [],
        scannedAt: new Date().toISOString(),
      },
      graph,
      architectureAnalysis: architecture,
      healthAnalysis: {
        rootId: root.id,
        rootName: root.name,
        metrics: {
          totalFiles: 10,
          totalDirectories: 6,
          totalSourceFiles: 10,
          totalDependencyEdges: 7,
          resolvedDependencies: 7,
          unresolvedDependencies: 0,
          circularDependencyCount: 1,
          connectedComponentCount: 2,
          orphanFileCount: 1,
          maxDependencyDepth: 2,
          averageDependenciesPerFile: 1.2,
        },
        coupling: [
          {
            nodeId: 'root:src/services/AuthService.ts',
            path: 'src/services/AuthService.ts',
            incomingDegree: 4,
            outgoingDegree: 1,
            totalDegree: 5,
            level: 'high',
          },
          {
            nodeId: 'root:src/services/ApiClient.ts',
            path: 'src/services/ApiClient.ts',
            incomingDegree: 1,
            outgoingDegree: 0,
            totalDegree: 1,
            level: 'low',
          },
        ],
        hotspots: [],
        isolatedFiles: [],
        cycles: {
          cycleCount: 1,
          largestCycleSize: 2,
          filesInCycles: 2,
          cycleDensity: 0.2,
          cycles: [],
        },
        architectureHealth: {
          boundaryViolationCount: 0,
          layerCycleCount: 0,
          directionScore: 80,
          warnings: [],
        },
        structuralHealth: {
          score: 92,
          disclaimer: 'Heuristic based on project structure and dependency relationships.',
          breakdown: [],
        },
        recommendations: [],
        generatedAt: new Date().toISOString(),
      },
    });

    expect(overview.entryPoints.some((entry) => entry.path.includes('index.ts'))).toBe(true);
    expect(overview.importantModules.some((module) => module.path.includes('AuthService'))).toBe(
      true,
    );
  });

  it('falls back to safe defaults when neither a dependency graph nor analyses are available yet', () => {
    // The realistic "just opened Overview" case: GraphViewPanel only
    // computes architecture/health analysis lazily, once the user visits
    // those tabs — so Overview must render sensibly from the scanned tree
    // alone, without ever having seen a DependencyGraph, ArchitectureAnalysis,
    // or HealthAnalysis.
    const { root } = buildHubAndCycleProject();
    const overview = buildProjectOverview({
      tree: {
        roots: [root],
        stats: { fileCount: 0, directoryCount: 0, symlinkCount: 0, errorCount: 0, durationMs: 0 },
        errors: [],
        scannedAt: new Date().toISOString(),
      },
      graph: undefined,
      architectureAnalysis: undefined,
      healthAnalysis: undefined,
    });

    expect(overview.architecture).toBe('Mixed / Unclear');
    expect(overview.framework).toBe('Unknown');
    expect(overview.architectureScore).toBeUndefined();
    expect(overview.architectureConfidence).toBeUndefined();
    expect(overview.healthScore).toBe(100);
    expect(overview.healthDisclaimer).toContain('Heuristic');
    expect(overview.cycles).toEqual({ count: 0, samples: [] });
    expect(overview.warnings).toEqual({
      count: 0,
      label: 'No architecture warnings detected',
      items: [],
    });
    expect(overview.recommendations).toEqual([]);
    expect(overview.importantModules).toEqual([]);
    // Stats, languages, project areas, and entry points are all derived
    // purely from the scanned tree, so they still populate correctly.
    expect(overview.stats.files).toBeGreaterThan(0);
    expect(overview.stats.sourceFiles).toBe(0);
    expect(overview.entryPoints.some((entry) => entry.path.includes('index.ts'))).toBe(true);
  });

  it("falls back to the dependency graph's own stats when health analysis hasn't been computed yet", () => {
    const { root, graph } = buildHubAndCycleProject();
    const overview = buildProjectOverview({
      tree: {
        roots: [root],
        stats: { fileCount: 0, directoryCount: 0, symlinkCount: 0, errorCount: 0, durationMs: 0 },
        errors: [],
        scannedAt: new Date().toISOString(),
      },
      graph,
      architectureAnalysis: undefined,
      healthAnalysis: undefined,
    });

    expect(overview.stats.sourceFiles).toBe(graph.nodes.length);
    expect(overview.stats.dependencyEdges).toBe(graph.edges.length);
    expect(overview.stats.cycles).toBe(graph.cycles.length);
    expect(overview.cycles.count).toBe(graph.cycles.length);
    // Important modules can still be derived from raw incoming-edge counts
    // on the graph alone, without a HealthAnalysis.coupling list.
    expect(overview.importantModules.some((module) => module.path.includes('AuthService'))).toBe(
      true,
    );
  });

  it('ranks project areas by recognized source file count, not raw file count', () => {
    // "data" has far more total files than "src", but none of them are
    // recognized source code (detectLanguage only knows ts/js/py/dart) —
    // exactly the data-dump-dominates-Project-Areas problem this guards
    // against. "src" must still rank first.
    const root = projectRoot([
      dirNode('root:data', 'data', 'data', [
        fileNode('root:data/a.parquet', 'a.parquet', 'data/a.parquet'),
        fileNode('root:data/b.parquet', 'b.parquet', 'data/b.parquet'),
        fileNode('root:data/c.csv', 'c.csv', 'data/c.csv'),
        fileNode('root:data/d.db', 'd.db', 'data/d.db'),
        fileNode('root:data/e.tif', 'e.tif', 'data/e.tif'),
      ]),
      dirNode('root:src', 'src', 'src', [
        fileNode('root:src/index.ts', 'index.ts', 'src/index.ts'),
        fileNode('root:src/app.ts', 'app.ts', 'src/app.ts'),
      ]),
    ]);

    const overview = buildProjectOverview({
      tree: emptyScanResult(root),
      graph: undefined,
      architectureAnalysis: undefined,
      healthAnalysis: undefined,
    });

    // "data" is filtered out entirely (zero recognized source files); the
    // project root itself also has 2 descendant source files (the ones
    // under src/) and legitimately ties with src, but "data" must never
    // appear despite being the largest directory by raw file count.
    expect(overview.projectAreas.map((a) => a.name)).not.toContain('data');
    expect(overview.projectAreas.find((a) => a.name === 'src')?.sourceFiles).toBe(2);
  });

  it('does not flag a vendored file that merely contains "main" in its name as a likely entry point', () => {
    const root = projectRoot([
      fileNode('root:main.py', 'main.py', 'main.py'),
      dirNode('root:vendor', 'vendor', 'vendor', [
        fileNode(
          'root:vendor/pydevd_frame_eval_main.py',
          'pydevd_frame_eval_main.py',
          'vendor/pydevd_frame_eval_main.py',
        ),
      ]),
    ]);

    const overview = buildProjectOverview({
      tree: emptyScanResult(root),
      graph: undefined,
      architectureAnalysis: undefined,
      healthAnalysis: undefined,
    });

    expect(overview.entryPoints.map((e) => e.path)).toEqual(['main.py']);
  });
});
