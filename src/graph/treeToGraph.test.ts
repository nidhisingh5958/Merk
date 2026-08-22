import { describe, expect, it } from 'vitest';
import type { ProjectNode, ProjectRoot } from '../scanner/types';
import { treeToGraph } from './treeToGraph';

function dirNode(
  id: string,
  name: string,
  path: string,
  children: ProjectNode[] = [],
): ProjectNode {
  return { id, name, path, type: 'directory', children };
}

function fileNode(
  id: string,
  name: string,
  path: string,
  options: { size?: number; extension?: string } = {},
): ProjectNode {
  return { id, name, path, type: 'file', size: options.size, extension: options.extension };
}

function symlinkNode(id: string, name: string, path: string): ProjectNode {
  return { id, name, path, type: 'symlink' };
}

function rootNode(
  id: string,
  name: string,
  children: ProjectNode[] = [],
  rootIndex = 0,
): ProjectRoot {
  return { id, name, path: '', type: 'directory', children, rootIndex };
}

describe('treeToGraph — root conversion', () => {
  it('converts a single empty root into one node and no edges', () => {
    const graph = treeToGraph([rootNode('root', 'My Project')]);

    expect(graph.nodes).toHaveLength(1);
    expect(graph.edges).toHaveLength(0);
    expect(graph.nodes[0]).toMatchObject({
      id: 'root',
      label: 'My Project',
      type: 'directory',
      path: '',
      parentId: null,
      depth: 0,
    });
  });
});

describe('treeToGraph — nested directories', () => {
  it('assigns increasing depth and correct parentId down the chain', () => {
    const tree = rootNode('root', 'root', [
      dirNode('root:src', 'src', 'src', [
        dirNode('root:src/components', 'components', 'src/components'),
      ]),
    ]);

    const graph = treeToGraph([tree]);
    const byId = Object.fromEntries(graph.nodes.map((n) => [n.id, n]));

    expect(byId['root:src'].parentId).toBe('root');
    expect(byId['root:src'].depth).toBe(1);
    expect(byId['root:src/components'].parentId).toBe('root:src');
    expect(byId['root:src/components'].depth).toBe(2);
  });
});

describe('treeToGraph — files', () => {
  it('carries size and extension on file nodes, and leaves directory-only fields empty', () => {
    const tree = rootNode('root', 'root', [
      fileNode('root:index.ts', 'index.ts', 'index.ts', { size: 42, extension: 'ts' }),
    ]);

    const graph = treeToGraph([tree]);
    const fileGraphNode = graph.nodes.find((n) => n.id === 'root:index.ts')!;

    expect(fileGraphNode.type).toBe('file');
    expect(fileGraphNode.metadata.size).toBe(42);
    expect(fileGraphNode.metadata.extension).toBe('ts');
    expect(fileGraphNode.metadata.childCount).toBeUndefined();
    expect(fileGraphNode.metadata.hasChildren).toBeUndefined();
  });
});

describe('treeToGraph — symlinks', () => {
  it('includes a symlink as a leaf node with no descent', () => {
    const tree = rootNode('root', 'root', [symlinkNode('root:link', 'link', 'link')]);

    const graph = treeToGraph([tree]);
    const linkNode = graph.nodes.find((n) => n.id === 'root:link')!;

    expect(linkNode.type).toBe('symlink');
    expect(graph.nodes).toHaveLength(2); // root + the symlink, nothing else
    expect(graph.edges).toEqual([{ id: 'root->root:link', source: 'root', target: 'root:link' }]);
  });
});

describe('treeToGraph — stable ids', () => {
  it('reuses ProjectNode ids verbatim rather than generating new ones', () => {
    const tree = rootNode('root', 'root', [fileNode('root:a.ts', 'a.ts', 'a.ts')]);

    const first = treeToGraph([tree]);
    const second = treeToGraph([tree]);

    expect(first.nodes.map((n) => n.id)).toEqual(['root', 'root:a.ts']);
    expect(second.nodes.map((n) => n.id)).toEqual(first.nodes.map((n) => n.id));
  });
});

describe('treeToGraph — parent-child edges', () => {
  it('produces exactly one edge per non-root node, pointing from parent to child', () => {
    const tree = rootNode('root', 'root', [
      dirNode('root:src', 'src', 'src', [fileNode('root:src/a.ts', 'a.ts', 'src/a.ts')]),
      fileNode('root:readme.md', 'readme.md', 'readme.md'),
    ]);

    const graph = treeToGraph([tree]);

    expect(graph.edges).toHaveLength(3);
    expect(graph.edges).toEqual(
      expect.arrayContaining([
        { id: 'root->root:src', source: 'root', target: 'root:src' },
        { id: 'root:src->root:src/a.ts', source: 'root:src', target: 'root:src/a.ts' },
        { id: 'root->root:readme.md', source: 'root', target: 'root:readme.md' },
      ]),
    );
  });
});

describe('treeToGraph — empty directories', () => {
  it('represents an empty directory as a node with childCount 0 and hasChildren false', () => {
    const tree = rootNode('root', 'root', [dirNode('root:empty', 'empty', 'empty', [])]);

    const graph = treeToGraph([tree]);
    const emptyDir = graph.nodes.find((n) => n.id === 'root:empty')!;

    expect(emptyDir.metadata.childCount).toBe(0);
    expect(emptyDir.metadata.hasChildren).toBe(false);
    expect(graph.edges).toEqual([{ id: 'root->root:empty', source: 'root', target: 'root:empty' }]);
  });
});

describe('treeToGraph — collapsed directories', () => {
  it('keeps a collapsed directory node but omits its descendants and their edges', () => {
    const tree = rootNode('root', 'root', [
      dirNode('root:src', 'src', 'src', [fileNode('root:src/a.ts', 'a.ts', 'src/a.ts')]),
    ]);

    const graph = treeToGraph([tree], { collapsedIds: new Set(['root:src']) });
    const ids = graph.nodes.map((n) => n.id);

    expect(ids).toEqual(['root', 'root:src']);
    expect(graph.nodes.find((n) => n.id === 'root:src')!.metadata.isCollapsed).toBe(true);
    expect(graph.edges).toEqual([{ id: 'root->root:src', source: 'root', target: 'root:src' }]);
  });
});

describe('treeToGraph — multi-root workspaces', () => {
  it('gives each workspace root parentId null and never links roots to each other', () => {
    const graph = treeToGraph([rootNode('root-a', 'A', [], 0), rootNode('root-b', 'B', [], 1)]);

    expect(graph.nodes.map((n) => n.parentId)).toEqual([null, null]);
    expect(graph.edges).toEqual([]);
  });
});
