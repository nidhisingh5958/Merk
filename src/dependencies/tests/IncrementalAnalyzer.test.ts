import { describe, expect, it } from 'vitest';
import { addFile, removeNode, renameNode } from '../../scanner/treeUpdater';
import type { ProjectNode, ProjectRoot } from '../../scanner/types';
import { IncrementalAnalyzer } from '../IncrementalAnalyzer';
import type { FileContentReader } from '../types';

function fileNode(id: string, name: string, path: string): ProjectNode {
  return { id, name, path, type: 'file' };
}
function root(id: string, children: ProjectNode[]): ProjectRoot {
  return { id, name: id, path: '', type: 'directory', rootIndex: 0, children };
}

/** In-memory FileContentReader backed by a mutable Map, so tests can edit
 * "file contents" between incremental update calls the same way a real
 * edit-and-save would change what the next read returns. */
class FakeReader implements FileContentReader {
  constructor(private readonly files: Map<string, string>) {}
  async readText(_rootId: string, relativePath: string): Promise<string> {
    const content = this.files.get(relativePath);
    if (content === undefined) throw new Error(`ENOENT: ${relativePath}`);
    return content;
  }
  write(relativePath: string, content: string): void {
    this.files.set(relativePath, content);
  }
  remove(relativePath: string): void {
    this.files.delete(relativePath);
  }
}

describe('IncrementalAnalyzer — modified file', () => {
  it('reanalyzes only the changed file and updates its edges', async () => {
    const files = new Map([
      ['a.ts', `import './b';`],
      ['b.ts', ``],
      ['c.ts', ``],
    ]);
    const reader = new FakeReader(files);
    const analyzer = new IncrementalAnalyzer(reader);
    const roots = [
      root('root', [
        fileNode('root:a.ts', 'a.ts', 'a.ts'),
        fileNode('root:b.ts', 'b.ts', 'b.ts'),
        fileNode('root:c.ts', 'c.ts', 'c.ts'),
      ]),
    ];

    await analyzer.analyzeAll(roots);
    expect(analyzer.snapshot().edges).toEqual([
      {
        id: 'root:a.ts->root:b.ts',
        source: 'root:a.ts',
        target: 'root:b.ts',
        importType: 'import',
        specifier: './b',
      },
    ]);

    reader.write('a.ts', `import './c';`);
    const graph = await analyzer.fileChanged('root', 'a.ts', roots);

    expect(graph.edges).toEqual([
      {
        id: 'root:a.ts->root:c.ts',
        source: 'root:a.ts',
        target: 'root:c.ts',
        importType: 'import',
        specifier: './c',
      },
    ]);
    // b.ts and c.ts themselves were never re-read.
    expect(graph.nodes).toHaveLength(3);
  });
});

describe('IncrementalAnalyzer — newly created file', () => {
  it('adds the new file as a node with its own resolved edges', async () => {
    const files = new Map([['a.ts', ``]]);
    const reader = new FakeReader(files);
    const analyzer = new IncrementalAnalyzer(reader);
    let roots = [root('root', [fileNode('root:a.ts', 'a.ts', 'a.ts')])];
    await analyzer.analyzeAll(roots);

    reader.write('b.ts', `import './a';`);
    roots = addFile(roots, 'root', 'b.ts');
    const graph = await analyzer.fileChanged('root', 'b.ts', roots);

    expect(graph.nodes.map((n) => n.id).sort()).toEqual(['root:a.ts', 'root:b.ts']);
    expect(graph.edges).toEqual([
      {
        id: 'root:b.ts->root:a.ts',
        source: 'root:b.ts',
        target: 'root:a.ts',
        importType: 'import',
        specifier: './a',
      },
    ]);
  });

  it('makes an existing unresolved import resolve once its target appears, without re-reading the importer', async () => {
    const files = new Map([['a.ts', `import './b';`]]); // b.ts doesn't exist yet
    const reader = new FakeReader(files);
    const analyzer = new IncrementalAnalyzer(reader);
    let roots = [root('root', [fileNode('root:a.ts', 'a.ts', 'a.ts')])];

    const initial = await analyzer.analyzeAll(roots);
    expect(initial.unresolvedDependencies).toHaveLength(1);
    expect(initial.edges).toHaveLength(0);

    // b.ts now appears — a.ts itself is never touched again.
    roots = addFile(roots, 'root', 'b.ts');
    reader.write('b.ts', ``);
    const graph = await analyzer.fileChanged('root', 'b.ts', roots);

    expect(graph.unresolvedDependencies).toHaveLength(0);
    expect(graph.edges).toEqual([
      {
        id: 'root:a.ts->root:b.ts',
        source: 'root:a.ts',
        target: 'root:b.ts',
        importType: 'import',
        specifier: './b',
      },
    ]);
  });
});

describe('IncrementalAnalyzer — deleted file', () => {
  it("removes the node and its outgoing edges, and demotes dependents' edges to unresolved", async () => {
    const files = new Map([
      ['a.ts', `import './b';`],
      ['b.ts', ``],
    ]);
    const reader = new FakeReader(files);
    const analyzer = new IncrementalAnalyzer(reader);
    let roots = [
      root('root', [fileNode('root:a.ts', 'a.ts', 'a.ts'), fileNode('root:b.ts', 'b.ts', 'b.ts')]),
    ];
    await analyzer.analyzeAll(roots);

    roots = removeNode(roots, 'root', 'b.ts');
    reader.remove('b.ts');
    const graph = analyzer.removePath('root', 'b.ts', roots);

    expect(graph.nodes.map((n) => n.id)).toEqual(['root:a.ts']);
    expect(graph.edges).toEqual([]);
    expect(graph.unresolvedDependencies).toEqual([
      { sourceId: 'root:a.ts', specifier: './b', kind: 'import', line: 1, reason: 'not-found' },
    ]);
  });

  it('does not leave a dangling node when the deleted file had no dependents', async () => {
    const files = new Map([['isolated.ts', ``]]);
    const reader = new FakeReader(files);
    const analyzer = new IncrementalAnalyzer(reader);
    let roots = [root('root', [fileNode('root:isolated.ts', 'isolated.ts', 'isolated.ts')])];
    await analyzer.analyzeAll(roots);

    roots = removeNode(roots, 'root', 'isolated.ts');
    const graph = analyzer.removePath('root', 'isolated.ts', roots);

    expect(graph.nodes).toEqual([]);
  });

  it('removes every cached file under a deleted directory via the same removePath call', async () => {
    const files = new Map([
      ['main.ts', `import './lib/a';`],
      ['lib/a.ts', ``],
      ['lib/b.ts', ``],
    ]);
    const reader = new FakeReader(files);
    const analyzer = new IncrementalAnalyzer(reader);
    let roots = [
      root('root', [
        fileNode('root:main.ts', 'main.ts', 'main.ts'),
        {
          id: 'root:lib',
          name: 'lib',
          path: 'lib',
          type: 'directory',
          children: [
            fileNode('root:lib/a.ts', 'a.ts', 'lib/a.ts'),
            fileNode('root:lib/b.ts', 'b.ts', 'lib/b.ts'),
          ],
        },
      ]),
    ];
    await analyzer.analyzeAll(roots);

    roots = removeNode(roots, 'root', 'lib');
    const graph = analyzer.removePath('root', 'lib', roots);

    expect(graph.nodes.map((n) => n.id)).toEqual(['root:main.ts']);
    expect(graph.unresolvedDependencies).toEqual([
      {
        sourceId: 'root:main.ts',
        specifier: './lib/a',
        kind: 'import',
        line: 1,
        reason: 'not-found',
      },
    ]);
  });
});

describe('IncrementalAnalyzer — changed dependency', () => {
  it('reflects an added and a removed import in the same update', async () => {
    const files = new Map([
      ['LoginScreen.ts', `import './AuthService';`],
      ['AuthService.ts', ``],
      ['UserService.ts', ``],
    ]);
    const reader = new FakeReader(files);
    const analyzer = new IncrementalAnalyzer(reader);
    const roots = [
      root('root', [
        fileNode('root:LoginScreen.ts', 'LoginScreen.ts', 'LoginScreen.ts'),
        fileNode('root:AuthService.ts', 'AuthService.ts', 'AuthService.ts'),
        fileNode('root:UserService.ts', 'UserService.ts', 'UserService.ts'),
      ]),
    ];
    await analyzer.analyzeAll(roots);

    reader.write('LoginScreen.ts', `import './AuthService';\nimport './UserService';`);
    const graph = await analyzer.fileChanged('root', 'LoginScreen.ts', roots);

    const targets = graph.edges
      .filter((e) => e.source === 'root:LoginScreen.ts')
      .map((e) => e.target);
    expect(new Set(targets)).toEqual(new Set(['root:AuthService.ts', 'root:UserService.ts']));
  });
});

describe('IncrementalAnalyzer — circular dependency update', () => {
  it('detects a cycle introduced by an incremental change', async () => {
    const files = new Map([
      ['a.ts', ``],
      ['b.ts', `import './a';`],
    ]);
    const reader = new FakeReader(files);
    const analyzer = new IncrementalAnalyzer(reader);
    const roots = [
      root('root', [fileNode('root:a.ts', 'a.ts', 'a.ts'), fileNode('root:b.ts', 'b.ts', 'b.ts')]),
    ];
    const initial = await analyzer.analyzeAll(roots);
    expect(initial.cycles).toEqual([]);

    reader.write('a.ts', `import './b';`); // a now imports b, closing the loop
    const graph = await analyzer.fileChanged('root', 'a.ts', roots);

    expect(graph.cycles).toEqual([expect.arrayContaining(['root:a.ts', 'root:b.ts'])]);
    expect(graph.stats.circularDependencyCount).toBe(1);
  });

  it('clears a cycle once an incremental change breaks it', async () => {
    const files = new Map([
      ['a.ts', `import './b';`],
      ['b.ts', `import './a';`],
    ]);
    const reader = new FakeReader(files);
    const analyzer = new IncrementalAnalyzer(reader);
    const roots = [
      root('root', [fileNode('root:a.ts', 'a.ts', 'a.ts'), fileNode('root:b.ts', 'b.ts', 'b.ts')]),
    ];
    const initial = await analyzer.analyzeAll(roots);
    expect(initial.cycles).toHaveLength(1);

    reader.write('b.ts', ``); // b no longer imports a
    const graph = await analyzer.fileChanged('root', 'b.ts', roots);

    expect(graph.cycles).toEqual([]);
  });
});

describe('IncrementalAnalyzer — unresolved -> resolved and resolved -> unresolved', () => {
  it('promotes an unresolved import to resolved when its target is created', async () => {
    const files = new Map([['a.ts', `import './missing';`]]);
    const reader = new FakeReader(files);
    const analyzer = new IncrementalAnalyzer(reader);
    let roots = [root('root', [fileNode('root:a.ts', 'a.ts', 'a.ts')])];

    const before = await analyzer.analyzeAll(roots);
    expect(before.unresolvedDependencies).toHaveLength(1);

    roots = addFile(roots, 'root', 'missing.ts');
    reader.write('missing.ts', ``);
    const after = await analyzer.fileChanged('root', 'missing.ts', roots);

    expect(after.unresolvedDependencies).toEqual([]);
    expect(after.edges).toEqual([
      {
        id: 'root:a.ts->root:missing.ts',
        source: 'root:a.ts',
        target: 'root:missing.ts',
        importType: 'import',
        specifier: './missing',
      },
    ]);
  });

  it('demotes a resolved import to unresolved when its target is deleted', async () => {
    const files = new Map([
      ['a.ts', `import './b';`],
      ['b.ts', ``],
    ]);
    const reader = new FakeReader(files);
    const analyzer = new IncrementalAnalyzer(reader);
    let roots = [
      root('root', [fileNode('root:a.ts', 'a.ts', 'a.ts'), fileNode('root:b.ts', 'b.ts', 'b.ts')]),
    ];

    const before = await analyzer.analyzeAll(roots);
    expect(before.edges).toHaveLength(1);

    roots = removeNode(roots, 'root', 'b.ts');
    const after = analyzer.removePath('root', 'b.ts', roots);

    expect(after.edges).toEqual([]);
    expect(after.unresolvedDependencies).toHaveLength(1);
  });
});

describe('IncrementalAnalyzer — rename', () => {
  it("updates the renamed file's id/path and re-resolves its relative imports", async () => {
    const files = new Map([
      ['src/a.ts', `import './b';`],
      ['src/b.ts', ``],
    ]);
    const reader = new FakeReader(files);
    const analyzer = new IncrementalAnalyzer(reader);
    let roots = [
      root('root', [
        {
          id: 'root:src',
          name: 'src',
          path: 'src',
          type: 'directory',
          children: [
            fileNode('root:src/a.ts', 'a.ts', 'src/a.ts'),
            fileNode('root:src/b.ts', 'b.ts', 'src/b.ts'),
          ],
        },
      ]),
    ];
    await analyzer.analyzeAll(roots);

    roots = renameNode(roots, 'root', 'src/a.ts', 'src/renamed.ts');
    const graph = analyzer.renamePath('root', 'src/a.ts', 'src/renamed.ts', roots);

    expect(graph.nodes.map((n) => n.id).sort()).toEqual(['root:src/b.ts', 'root:src/renamed.ts']);
    expect(graph.edges).toEqual([
      {
        id: 'root:src/renamed.ts->root:src/b.ts',
        source: 'root:src/renamed.ts',
        target: 'root:src/b.ts',
        importType: 'import',
        specifier: './b',
      },
    ]);
  });

  it('does not leave a stale node under the old id after a rename', async () => {
    const files = new Map([['old.ts', ``]]);
    const reader = new FakeReader(files);
    const analyzer = new IncrementalAnalyzer(reader);
    let roots = [root('root', [fileNode('root:old.ts', 'old.ts', 'old.ts')])];
    await analyzer.analyzeAll(roots);

    roots = renameNode(roots, 'root', 'old.ts', 'new.ts');
    const graph = analyzer.renamePath('root', 'old.ts', 'new.ts', roots);

    expect(graph.nodes.find((n) => n.id === 'root:old.ts')).toBeUndefined();
    expect(graph.nodes.find((n) => n.id === 'root:new.ts')).toBeDefined();
  });

  it("demotes a dependent's edge to unresolved when the file it imports is renamed out from under it", async () => {
    // main.ts's import specifier text ('./a') never changes on its own —
    // only the target's path does — so after the rename nothing in the
    // project still names 'a', and main.ts's edge must become unresolved
    // rather than keep pointing at the now-nonexistent 'root:a.ts'.
    const files = new Map([
      ['main.ts', `import './a';`],
      ['a.ts', ``],
    ]);
    const reader = new FakeReader(files);
    const analyzer = new IncrementalAnalyzer(reader);
    let roots = [
      root('root', [
        fileNode('root:main.ts', 'main.ts', 'main.ts'),
        fileNode('root:a.ts', 'a.ts', 'a.ts'),
      ]),
    ];
    const before = await analyzer.analyzeAll(roots);
    expect(before.edges).toHaveLength(1);

    roots = renameNode(roots, 'root', 'a.ts', 'renamed.ts');
    const graph = analyzer.renamePath('root', 'a.ts', 'renamed.ts', roots);

    expect(graph.nodes.map((n) => n.id).sort()).toEqual(['root:main.ts', 'root:renamed.ts']);
    expect(graph.edges).toEqual([]);
    expect(graph.unresolvedDependencies).toEqual([
      { sourceId: 'root:main.ts', specifier: './a', kind: 'import', line: 1, reason: 'not-found' },
    ]);
  });

  it('drops the node and demotes dependents when a file is renamed to an unsupported extension', async () => {
    const files = new Map([
      ['main.ts', `import './a';`],
      ['a.ts', ``],
    ]);
    const reader = new FakeReader(files);
    const analyzer = new IncrementalAnalyzer(reader);
    let roots = [
      root('root', [
        fileNode('root:main.ts', 'main.ts', 'main.ts'),
        fileNode('root:a.ts', 'a.ts', 'a.ts'),
      ]),
    ];
    await analyzer.analyzeAll(roots);

    roots = renameNode(roots, 'root', 'a.ts', 'a.md');
    const graph = analyzer.renamePath('root', 'a.ts', 'a.md', roots);

    expect(graph.nodes.map((n) => n.id)).toEqual(['root:main.ts']);
    expect(graph.unresolvedDependencies).toEqual([
      { sourceId: 'root:main.ts', specifier: './a', kind: 'import', line: 1, reason: 'not-found' },
    ]);
  });

  it('resolves a previously-unresolved import when a rename happens to produce its target path', async () => {
    const files = new Map([
      ['main.ts', `import './b';`], // b.ts doesn't exist yet
      ['old.ts', ``],
    ]);
    const reader = new FakeReader(files);
    const analyzer = new IncrementalAnalyzer(reader);
    let roots = [
      root('root', [
        fileNode('root:main.ts', 'main.ts', 'main.ts'),
        fileNode('root:old.ts', 'old.ts', 'old.ts'),
      ]),
    ];
    const before = await analyzer.analyzeAll(roots);
    expect(before.unresolvedDependencies).toHaveLength(1);

    roots = renameNode(roots, 'root', 'old.ts', 'b.ts');
    const graph = analyzer.renamePath('root', 'old.ts', 'b.ts', roots);

    expect(graph.unresolvedDependencies).toEqual([]);
    expect(graph.edges).toEqual([
      {
        id: 'root:main.ts->root:b.ts',
        source: 'root:main.ts',
        target: 'root:b.ts',
        importType: 'import',
        specifier: './b',
      },
    ]);
  });
});

describe('IncrementalAnalyzer — multi-root isolation', () => {
  it("a full rescan of one root never touches another root's cached entries", async () => {
    const files = new Map([
      ['a.ts', ``],
      ['b.ts', ``],
    ]);
    const reader = new FakeReader(files);
    const analyzer = new IncrementalAnalyzer(reader);
    const rootA = root('root-a', [fileNode('root-a:a.ts', 'a.ts', 'a.ts')]);
    const rootB = root('root-b', [fileNode('root-b:b.ts', 'b.ts', 'b.ts')]);
    await analyzer.analyzeAll([rootA, rootB]);

    await analyzer.analyzeRoot(rootA);

    expect(analyzer.cache.has('root-a:a.ts')).toBe(true);
    expect(analyzer.cache.has('root-b:b.ts')).toBe(true);
  });
});
