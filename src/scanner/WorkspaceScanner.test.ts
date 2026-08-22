import { describe, expect, it } from 'vitest';
import type { EntryKind, ScannerDirEntry, ScannerFileSystem } from './fileSystem';
import { createDefaultIgnoreRules } from './ignoreRules';
import type { ScanRoot } from './types';
import { WorkspaceScanner } from './WorkspaceScanner';

/**
 * In-memory ScannerFileSystem used only by tests. Because WorkspaceScanner
 * depends on the ScannerFileSystem port rather than `vscode` directly, this
 * fake is all that's needed to exercise tree-building, ignore rules, and
 * error handling — no real workspace or `vscode` module required.
 */
type FakeNode = FakeFile | FakeDirectory | FakeSymlink;

interface FakeFile {
  kind: 'file';
  size: number;
  /** When set, `stat()` for this file throws instead of resolving —
   * simulates a file deleted/permission-denied between listing and stat. */
  statError?: string;
}

interface FakeDirectory {
  kind: 'directory';
  children: Map<string, FakeNode>;
  /** When set, `readDirectory()` for this directory throws instead of
   * resolving — simulates a permission error reading a subtree. */
  readError?: string;
}

interface FakeSymlink {
  kind: 'symlink';
}

function file(size: number, options: { statError?: string } = {}): FakeFile {
  return { kind: 'file', size, statError: options.statError };
}

function dir(
  children: Record<string, FakeNode> = {},
  options: { readError?: string } = {},
): FakeDirectory {
  return {
    kind: 'directory',
    children: new Map(Object.entries(children)),
    readError: options.readError,
  };
}

function symlink(): FakeSymlink {
  return { kind: 'symlink' };
}

class FakeFileSystem implements ScannerFileSystem {
  private readonly container: FakeDirectory;

  constructor(children: Record<string, FakeNode>) {
    this.container = dir(children);
  }

  join(dirPath: string, childName: string): string {
    return dirPath ? `${dirPath}/${childName}` : childName;
  }

  private resolve(path: string): FakeNode {
    if (path === '') {
      return this.container;
    }
    let node: FakeNode = this.container;
    for (const part of path.split('/')) {
      if (node.kind !== 'directory') {
        throw new Error(`ENOTDIR: ${path}`);
      }
      const next = node.children.get(part);
      if (!next) {
        throw new Error(`ENOENT: ${path}`);
      }
      node = next;
    }
    return node;
  }

  async readDirectory(dirPath: string): Promise<readonly ScannerDirEntry[]> {
    const node = this.resolve(dirPath);
    if (node.kind !== 'directory') {
      throw new Error(`Not a directory: ${dirPath}`);
    }
    if (node.readError) {
      throw new Error(node.readError);
    }
    return Array.from(node.children.entries()).map(([name, child]) => ({
      name,
      kind: child.kind as EntryKind,
    }));
  }

  async stat(entryPath: string): Promise<{ size: number }> {
    const node = this.resolve(entryPath);
    if (node.kind !== 'file') {
      throw new Error(`Not a file: ${entryPath}`);
    }
    if (node.statError) {
      throw new Error(node.statError);
    }
    return { size: node.size };
  }
}

function makeRoot(id: string, name = id, path = ''): ScanRoot {
  return { id, name, path, index: 0 };
}

describe('WorkspaceScanner — basic tree generation', () => {
  it('builds a nested tree with directories sorted before files, alphabetically within each group', async () => {
    const fs = new FakeFileSystem({
      'b.ts': file(5),
      'a.ts': file(10),
      src: dir({ 'index.ts': file(20) }),
    });
    const scanner = new WorkspaceScanner(fs);

    const result = await scanner.scan([makeRoot('root', 'My Project', '')]);

    expect(result.roots).toHaveLength(1);
    const root = result.roots[0];
    expect(root.name).toBe('My Project');
    expect(root.children).toHaveLength(3);
    expect(root.children!.map((n) => n.name)).toEqual(['src', 'a.ts', 'b.ts']);

    const srcNode = root.children!.find((n) => n.name === 'src')!;
    expect(srcNode.type).toBe('directory');
    expect(srcNode.children).toHaveLength(1);
    expect(srcNode.children![0].path).toBe('src/index.ts');

    const aNode = root.children!.find((n) => n.name === 'a.ts')!;
    expect(aNode.extension).toBe('ts');
    expect(aNode.size).toBe(10);
  });

  it('produces stable, unique ids derived from root id and relative path', async () => {
    const fs = new FakeFileSystem({ src: dir({ 'index.ts': file(1) }) });
    const scanner = new WorkspaceScanner(fs);

    const result = await scanner.scan([makeRoot('root-a', 'A', '')]);
    const srcNode = result.roots[0].children![0];
    const fileNode = srcNode.children![0];

    expect(srcNode.id).toBe('root-a:src');
    expect(fileNode.id).toBe('root-a:src/index.ts');
  });

  it('reports accurate aggregate stats', async () => {
    const fs = new FakeFileSystem({
      'a.ts': file(1),
      src: dir({ 'b.ts': file(2), nested: dir({ 'c.ts': file(3) }) }),
    });
    const scanner = new WorkspaceScanner(fs);

    const result = await scanner.scan([makeRoot('root')]);

    expect(result.stats.fileCount).toBe(3);
    expect(result.stats.directoryCount).toBe(3); // root + src + nested
    expect(result.stats.errorCount).toBe(0);
    expect(result.stats.durationMs).toBeGreaterThanOrEqual(0);
  });
});

describe('WorkspaceScanner — file/directory/symlink classification', () => {
  it('classifies each entry kind correctly and never recurses into symlinks', async () => {
    const fs = new FakeFileSystem({
      'readme.md': file(100),
      src: dir({}),
      'link-to-somewhere': symlink(),
    });
    const scanner = new WorkspaceScanner(fs);

    const result = await scanner.scan([makeRoot('root')]);
    const byName = Object.fromEntries(result.roots[0].children!.map((n) => [n.name, n]));

    expect(byName['readme.md'].type).toBe('file');
    expect(byName['src'].type).toBe('directory');
    expect(byName['link-to-somewhere'].type).toBe('symlink');
    expect(byName['link-to-somewhere'].children).toBeUndefined();
    expect(result.stats.symlinkCount).toBe(1);
  });

  it('lowercases extensions and omits them for extensionless and dotfile names', async () => {
    const fs = new FakeFileSystem({
      'Component.TSX': file(1),
      Makefile: file(1),
      '.gitignore': file(1),
    });
    const scanner = new WorkspaceScanner(fs);

    const result = await scanner.scan([makeRoot('root')]);
    const byName = Object.fromEntries(result.roots[0].children!.map((n) => [n.name, n]));

    expect(byName['Component.TSX'].extension).toBe('tsx');
    expect(byName['Makefile'].extension).toBeUndefined();
    expect(byName['.gitignore'].extension).toBeUndefined();
  });
});

describe('WorkspaceScanner — ignore rules', () => {
  it('excludes default-ignored directories and everything inside them', async () => {
    const fs = new FakeFileSystem({
      node_modules: dir({ pkg: dir({ 'index.js': file(1) }) }),
      '.git': dir({ HEAD: file(1) }),
      src: dir({ 'index.ts': file(1) }),
    });
    const scanner = new WorkspaceScanner(fs);

    const result = await scanner.scan([makeRoot('root')]);
    const names = result.roots[0].children!.map((n) => n.name);

    expect(names).toEqual(['src']);
    // Ignored directories are skipped before recursion, so nothing inside
    // node_modules should ever have been counted.
    expect(result.stats.fileCount).toBe(1);
  });

  it('honors a custom ignore rule set passed via options', async () => {
    const fs = new FakeFileSystem({
      vendor: dir({ 'lib.js': file(1) }),
      node_modules: dir({ 'pkg.js': file(1) }),
    });
    const scanner = new WorkspaceScanner(fs, {
      ignoreRules: createDefaultIgnoreRules({ directoryNames: new Set(['vendor']) }),
    });

    const result = await scanner.scan([makeRoot('root')]);
    const names = result.roots[0].children!.map((n) => n.name);

    expect(names).toEqual(['node_modules']);
  });
});

describe('WorkspaceScanner — empty directories', () => {
  it('represents an empty directory as a node with an empty children array', async () => {
    const fs = new FakeFileSystem({ empty: dir({}) });
    const scanner = new WorkspaceScanner(fs);

    const result = await scanner.scan([makeRoot('root')]);
    const emptyNode = result.roots[0].children![0];

    expect(emptyNode.type).toBe('directory');
    expect(emptyNode.children).toEqual([]);
  });

  it('handles a workspace root with no entries at all', async () => {
    const fs = new FakeFileSystem({});
    const scanner = new WorkspaceScanner(fs);

    const result = await scanner.scan([makeRoot('root')]);

    expect(result.roots[0].children).toEqual([]);
    expect(result.stats.fileCount).toBe(0);
  });
});

describe('WorkspaceScanner — multi-root behavior', () => {
  it('scans independent root trees without cross-contamination and preserves rootIndex', async () => {
    const fs = new FakeFileSystem({
      frontend: dir({ 'app.tsx': file(10) }),
      backend: dir({ 'server.ts': file(20) }),
    });
    const scanner = new WorkspaceScanner(fs);

    const result = await scanner.scan([
      { id: 'root-fe', name: 'Frontend', path: 'frontend', index: 0 },
      { id: 'root-be', name: 'Backend', path: 'backend', index: 1 },
    ]);

    expect(result.roots).toHaveLength(2);
    const [fe, be] = result.roots;

    expect(fe.name).toBe('Frontend');
    expect(fe.rootIndex).toBe(0);
    expect(fe.children!.map((n) => n.name)).toEqual(['app.tsx']);
    expect(fe.children![0].id).toBe('root-fe:app.tsx');

    expect(be.name).toBe('Backend');
    expect(be.rootIndex).toBe(1);
    expect(be.children!.map((n) => n.name)).toEqual(['server.ts']);
    expect(be.children![0].id).toBe('root-be:server.ts');
  });

  it('returns an empty result without throwing when no workspace is open', async () => {
    const fs = new FakeFileSystem({});
    const scanner = new WorkspaceScanner(fs);

    const result = await scanner.scan([]);

    expect(result.roots).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(result.stats.fileCount).toBe(0);
  });
});

describe('WorkspaceScanner — error handling', () => {
  it('records a stat failure (e.g. a file deleted mid-scan) without throwing, and omits the node', async () => {
    const fs = new FakeFileSystem({
      'gone.ts': file(0, { statError: 'ENOENT: file was deleted' }),
      'here.ts': file(5),
    });
    const scanner = new WorkspaceScanner(fs);

    const result = await scanner.scan([makeRoot('root')]);
    const names = result.roots[0].children!.map((n) => n.name);

    expect(names).toEqual(['here.ts']);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].path).toBe('gone.ts');
    expect(result.stats.errorCount).toBe(1);
  });

  it('records a directory read failure (e.g. permission denied) without throwing, and continues scanning siblings', async () => {
    const fs = new FakeFileSystem({
      locked: dir({ 'secret.ts': file(1) }, { readError: 'EACCES: permission denied' }),
      'visible.ts': file(1),
    });
    const scanner = new WorkspaceScanner(fs);

    const result = await scanner.scan([makeRoot('root')]);
    const names = result.roots[0].children!.map((n) => n.name);

    expect(names).toContain('visible.ts');
    const lockedNode = result.roots[0].children!.find((n) => n.name === 'locked')!;
    expect(lockedNode.type).toBe('directory');
    expect(lockedNode.children).toEqual([]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].path).toBe('locked');
  });

  it('does not let one bad entry abort the rest of the scan', async () => {
    const fs = new FakeFileSystem({
      broken: dir({}, { readError: 'boom' }),
      a: dir({ 'a.ts': file(1) }),
      b: dir({ 'b.ts': file(1) }),
    });
    const scanner = new WorkspaceScanner(fs);

    const result = await scanner.scan([makeRoot('root')]);

    expect(result.stats.fileCount).toBe(2);
    expect(result.stats.errorCount).toBe(1);
    expect(result.roots[0].children).toHaveLength(3);
  });
});
