import { describe, expect, it } from 'vitest';
import { classifyCouplingLevel, computeCoupling, meanAndStdDev } from '../coupling';
import { depEdge, depNode } from './fixtures';

describe('computeCoupling', () => {
  it('computes incoming, outgoing, and total degree per node', () => {
    // hub <- a, hub <- b, hub -> c
    const nodes = [
      depNode('hub', 'hub.ts'),
      depNode('a', 'a.ts'),
      depNode('b', 'b.ts'),
      depNode('c', 'c.ts'),
    ];
    const edges = [depEdge('a', 'hub'), depEdge('b', 'hub'), depEdge('hub', 'c')];
    const coupling = computeCoupling(nodes, edges);
    const hub = coupling.find((c) => c.nodeId === 'hub')!;
    expect(hub.incomingDegree).toBe(2);
    expect(hub.outgoingDegree).toBe(1);
    expect(hub.totalDegree).toBe(3);

    const a = coupling.find((c) => c.nodeId === 'a')!;
    expect(a.incomingDegree).toBe(0);
    expect(a.outgoingDegree).toBe(1);
    expect(a.totalDegree).toBe(1);
  });

  it('gives every node zero degree when there are no edges', () => {
    const nodes = [depNode('a', 'a.ts'), depNode('b', 'b.ts')];
    const coupling = computeCoupling(nodes, []);
    expect(coupling.every((c) => c.totalDegree === 0)).toBe(true);
  });

  it('only counts a degree for the endpoint that is actually a known node', () => {
    // In a real DependencyGraph this never happens (an edge only exists
    // between two already-parsed nodes — an unresolved import becomes an
    // UnresolvedDependency, never a dangling edge) — this defends against
    // a caller passing an already-filtered node list (e.g. HealthAnalyzer's
    // scopeToRoot) alongside edges that still reference the other side.
    const nodes = [depNode('a', 'a.ts')];
    const edges = [depEdge('a', 'outside'), depEdge('outside', 'a')];
    const coupling = computeCoupling(nodes, edges);
    expect(coupling[0].outgoingDegree).toBe(1); // a -> outside: a's own outgoing side is known
    expect(coupling[0].incomingDegree).toBe(1); // outside -> a: a's own incoming side is known
  });
});

describe('classifyCouplingLevel', () => {
  it('classifies everything as low when every node has the same degree (stdDev 0)', () => {
    expect(classifyCouplingLevel(5, 5, 0)).toBe('low');
  });

  it('classifies a degree more than one stdDev above the mean as high', () => {
    expect(classifyCouplingLevel(10, 3, 2)).toBe('high'); // 10 > 3+2
  });

  it('classifies a degree above the mean but within one stdDev as medium', () => {
    expect(classifyCouplingLevel(4, 3, 2)).toBe('medium'); // 4 > 3, but not > 5
  });

  it('classifies a degree at or below the mean as low', () => {
    expect(classifyCouplingLevel(3, 3, 2)).toBe('low');
    expect(classifyCouplingLevel(1, 3, 2)).toBe('low');
  });
});

describe('meanAndStdDev', () => {
  it('returns zero for an empty array', () => {
    expect(meanAndStdDev([])).toEqual({ mean: 0, stdDev: 0 });
  });

  it('computes the population mean and standard deviation', () => {
    const { mean, stdDev } = meanAndStdDev([2, 4, 4, 4, 5, 5, 7, 9]);
    expect(mean).toBe(5);
    expect(stdDev).toBeCloseTo(2, 5);
  });
});
