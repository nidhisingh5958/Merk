import { describe, expect, it } from 'vitest';
import type { GraphData, GraphNodeData } from './types';
import { computeRadialTreeLayout, computeTreeLayout } from './layout';

function node(id: string, parentId: string | null, depth: number): GraphNodeData {
  return {
    id,
    label: id,
    type: depth === 0 ? 'directory' : 'file',
    path: id,
    parentId,
    depth,
    metadata: {},
  };
}

const LAYOUT_OPTIONS = { nodeWidth: 100, nodeHeight: 50, siblingSpacing: 20, levelSpacing: 30 };
const DX = 120; // nodeWidth + siblingSpacing
const DY = 80; // nodeHeight + levelSpacing

describe('computeTreeLayout — coverage', () => {
  it('returns an empty map for an empty graph without throwing', () => {
    const graph: GraphData = { nodes: [], edges: [] };
    expect(computeTreeLayout(graph).size).toBe(0);
  });

  it('gives every node in the graph a position — none missing', () => {
    const graph: GraphData = {
      nodes: [
        node('root', null, 0),
        node('a', 'root', 1),
        node('b', 'root', 1),
        node('a/1', 'a', 2),
      ],
      edges: [],
    };

    const positions = computeTreeLayout(graph, LAYOUT_OPTIONS);

    expect(positions.size).toBe(graph.nodes.length);
    for (const n of graph.nodes) {
      expect(positions.has(n.id)).toBe(true);
    }
  });
});

describe('computeTreeLayout — vertical (depth) placement', () => {
  it('places the root at y=0 and each depth level exactly `nodeHeight + levelSpacing` further down', () => {
    const graph: GraphData = {
      nodes: [node('root', null, 0), node('child', 'root', 1), node('grandchild', 'child', 2)],
      edges: [],
    };

    const positions = computeTreeLayout(graph, LAYOUT_OPTIONS);

    expect(positions.get('root')!.y).toBe(0);
    expect(positions.get('child')!.y).toBe(DY);
    expect(positions.get('grandchild')!.y).toBe(2 * DY);
  });
});

describe('computeTreeLayout — sibling spacing', () => {
  it('spaces leaf siblings exactly `nodeWidth + siblingSpacing` apart, in input order', () => {
    const graph: GraphData = {
      nodes: [
        node('root', null, 0),
        node('a', 'root', 1),
        node('b', 'root', 1),
        node('c', 'root', 1),
      ],
      edges: [],
    };

    const positions = computeTreeLayout(graph, LAYOUT_OPTIONS);
    const xs = ['a', 'b', 'c'].map((id) => positions.get(id)!.x);

    expect(xs[1] - xs[0]).toBeCloseTo(DX);
    expect(xs[2] - xs[1]).toBeCloseTo(DX);
    // Root is centered over its children.
    expect(positions.get('root')!.x).toBeCloseTo((xs[0] + xs[2]) / 2);
  });
});

describe('computeTreeLayout — determinism', () => {
  it('produces identical positions for structurally identical input across separate calls', () => {
    const buildGraph = (): GraphData => ({
      nodes: [
        node('root', null, 0),
        node('a', 'root', 1),
        node('b', 'root', 1),
        node('a/1', 'a', 2),
        node('a/2', 'a', 2),
      ],
      edges: [],
    });

    const first = computeTreeLayout(buildGraph(), LAYOUT_OPTIONS);
    const second = computeTreeLayout(buildGraph(), LAYOUT_OPTIONS);

    expect(Object.fromEntries(first)).toEqual(Object.fromEntries(second));
  });
});

describe('computeTreeLayout — multi-root workspaces', () => {
  it('lays out independent root trees without overlapping, and loses no nodes across roots', () => {
    const graph: GraphData = {
      nodes: [
        node('root-a', null, 0),
        node('root-a/x', 'root-a', 1),
        node('root-b', null, 0),
        node('root-b/y', 'root-b', 1),
      ],
      edges: [],
    };

    const positions = computeTreeLayout(graph, LAYOUT_OPTIONS);

    expect(positions.size).toBe(4);
    expect(positions.get('root-a')!.x).not.toBe(positions.get('root-b')!.x);
    // Both roots sit on the same depth row.
    expect(positions.get('root-a')!.y).toBe(positions.get('root-b')!.y);
  });
});

// A negligible nodeWidth/siblingSpacing keeps these fixtures' small sibling
// counts well under minLevelSpacing's required radius, so depth placement
// is exactly `depth * minLevelSpacing` — the ring-circumference-scaling
// behavior itself gets its own dedicated tests further down.
const RADIAL_OPTIONS = { minLevelSpacing: 100, nodeWidth: 1, siblingSpacing: 1 };

function radiusOf(position: { x: number; y: number }, origin = { x: 0, y: 0 }): number {
  return Math.hypot(position.x - origin.x, position.y - origin.y);
}

describe('computeRadialTreeLayout — coverage', () => {
  it('returns an empty map for an empty graph without throwing', () => {
    const graph: GraphData = { nodes: [], edges: [] };
    expect(computeRadialTreeLayout(graph).size).toBe(0);
  });

  it('gives every node in the graph a position — none missing', () => {
    const graph: GraphData = {
      nodes: [
        node('root', null, 0),
        node('a', 'root', 1),
        node('b', 'root', 1),
        node('a/1', 'a', 2),
      ],
      edges: [],
    };

    const positions = computeRadialTreeLayout(graph, RADIAL_OPTIONS);

    expect(positions.size).toBe(graph.nodes.length);
    for (const n of graph.nodes) {
      expect(positions.has(n.id)).toBe(true);
    }
  });
});

describe('computeRadialTreeLayout — radial (depth) placement', () => {
  it('places the root at the circle’s center and each depth level exactly `levelSpacing` further out', () => {
    const graph: GraphData = {
      nodes: [node('root', null, 0), node('child', 'root', 1), node('grandchild', 'child', 2)],
      edges: [],
    };

    const positions = computeRadialTreeLayout(graph, RADIAL_OPTIONS);

    expect(positions.get('root')).toEqual({ x: 0, y: 0 });
    expect(radiusOf(positions.get('child')!)).toBeCloseTo(100);
    expect(radiusOf(positions.get('grandchild')!)).toBeCloseTo(200);
  });

  it('spreads siblings around the circle rather than stacking them at the same point', () => {
    const graph: GraphData = {
      nodes: [
        node('root', null, 0),
        node('a', 'root', 1),
        node('b', 'root', 1),
        node('c', 'root', 1),
      ],
      edges: [],
    };

    const positions = computeRadialTreeLayout(graph, RADIAL_OPTIONS);
    const [a, b, c] = ['a', 'b', 'c'].map((id) => positions.get(id)!);

    // All on the same ring...
    for (const p of [a, b, c]) {
      expect(radiusOf(p)).toBeCloseTo(100);
    }
    // ...but not all at the same angle.
    expect(a).not.toEqual(b);
    expect(b).not.toEqual(c);
  });
});

describe('computeRadialTreeLayout — determinism', () => {
  it('produces identical positions for structurally identical input across separate calls', () => {
    const buildGraph = (): GraphData => ({
      nodes: [
        node('root', null, 0),
        node('a', 'root', 1),
        node('b', 'root', 1),
        node('a/1', 'a', 2),
        node('a/2', 'a', 2),
      ],
      edges: [],
    });

    const first = computeRadialTreeLayout(buildGraph(), RADIAL_OPTIONS);
    const second = computeRadialTreeLayout(buildGraph(), RADIAL_OPTIONS);

    expect(Object.fromEntries(first)).toEqual(Object.fromEntries(second));
  });
});

describe('computeRadialTreeLayout — multi-root workspaces', () => {
  it('gives each root its own non-overlapping circle, centered on its own origin', () => {
    const graph: GraphData = {
      nodes: [
        node('root-a', null, 0),
        node('root-a/x', 'root-a', 1),
        node('root-b', null, 0),
        node('root-b/y', 'root-b', 1),
      ],
      edges: [],
    };

    const positions = computeRadialTreeLayout(graph, RADIAL_OPTIONS);

    expect(positions.size).toBe(4);
    const rootA = positions.get('root-a')!;
    const rootB = positions.get('root-b')!;
    expect(rootA.x).not.toBe(rootB.x);
    // Each child still sits exactly one ring out from its *own* root center.
    expect(radiusOf(positions.get('root-a/x')!, rootA)).toBeCloseTo(100);
    expect(radiusOf(positions.get('root-b/y')!, rootB)).toBeCloseTo(100);
  });
});

describe('computeRadialTreeLayout — ring circumference scales with sibling count', () => {
  it('gives a ring with many siblings a larger radius than minLevelSpacing alone would produce', () => {
    // 20 real-sized (180px) siblings is exactly the shape that overlapped
    // catastrophically before this was fixed: a fixed depth*levelSpacing
    // radius has no notion of how many ~180px-wide cards must share one
    // ring's circumference.
    const siblingIds = Array.from({ length: 20 }, (_, i) => `child-${i}`);
    const graph: GraphData = {
      nodes: [node('root', null, 0), ...siblingIds.map((id) => node(id, 'root', 1))],
      edges: [],
    };

    const opts = { minLevelSpacing: 100, nodeWidth: 180, siblingSpacing: 32 };
    const positions = computeRadialTreeLayout(graph, opts);
    const radius = radiusOf(positions.get(siblingIds[0])!);

    const expectedRadius = (siblingIds.length * (opts.nodeWidth + opts.siblingSpacing)) / (2 * Math.PI);
    expect(radius).toBeCloseTo(expectedRadius);
    expect(radius).toBeGreaterThan(opts.minLevelSpacing);

    // Every sibling card now has at least nodeWidth + siblingSpacing of
    // arc length available on its ring — the actual anti-overlap guarantee.
    const circumference = 2 * Math.PI * radius;
    expect(circumference / siblingIds.length).toBeGreaterThanOrEqual(opts.nodeWidth + opts.siblingSpacing - 0.01);
  });

  it('never lets a sparser deeper ring sit closer to center than the crowded ring inside it', () => {
    // depth 1 has 20 siblings (large required radius); depth 2 has just 1
    // child of the first depth-1 sibling (tiny required radius on its
    // own) — the deeper ring must still clear the crowded one outward,
    // not collapse to a smaller radius just because it's less crowded.
    const siblingIds = Array.from({ length: 20 }, (_, i) => `child-${i}`);
    const graph: GraphData = {
      nodes: [
        node('root', null, 0),
        ...siblingIds.map((id) => node(id, 'root', 1)),
        node('grandchild', 'child-0', 2),
      ],
      edges: [],
    };

    const opts = { minLevelSpacing: 100, nodeWidth: 180, siblingSpacing: 32 };
    const positions = computeRadialTreeLayout(graph, opts);

    const depth1Radius = radiusOf(positions.get(siblingIds[0])!);
    const depth2Radius = radiusOf(positions.get('grandchild')!);

    expect(depth2Radius).toBeGreaterThanOrEqual(depth1Radius + opts.minLevelSpacing - 0.01);
  });
});
