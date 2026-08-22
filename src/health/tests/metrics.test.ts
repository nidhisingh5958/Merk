import { describe, expect, it } from 'vitest';
import { computeMetrics } from '../metrics';
import { computeCoupling } from '../coupling';
import { buildHubAndCycleProject } from './fixtures';

describe('computeMetrics', () => {
  const { root, graph } = buildHubAndCycleProject();
  const coupling = computeCoupling(graph.nodes, graph.edges);
  const metrics = computeMetrics(
    root,
    { nodes: graph.nodes, edges: graph.edges, unresolvedCount: 0 },
    graph.cycles,
    coupling,
    2, // orphan count supplied by the caller in real usage
  );

  it('counts files and directories from the scanned tree', () => {
    // index.ts, AuthService.ts, ApiClient.ts, 4 screens, CacheA/B.ts, Orphan.ts
    expect(metrics.totalFiles).toBe(10);
    // The root itself, src, services, screens, cache, utils — matches
    // WorkspaceScanner's own ScanStats.directoryCount convention, which
    // also counts the root (see scanRoot()'s `stats.directoryCount++`).
    expect(metrics.totalDirectories).toBe(6);
  });

  it('counts source files and dependency edges from the dependency graph', () => {
    expect(metrics.totalSourceFiles).toBe(10);
    expect(metrics.totalDependencyEdges).toBe(7);
    expect(metrics.resolvedDependencies).toBe(7);
  });

  it('reuses the cycle count from the already-computed DependencyGraph.cycles', () => {
    expect(metrics.circularDependencyCount).toBe(1);
  });

  it('computes connected components (weakly-connected, via reused graph/navigation logic)', () => {
    // {consumers+authService+apiClient} one component, {cacheA,cacheB} another,
    // index.ts and Orphan.ts are each their own singleton component.
    expect(metrics.connectedComponentCount).toBe(4);
  });

  it('reports the orphan count exactly as supplied', () => {
    expect(metrics.orphanFileCount).toBe(2);
  });

  it('computes average dependencies per file as edges / source files', () => {
    expect(metrics.averageDependenciesPerFile).toBeCloseTo(7 / 10);
  });

  it('computes max dependency depth from zero-incoming "root" files outward', () => {
    // Each consumer (incoming=0) -> AuthService -> ApiClient: depth 2.
    // The cache cycle has no zero-incoming node (both have incoming=1), so
    // it never becomes a starting point.
    expect(metrics.maxDependencyDepth).toBe(2);
  });

  it('returns all-zero dependency metrics when there is no dependency graph', () => {
    const noGraphMetrics = computeMetrics(root, undefined, [], [], 0);
    expect(noGraphMetrics.totalSourceFiles).toBe(0);
    expect(noGraphMetrics.totalDependencyEdges).toBe(0);
    expect(noGraphMetrics.connectedComponentCount).toBe(0);
    expect(noGraphMetrics.maxDependencyDepth).toBe(0);
    expect(noGraphMetrics.averageDependenciesPerFile).toBe(0);
    // Structural counts from the tree are unaffected by a missing graph.
    expect(noGraphMetrics.totalFiles).toBe(10);
  });
});
