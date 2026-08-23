import { describe, expect, it } from 'vitest';
import { analyzeHealth } from '../HealthAnalyzer';
import {
  buildCleanArchitectureAnalysis,
  buildHubAndCycleProject,
  depEdge,
  depNode,
  emptyDependencyGraph,
  ROOT_ID,
} from './fixtures';

describe('analyzeHealth — integration over real ProjectNode + DependencyGraph shapes', () => {
  const { root, graph } = buildHubAndCycleProject();
  const architectureAnalysis = buildCleanArchitectureAnalysis();
  const health = analyzeHealth(root, graph, architectureAnalysis);

  it('is a pure, synchronous function — no filesystem access, no promise', () => {
    expect(health).not.toBeInstanceOf(Promise);
    // Same inputs -> same output, aside from the generatedAt timestamp.
    const repeated = analyzeHealth(root, graph, architectureAnalysis);
    expect({ ...repeated, generatedAt: undefined }).toEqual({ ...health, generatedAt: undefined });
  });

  it('assembles metrics from the real tree and dependency graph', () => {
    expect(health.metrics.totalSourceFiles).toBe(10);
    expect(health.metrics.totalDependencyEdges).toBe(7);
    expect(health.metrics.circularDependencyCount).toBe(1);
  });

  it('identifies AuthService as the top hotspot', () => {
    expect(health.hotspots[0].path).toBe('src/services/AuthService.ts');
    expect(health.hotspots[0].reasons).toContain('high-incoming-dependencies');
  });

  it('finds the genuinely isolated file but exempts the entry-point-shaped one', () => {
    expect(health.isolatedFiles.map((f) => f.path)).toEqual(['src/utils/Orphan.ts']);
  });

  it('summarizes the CacheA/CacheB cycle', () => {
    expect(health.cycles.cycleCount).toBe(1);
    expect([...health.cycles.cycles[0].paths].sort()).toEqual([
      'src/cache/CacheA.ts',
      'src/cache/CacheB.ts',
    ]);
  });

  it('computes architecture health from the supplied analysis', () => {
    expect(health.architectureHealth).toBeDefined();
    expect(health.architectureHealth!.directionScore).toBe(80);
  });

  it('produces a structural health score reflecting the documented penalties', () => {
    // 1 cycle (-5), 1 high-coupling file [AuthService] (-2), 0 architecture
    // warnings in this fixture (-0), 1 isolated file (-1) = 92.
    expect(health.structuralHealth.score).toBe(92);
  });

  it('produces recommendations that reference real node ids', () => {
    expect(health.recommendations.length).toBeGreaterThan(0);
    const cycleRecommendation = health.recommendations.find((r) =>
      r.message.includes('circular dependency'),
    );
    expect(cycleRecommendation).toBeDefined();
    expect(cycleRecommendation!.relatedNodeIds.length).toBe(2);
    const isolatedRecommendation = health.recommendations.find((r) =>
      r.message.includes('potentially isolated'),
    );
    expect(isolatedRecommendation).toBeDefined();
  });

  it('works with no architecture analysis at all', () => {
    const withoutArchitecture = analyzeHealth(root, graph, undefined);
    expect(withoutArchitecture.architectureHealth).toBeUndefined();
    expect(withoutArchitecture.metrics.totalSourceFiles).toBe(10);
  });

  it('works with no dependency graph at all (structure-only)', () => {
    const withoutGraph = analyzeHealth(root, undefined, undefined);
    expect(withoutGraph.metrics.totalSourceFiles).toBe(0);
    expect(withoutGraph.hotspots).toEqual([]);
    expect(withoutGraph.isolatedFiles).toEqual([]);
    expect(withoutGraph.structuralHealth.score).toBe(100);
  });
});

describe('analyzeHealth — multi-root independence', () => {
  it('never mixes another root’s files into this root’s health analysis', () => {
    const { root, graph } = buildHubAndCycleProject();
    const otherRootId = 'other-root';
    const otherNode = depNode(`${otherRootId}:only.ts`, 'only.ts');
    const combinedGraph = {
      ...graph,
      nodes: [...graph.nodes, otherNode],
      edges: [...graph.edges, depEdge(`${otherRootId}:only.ts`, `${ROOT_ID}:index.ts`)],
    };
    const health = analyzeHealth(root, combinedGraph, undefined);
    expect(health.metrics.totalSourceFiles).toBe(10); // unchanged by the other root's node
    expect(health.coupling.some((c) => c.nodeId === otherNode.id)).toBe(false);
  });
});

describe('analyzeHealth — incremental-update compatibility', () => {
  it('reflects a changed dependency graph on the next call without any special reset', () => {
    const { root, graph } = buildHubAndCycleProject();
    const before = analyzeHealth(root, graph, undefined);
    expect(before.metrics.circularDependencyCount).toBe(1);

    // Simulate an incremental update that broke the cycle (e.g. CacheB no
    // longer imports CacheA) — exactly the kind of graph
    // IncrementalAnalyzer would hand GraphViewPanel after one file change.
    const updatedGraph = {
      ...graph,
      edges: graph.edges.filter(
        (e) => !(e.source.includes('CacheB') && e.target.includes('CacheA')),
      ),
      cycles: [],
    };
    const after = analyzeHealth(root, updatedGraph, undefined);
    expect(after.metrics.circularDependencyCount).toBe(0);
    expect(after.cycles.cycleCount).toBe(0);
  });

  it('handles an empty dependency graph without throwing', () => {
    const { root } = buildHubAndCycleProject();
    expect(() => analyzeHealth(root, emptyDependencyGraph(), undefined)).not.toThrow();
  });
});
