import { describe, expect, it } from 'vitest';
import type { ProjectNode, ProjectRoot } from './types';
import {
  addDirectory,
  addFile,
  findNode,
  removeNode,
  renameNode,
  updateFileMetadata,
} from './treeUpdater';

function fileNode(id: string, name: string, path: string, size = 0): ProjectNode {
  return { id, name, path, type: 'file', size };
}
function dirNode(
  id: string,
  name: string,
  path: string,
  children: ProjectNode[] = [],
): ProjectNode {
  return { id, name, path, type: 'directory', children };
}
function root(id: string, children: ProjectNode[] = [], rootIndex = 0): ProjectRoot {
  return { id, name: id, path: '', type: 'directory', rootIndex, children };
}

function findByPath(
  roots: readonly ProjectRoot[],
  rootId: string,
  path: string,
): ProjectNode | undefined {
  const r = roots.find((x) => x.id === rootId);
  if (!r) return undefined;
  const segments = path.split('/');
  let node: ProjectNode = r;
  for (const segment of segments) {
    const child = node.children?.find((c) => c.name === segment);
    if (!child) return undefined;
    node = child;
  }
  return node;
}

describe('treeUpdater — add file', () => {
  it('inserts a new file into an existing directory, keeping sort order', () => {
    const roots = [
      root('root', [
        dirNode('root:src', 'src', 'src', [fileNode('root:src/b.ts', 'b.ts', 'src/b.ts')]),
      ]),
    ];

    const updated = addFile(roots, 'root', 'src/a.ts', { size: 10, extension: 'ts' });

    const src = findByPath(updated, 'root', 'src')!;
    expect(src.children!.map((c) => c.name)).toEqual(['a.ts', 'b.ts']);
    const added = findByPath(updated, 'root', 'src/a.ts')!;
    expect(added).toMatchObject({ id: 'root:src/a.ts', type: 'file', size: 10, extension: 'ts' });
  });

  it('synthesizes missing intermediate directories', () => {
    const roots = [root('root', [])];

    const updated = addFile(roots, 'root', 'src/new/deep/file.ts');

    const file = findByPath(updated, 'root', 'src/new/deep/file.ts');
    expect(file).toMatchObject({ id: 'root:src/new/deep/file.ts', type: 'file' });
    const newDir = findByPath(updated, 'root', 'src/new');
    expect(newDir?.type).toBe('directory');
  });

  it('does not touch other workspace roots', () => {
    const rootA = root('root-a', [fileNode('root-a:a.ts', 'a.ts', 'a.ts')], 0);
    const rootB = root('root-b', [fileNode('root-b:b.ts', 'b.ts', 'b.ts')], 1);
    const roots = [rootA, rootB];

    const updated = addFile(roots, 'root-a', 'new.ts');

    expect(updated[1]).toBe(rootB); // exact same object reference — untouched
    expect(findByPath(updated, 'root-a', 'new.ts')).toBeDefined();
  });
});

describe('treeUpdater — add directory', () => {
  it('inserts an empty directory', () => {
    const roots = [root('root', [])];
    const updated = addDirectory(roots, 'root', 'src');
    expect(findByPath(updated, 'root', 'src')).toMatchObject({ type: 'directory', children: [] });
  });
});

describe('treeUpdater — remove file', () => {
  it('removes a leaf file without touching siblings', () => {
    const roots = [
      root('root', [
        dirNode('root:src', 'src', 'src', [
          fileNode('root:src/a.ts', 'a.ts', 'src/a.ts'),
          fileNode('root:src/b.ts', 'b.ts', 'src/b.ts'),
        ]),
      ]),
    ];

    const updated = removeNode(roots, 'root', 'src/a.ts');

    expect(findByPath(updated, 'root', 'src/a.ts')).toBeUndefined();
    expect(findByPath(updated, 'root', 'src/b.ts')).toBeDefined();
  });

  it('is a silent no-op for an already-missing path', () => {
    const roots = [root('root', [fileNode('root:a.ts', 'a.ts', 'a.ts')])];
    const updated = removeNode(roots, 'root', 'missing.ts');
    expect(updated[0]).toEqual(roots[0]);
  });
});

describe('treeUpdater — remove directory', () => {
  it('removes a directory and its whole subtree in one operation', () => {
    const roots = [
      root('root', [
        dirNode('root:src', 'src', 'src', [
          fileNode('root:src/a.ts', 'a.ts', 'src/a.ts'),
          dirNode('root:src/nested', 'nested', 'src/nested', [
            fileNode('root:src/nested/b.ts', 'b.ts', 'src/nested/b.ts'),
          ]),
        ]),
        fileNode('root:readme.md', 'readme.md', 'readme.md'),
      ]),
    ];

    const updated = removeNode(roots, 'root', 'src');

    expect(findByPath(updated, 'root', 'src')).toBeUndefined();
    expect(findByPath(updated, 'root', 'readme.md')).toBeDefined();
  });
});

describe('treeUpdater — modify file metadata', () => {
  it('updates size/extension without changing id/path/name', () => {
    const roots = [root('root', [fileNode('root:a.ts', 'a.ts', 'a.ts', 5)])];

    const updated = updateFileMetadata(roots, 'root', 'a.ts', { size: 99 });

    const node = findByPath(updated, 'root', 'a.ts')!;
    expect(node).toMatchObject({ id: 'root:a.ts', path: 'a.ts', size: 99 });
  });
});

describe('treeUpdater — rename/move', () => {
  it('moves a file to a new path, recomputing its id', () => {
    const roots = [
      root('root', [
        dirNode('root:src', 'src', 'src', [
          fileNode('root:src/old.ts', 'old.ts', 'src/old.ts', 42),
        ]),
      ]),
    ];

    const updated = renameNode(roots, 'root', 'src/old.ts', 'src/new.ts');

    expect(findByPath(updated, 'root', 'src/old.ts')).toBeUndefined();
    const moved = findByPath(updated, 'root', 'src/new.ts')!;
    expect(moved).toMatchObject({
      id: 'root:src/new.ts',
      name: 'new.ts',
      path: 'src/new.ts',
      size: 42,
    });
  });

  it('moves a directory, recomputing ids for every descendant', () => {
    const roots = [
      root('root', [
        dirNode('root:old', 'old', 'old', [fileNode('root:old/a.ts', 'a.ts', 'old/a.ts')]),
      ]),
    ];

    const updated = renameNode(roots, 'root', 'old', 'renamed');

    expect(findByPath(updated, 'root', 'old')).toBeUndefined();
    const movedDir = findByPath(updated, 'root', 'renamed')!;
    expect(movedDir.id).toBe('root:renamed');
    const movedFile = findByPath(updated, 'root', 'renamed/a.ts')!;
    expect(movedFile).toMatchObject({ id: 'root:renamed/a.ts', path: 'renamed/a.ts' });
  });

  it('is a silent no-op when the source path does not exist', () => {
    const roots = [root('root', [fileNode('root:a.ts', 'a.ts', 'a.ts')])];
    const updated = renameNode(roots, 'root', 'missing.ts', 'new.ts');
    expect(updated[0]).toEqual(roots[0]);
  });
});

describe('treeUpdater — multi-root behavior', () => {
  it('every operation only ever replaces the matching root, never others', () => {
    const rootA = root('root-a', [fileNode('root-a:a.ts', 'a.ts', 'a.ts')], 0);
    const rootB = root('root-b', [fileNode('root-b:b.ts', 'b.ts', 'b.ts')], 1);
    let roots = [rootA, rootB];

    roots = addFile(roots, 'root-a', 'x.ts');
    expect(roots[1]).toBe(rootB);

    roots = removeNode(roots, 'root-a', 'x.ts');
    expect(roots[1]).toBe(rootB);

    roots = renameNode(roots, 'root-a', 'a.ts', 'renamed.ts');
    expect(roots[1]).toBe(rootB);
    expect(findByPath(roots, 'root-b', 'b.ts')).toBeDefined();
  });
});

describe('treeUpdater — findNode', () => {
  it('finds an existing file or directory by path', () => {
    const roots = [
      root('root', [
        dirNode('root:src', 'src', 'src', [fileNode('root:src/a.ts', 'a.ts', 'src/a.ts')]),
      ]),
    ];

    expect(findNode(roots, 'root', 'src/a.ts')).toMatchObject({ id: 'root:src/a.ts' });
    expect(findNode(roots, 'root', 'src')).toMatchObject({ id: 'root:src', type: 'directory' });
  });

  it('returns undefined for a missing path or unknown root', () => {
    const roots = [root('root', [fileNode('root:a.ts', 'a.ts', 'a.ts')])];

    expect(findNode(roots, 'root', 'missing.ts')).toBeUndefined();
    expect(findNode(roots, 'unknown-root', 'a.ts')).toBeUndefined();
  });
});
