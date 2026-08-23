import { describe, expect, it } from 'vitest';
import { buildCleanArchitectureAnalysis } from '../../health/tests/fixtures';
import { buildHubAndCycleProject } from '../../health/tests/fixtures';
import { buildProjectOverview } from '../overviewBuilder';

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
});
