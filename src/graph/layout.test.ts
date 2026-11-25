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

const RADIAL_OPTIONS = { levelSpacing: 100 };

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
