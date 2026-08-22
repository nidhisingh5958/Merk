import { describe, expect, it } from 'vitest';
import type { DependencyGraph, DependencyNode } from '../dependencies/types';
import { computeDependencyGraphLayout } from './dependencyLayout';

function node(id: string, language: DependencyNode['language'] = 'typescript'): DependencyNode {
  return { id, path: id, language, label: id };
}

function graphOf(nodes: DependencyNode[], edges: Array<[string, string]>): DependencyGraph {
  return {
    nodes,
    edges: edges.map(([source, target]) => ({
      id: `${source}->${target}`,
      source,
      target,
      importType: 'import',
      specifier: `./${target}`,
    })),
    unresolvedDependencies: [],
    cycles: [],
    stats: {
      filesAnalyzed: nodes.length,
      dependenciesFound: edges.length,
      resolvedDependencies: edges.length,
      unresolvedDependencies: 0,
      circularDependencyCount: 0,
    },
    analyzedAt: new Date(0).toISOString(),
  };
}

describe('computeDependencyGraphLayout', () => {
  it('returns an empty map for an empty graph without throwing', () => {
    expect(computeDependencyGraphLayout(graphOf([], [])).size).toBe(0);
  });

  it('gives every node a position — none missing', () => {
    const graph = graphOf(
      [node('a'), node('b'), node('c'), node('d')],
      [
        ['a', 'b'],
        ['a', 'c'],
        ['b', 'd'],
        ['c', 'd'],
      ],
    );

    const positions = computeDependencyGraphLayout(graph);

    expect(positions.size).toBe(4);
    for (const n of graph.nodes) {
      expect(positions.has(n.id)).toBe(true);
    }
  });

  it('does not crash on a circular dependency and still positions every node', () => {
    const graph = graphOf(
      [node('a'), node('b'), node('c')],
      [
        ['a', 'b'],
        ['b', 'c'],
        ['c', 'a'],
      ],
    );

    const positions = computeDependencyGraphLayout(graph);

    expect(positions.size).toBe(3);
    expect(['a', 'b', 'c'].every((id) => positions.has(id))).toBe(true);
  });

  it('does not crash on a direct self-import', () => {
    const graph = graphOf([node('a')], [['a', 'a']]);

    const positions = computeDependencyGraphLayout(graph);

    expect(positions.size).toBe(1);
    expect(positions.has('a')).toBe(true);
  });

  it('positions a disconnected node with no edges at all', () => {
    const graph = graphOf([node('a'), node('isolated')], [['a', 'a']]);
    // 'a' has only a self-edge (skipped by the layout graph itself), and
    // 'isolated' has none — both should still end up positioned.
    const positions = computeDependencyGraphLayout(graph);

    expect(positions.has('isolated')).toBe(true);
  });

  it('is deterministic for structurally identical input', () => {
    const build = (): DependencyGraph =>
      graphOf(
        [node('a'), node('b'), node('c')],
        [
          ['a', 'b'],
          ['a', 'c'],
        ],
      );

    const first = computeDependencyGraphLayout(build());
    const second = computeDependencyGraphLayout(build());

    expect(Object.fromEntries(first)).toEqual(Object.fromEntries(second));
  });
});
