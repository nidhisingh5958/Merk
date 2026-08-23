import { describe, expect, it } from 'vitest';
import { computeHotspots } from '../hotspots';
import { computeCoupling } from '../coupling';
import { depEdge, depNode } from './fixtures';

describe('computeHotspots — incoming-degree outlier', () => {
  it('scores a node with statistically outlying incoming degree and explains why', () => {
    const nodes = ['hub', 'a', 'b', 'c', 'd'].map((id) => depNode(id, `${id}.ts`));
    const edges = ['a', 'b', 'c', 'd'].map((id) => depEdge(id, 'hub'));
    const coupling = computeCoupling(nodes, edges);

    const hotspots = computeHotspots(coupling, new Set(), new Set());
    expect(hotspots).toHaveLength(1);
    expect(hotspots[0].nodeId).toBe('hub');
    expect(hotspots[0].score).toBe(30);
    expect(hotspots[0].reasons).toEqual(['high-incoming-dependencies']);
    expect(hotspots[0].incomingDegree).toBe(4);
  });

  it('excludes non-outlier nodes from the result entirely (score 0)', () => {
    const nodes = ['hub', 'a', 'b', 'c', 'd'].map((id) => depNode(id, `${id}.ts`));
    const edges = ['a', 'b', 'c', 'd'].map((id) => depEdge(id, 'hub'));
    const coupling = computeCoupling(nodes, edges);
    const hotspots = computeHotspots(coupling, new Set(), new Set());
    expect(hotspots.map((h) => h.nodeId)).not.toContain('a');
  });
});

describe('computeHotspots — cycle participation and boundary violations', () => {
  it('awards cycle-participation points independent of degree', () => {
    const nodes = [depNode('x', 'x.ts'), depNode('y', 'y.ts')];
    const edges = [depEdge('x', 'y'), depEdge('y', 'x')];
    const coupling = computeCoupling(nodes, edges);
    const hotspots = computeHotspots(coupling, new Set(['x', 'y']), new Set());
    expect(hotspots.every((h) => h.cycleParticipation)).toBe(true);
    expect(hotspots.every((h) => h.reasons.includes('cycle-participation'))).toBe(true);
  });

  it('awards boundary-violation points and combines with other signals to reach "high"', () => {
    // Same hub shape as above (incoming outlier = +30), plus cycle (+25)
    // plus boundary violation (+30) = 85, which is a "high" hotspot.
    const nodes = ['hub', 'a', 'b', 'c', 'd'].map((id) => depNode(id, `${id}.ts`));
    const edges = ['a', 'b', 'c', 'd'].map((id) => depEdge(id, 'hub'));
    const coupling = computeCoupling(nodes, edges);
    const hotspots = computeHotspots(coupling, new Set(['hub']), new Set(['hub']));
    const hub = hotspots.find((h) => h.nodeId === 'hub')!;
    expect(hub.score).toBe(85);
    expect(hub.level).toBe('high');
    expect(hub.reasons).toEqual(
      expect.arrayContaining([
        'high-incoming-dependencies',
        'cycle-participation',
        'architecture-boundary-violation',
      ]),
    );
  });
});

describe('computeHotspots — sorting and bounding', () => {
  it('sorts hotspots by score descending', () => {
    const nodes = ['hub', 'a', 'b', 'c', 'd', 'lonelyCycle1', 'lonelyCycle2'].map((id) =>
      depNode(id, `${id}.ts`),
    );
    const edges = ['a', 'b', 'c', 'd'].map((id) => depEdge(id, 'hub'));
    const coupling = computeCoupling(nodes, edges);
    const hotspots = computeHotspots(
      coupling,
      new Set(['lonelyCycle1', 'lonelyCycle2']),
      new Set(),
    );
    for (let i = 1; i < hotspots.length; i++) {
      expect(hotspots[i - 1].score).toBeGreaterThanOrEqual(hotspots[i].score);
    }
  });

  it('returns an empty list when nothing scores above zero', () => {
    const nodes = [depNode('a', 'a.ts'), depNode('b', 'b.ts')];
    const edges = [depEdge('a', 'b')];
    const coupling = computeCoupling(nodes, edges);
    expect(computeHotspots(coupling, new Set(), new Set())).toEqual([]);
  });
});
