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

  it('caps the result at MAX_HOTSPOTS (20), keeping the highest-scoring entries', () => {
    // 22 separate two-node cycles (44 nodes), every one tied at score 25
    // (cycle participation only — identical in/out degree means neither
    // is a statistical outlier), plus one additional node that is both a
    // cycle participant and a boundary violation (score 55). More than 20
    // nodes score above zero, so the cap and the sort-before-slice both
    // have to hold for `special` to survive into the result.
    const cycleNodeIds = new Set<string>();
    const nodes = [];
    const edges = [];
    for (let i = 0; i < 22; i++) {
      const x = `x${i}`;
      const y = `y${i}`;
      nodes.push(depNode(x, `${x}.ts`), depNode(y, `${y}.ts`));
      edges.push(depEdge(x, y), depEdge(y, x));
      cycleNodeIds.add(x);
      cycleNodeIds.add(y);
    }
    nodes.push(depNode('special', 'special.ts'), depNode('specialPartner', 'specialPartner.ts'));
    edges.push(depEdge('special', 'specialPartner'), depEdge('specialPartner', 'special'));
    cycleNodeIds.add('special');
    cycleNodeIds.add('specialPartner');

    const coupling = computeCoupling(nodes, edges);
    const hotspots = computeHotspots(coupling, cycleNodeIds, new Set(['special']));

    expect(hotspots).toHaveLength(20);
    expect(hotspots.find((h) => h.nodeId === 'special')?.score).toBe(55);
    for (let i = 1; i < hotspots.length; i++) {
      expect(hotspots[i - 1].score).toBeGreaterThanOrEqual(hotspots[i].score);
    }
  });
});
