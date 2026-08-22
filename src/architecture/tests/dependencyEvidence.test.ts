import { describe, expect, it } from 'vitest';
import {
  computeLayerEdges,
  findBoundaryViolations,
  findLayerCycles,
  mapNodesToLayers,
  scoreDependencyDirection,
} from '../dependencyEvidence';
import type { Layer } from '../types';
import { depEdge, depNode } from './fixtures';

const presentationLayer: Layer = {
  name: 'Presentation',
  role: 'presentation',
  paths: ['lib/presentation'],
  nodeIds: ['p1'],
};
const domainLayer: Layer = {
  name: 'Domain',
  role: 'domain',
  paths: ['lib/domain'],
  nodeIds: ['d1'],
};
const dataLayer: Layer = { name: 'Data', role: 'data', paths: ['lib/data'], nodeIds: ['a1'] };
const layers = [presentationLayer, domainLayer, dataLayer];
const order = ['presentation', 'domain', 'data'] as const;

describe('mapNodesToLayers', () => {
  it('inverts Layer[] into a nodeId -> role lookup', () => {
    const map = mapNodesToLayers(layers);
    expect(map.get('p1')).toBe('presentation');
    expect(map.get('d1')).toBe('domain');
    expect(map.get('a1')).toBe('data');
    expect(map.has('unknown')).toBe(false);
  });
});

describe('computeLayerEdges', () => {
  it('keeps only edges whose endpoints both fall inside a known layer', () => {
    const nodesById = new Map([
      ['p1', depNode('p1', 'lib/presentation/p.ts')],
      ['d1', depNode('d1', 'lib/domain/d.ts')],
      ['outside', depNode('outside', 'lib/outside.ts')],
    ]);
    const nodeToLayer = mapNodesToLayers(layers);
    const edges = [depEdge('p1', 'd1'), depEdge('p1', 'outside')];
    const layerEdges = computeLayerEdges(edges, nodesById, nodeToLayer);
    expect(layerEdges).toHaveLength(1);
    expect(layerEdges[0]).toMatchObject({ sourceRole: 'presentation', targetRole: 'domain' });
  });
});

describe('scoreDependencyDirection', () => {
  it('counts a direct one-step-inward edge as matching', () => {
    const layerEdges = [
      {
        sourceRole: 'presentation',
        targetRole: 'domain',
        sourcePath: '',
        targetPath: '',
        sourceNodeId: '',
        targetNodeId: '',
      },
    ] as const;
    const result = scoreDependencyDirection([...layerEdges], [...order]);
    expect(result).toEqual({ matchingCount: 1, violatingCount: 0, totalRelevant: 1 });
  });

  it('counts a skip-ahead edge (presentation -> data) as a violation', () => {
    const layerEdges = [
      {
        sourceRole: 'presentation',
        targetRole: 'data',
        sourcePath: '',
        targetPath: '',
        sourceNodeId: '',
        targetNodeId: '',
      },
    ] as const;
    const result = scoreDependencyDirection([...layerEdges], [...order]);
    expect(result).toEqual({ matchingCount: 0, violatingCount: 1, totalRelevant: 1 });
  });

  it('counts a backward edge (data -> presentation) as a violation', () => {
    const layerEdges = [
      {
        sourceRole: 'data',
        targetRole: 'presentation',
        sourcePath: '',
        targetPath: '',
        sourceNodeId: '',
        targetNodeId: '',
      },
    ] as const;
    const result = scoreDependencyDirection([...layerEdges], [...order]);
    expect(result.violatingCount).toBe(1);
  });

  it('ignores same-layer edges entirely', () => {
    const layerEdges = [
      {
        sourceRole: 'domain',
        targetRole: 'domain',
        sourcePath: '',
        targetPath: '',
        sourceNodeId: '',
        targetNodeId: '',
      },
    ] as const;
    expect(scoreDependencyDirection([...layerEdges], [...order]).totalRelevant).toBe(0);
  });

  it('returns all-zero when the pattern has no defined order', () => {
    expect(scoreDependencyDirection([], undefined)).toEqual({
      matchingCount: 0,
      violatingCount: 0,
      totalRelevant: 0,
    });
  });
});

describe('findBoundaryViolations', () => {
  it('reports a "potential boundary violation" for a presentation -> data skip', () => {
    const layerEdges = [
      {
        sourceRole: 'presentation' as const,
        targetRole: 'data' as const,
        sourcePath: 'lib/presentation/login.dart',
        targetPath: 'lib/data/api_client.dart',
        sourceNodeId: 'p1',
        targetNodeId: 'a1',
      },
    ];
    const warnings = findBoundaryViolations(layerEdges, [...order]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].type).toBe('boundary-violation');
    expect(warnings[0].message).toContain('Potential architectural boundary violation');
    expect(warnings[0].message).toContain('presentation');
    expect(warnings[0].message).toContain(
      'lib/presentation/login.dart -> lib/data/api_client.dart',
    );
  });

  it('does not flag expected one-step edges', () => {
    const layerEdges = [
      {
        sourceRole: 'presentation' as const,
        targetRole: 'domain' as const,
        sourcePath: '',
        targetPath: '',
        sourceNodeId: '',
        targetNodeId: '',
      },
    ];
    expect(findBoundaryViolations(layerEdges, [...order])).toEqual([]);
  });

  it('returns nothing for patterns without a defined order', () => {
    expect(findBoundaryViolations([], undefined)).toEqual([]);
  });
});

describe('findLayerCycles', () => {
  it('detects a 3-layer cycle (presentation -> domain -> data -> presentation)', () => {
    const layerEdges = [
      {
        sourceRole: 'presentation' as const,
        targetRole: 'domain' as const,
        sourcePath: '',
        targetPath: '',
        sourceNodeId: '',
        targetNodeId: '',
      },
      {
        sourceRole: 'domain' as const,
        targetRole: 'data' as const,
        sourcePath: '',
        targetPath: '',
        sourceNodeId: '',
        targetNodeId: '',
      },
      {
        sourceRole: 'data' as const,
        targetRole: 'presentation' as const,
        sourcePath: '',
        targetPath: '',
        sourceNodeId: '',
        targetNodeId: '',
      },
    ];
    const cycles = findLayerCycles(layerEdges);
    expect(cycles).toHaveLength(1);
    expect(cycles[0].sort()).toEqual(['data', 'domain', 'presentation']);
  });

  it('reports no cycle for a clean linear chain', () => {
    const layerEdges = [
      {
        sourceRole: 'presentation' as const,
        targetRole: 'domain' as const,
        sourcePath: '',
        targetPath: '',
        sourceNodeId: '',
        targetNodeId: '',
      },
      {
        sourceRole: 'domain' as const,
        targetRole: 'data' as const,
        sourcePath: '',
        targetPath: '',
        sourceNodeId: '',
        targetNodeId: '',
      },
    ];
    expect(findLayerCycles(layerEdges)).toEqual([]);
  });

  it('ignores self-referential edges (not a real cycle)', () => {
    const layerEdges = [
      {
        sourceRole: 'domain' as const,
        targetRole: 'domain' as const,
        sourcePath: '',
        targetPath: '',
        sourceNodeId: '',
        targetNodeId: '',
      },
    ];
    expect(findLayerCycles(layerEdges)).toEqual([]);
  });
});
