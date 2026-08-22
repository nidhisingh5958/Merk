import { describe, expect, it } from 'vitest';
import { findLayerDirectories, flattenNodes, groupByParent } from '../layerRoles';
import { buildCleanArchitectureRoot, dirNode, fileNode, projectRoot } from './fixtures';

describe('findLayerDirectories', () => {
  it('finds every directory whose name matches a known layer-role alias', () => {
    const root = buildCleanArchitectureRoot();
    const matches = findLayerDirectories(root);
    const roles = matches.map((m) => m.role).sort();
    expect(roles).toEqual(['core', 'data', 'domain', 'presentation']);
  });

  it('matches directory basenames exactly, not substrings', () => {
    const root = projectRoot('root', [
      dirNode('root:presentational-widgets', 'presentational-widgets', 'presentational-widgets'),
    ]);
    expect(findLayerDirectories(root)).toEqual([]);
  });

  it('records parentPath and depth for grouping', () => {
    const root = buildCleanArchitectureRoot();
    const matches = findLayerDirectories(root);
    const presentation = matches.find((m) => m.role === 'presentation')!;
    expect(presentation.parentPath).toBe('lib');
    expect(presentation.depth).toBe(2);
  });

  it('recognizes common naming variants (services, repositories, controllers)', () => {
    const root = projectRoot('root', [
      dirNode('root:controllers', 'controllers', 'controllers'),
      dirNode('root:services', 'services', 'services'),
      dirNode('root:repositories', 'repositories', 'repositories'),
    ]);
    const roles = findLayerDirectories(root)
      .map((m) => m.role)
      .sort();
    expect(roles).toEqual(['controllers', 'repositories', 'services']);
  });
});

describe('groupByParent', () => {
  it('groups matches that share a parent directory', () => {
    const root = buildCleanArchitectureRoot();
    const matches = findLayerDirectories(root);
    const groups = groupByParent(matches);
    expect(groups.size).toBe(1);
    expect(groups.get('lib')).toHaveLength(4);
  });

  it('keeps unrelated same-role directories in separate groups', () => {
    const root = projectRoot('root', [
      dirNode('root:a', 'a', 'a', [dirNode('root:a/models', 'models', 'a/models')]),
      dirNode('root:b', 'b', 'b', [dirNode('root:b/models', 'models', 'b/models')]),
    ]);
    const groups = groupByParent(findLayerDirectories(root));
    expect(groups.size).toBe(2);
  });
});

describe('flattenNodes', () => {
  it('includes the node itself and every descendant', () => {
    const root = buildCleanArchitectureRoot();
    const flat = flattenNodes(root);
    // root + pubspec.yaml + lib + 4 layer dirs + 4 files = 11
    expect(flat.length).toBe(11);
  });

  it('handles a leaf file node', () => {
    const leaf = fileNode('id', 'a.ts', 'a.ts');
    expect(flattenNodes(leaf)).toEqual([leaf]);
  });
});
