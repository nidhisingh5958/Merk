import { describe, expect, it } from 'vitest';
import type { ProjectNode, ProjectRoot } from '../../scanner/types';
import { DependencyAnalyzer } from '../DependencyAnalyzer';
import type { FileContentReader } from '../types';

function fileNode(id: string, name: string, path: string): ProjectNode {
  return { id, name, path, type: 'file' };
}

function dirNode(id: string, name: string, path: string, children: ProjectNode[]): ProjectNode {
  return { id, name, path, type: 'directory', children };
}

function root(id: string, children: ProjectNode[]): ProjectRoot {
  return { id, name: id, path: '', type: 'directory', rootIndex: 0, children };
}

class FakeFileContentReader implements FileContentReader {
  constructor(private readonly filesByRoot: Map<string, Map<string, string>>) {}

  async readText(rootId: string, relativePath: string): Promise<string> {
    const content = this.filesByRoot.get(rootId)?.get(relativePath);
    if (content === undefined) {
      throw new Error(`ENOENT: ${rootId}/${relativePath}`);
    }
    return content;
  }
}

function analyzerFor(rootId: string, files: Record<string, string>): DependencyAnalyzer {
  const reader = new FakeFileContentReader(new Map([[rootId, new Map(Object.entries(files))]]));
  return new DependencyAnalyzer(reader);
}

describe('DependencyAnalyzer — nodes', () => {
  it('creates one DependencyNode per analyzed source file, and skips unsupported files', async () => {
    const files = { 'a.ts': `import './b';`, 'b.ts': ``, 'readme.md': '# hi' };
    const tree = root('root', [
      fileNode('root:a.ts', 'a.ts', 'a.ts'),
      fileNode('root:b.ts', 'b.ts', 'b.ts'),
      fileNode('root:readme.md', 'readme.md', 'readme.md'),
    ]);

    const graph = await analyzerFor('root', files).analyze([tree]);

    expect(graph.nodes.map((n) => n.path).sort()).toEqual(['a.ts', 'b.ts']);
    expect(graph.stats.filesAnalyzed).toBe(2);
    expect(graph.nodes.find((n) => n.path === 'a.ts')?.language).toBe('typescript');
  });
});

describe('DependencyAnalyzer — edges', () => {
  it('creates a resolved edge for a local import', async () => {
    const files = { 'a.ts': `import './b';`, 'b.ts': `` };
    const tree = root('root', [
      fileNode('root:a.ts', 'a.ts', 'a.ts'),
      fileNode('root:b.ts', 'b.ts', 'b.ts'),
    ]);

    const graph = await analyzerFor('root', files).analyze([tree]);

    expect(graph.edges).toEqual([
      {
        id: 'root:a.ts->root:b.ts',
        source: 'root:a.ts',
        target: 'root:b.ts',
        importType: 'import',
        specifier: './b',
      },
    ]);
    expect(graph.stats.resolvedDependencies).toBe(1);
    expect(graph.stats.unresolvedDependencies).toBe(0);
  });

  it('records an unresolved external package import without dropping it', async () => {
    const files = { 'a.ts': `import { useState } from 'react';` };
    const tree = root('root', [fileNode('root:a.ts', 'a.ts', 'a.ts')]);

    const graph = await analyzerFor('root', files).analyze([tree]);

    expect(graph.edges).toEqual([]);
    expect(graph.unresolvedDependencies).toEqual([
      {
        sourceId: 'root:a.ts',
        specifier: 'react',
        kind: 'import',
        line: 1,
        reason: 'external-package',
      },
    ]);
    expect(graph.stats.dependenciesFound).toBe(1);
  });

  it('records a not-found reason for a relative import with no matching file', async () => {
    const files = { 'a.ts': `import './missing';` };
    const tree = root('root', [fileNode('root:a.ts', 'a.ts', 'a.ts')]);

    const graph = await analyzerFor('root', files).analyze([tree]);

    expect(graph.unresolvedDependencies[0].reason).toBe('not-found');
  });
});

describe('DependencyAnalyzer — stable ids', () => {
  it('reuses the scanner ProjectNode id verbatim as the DependencyNode id', async () => {
    const files = { 'a.ts': `` };
    const tree = root('root', [fileNode('root:a.ts', 'a.ts', 'a.ts')]);

    const graph = await analyzerFor('root', files).analyze([tree]);

    expect(graph.nodes[0].id).toBe('root:a.ts');
  });
});

describe('DependencyAnalyzer — duplicate imports', () => {
  it('collapses multiple imports of the same target from the same file into a single edge', async () => {
    const files = { 'a.ts': `import x from './b';\nexport { y } from './b';\n`, 'b.ts': `` };
    const tree = root('root', [
      fileNode('root:a.ts', 'a.ts', 'a.ts'),
      fileNode('root:b.ts', 'b.ts', 'b.ts'),
    ]);

    const graph = await analyzerFor('root', files).analyze([tree]);

    expect(graph.edges).toHaveLength(1);
    expect(graph.edges[0].importType).toBe('import'); // first occurrence wins
    expect(graph.stats.resolvedDependencies).toBe(1);
  });
});

describe('DependencyAnalyzer — circular dependencies', () => {
  it('detects a 3-node cycle (A -> B -> C -> A) without crashing', async () => {
    const files = {
      'a.ts': `import './b';`,
      'b.ts': `import './c';`,
      'c.ts': `import './a';`,
    };
    const tree = root('root', [
      fileNode('root:a.ts', 'a.ts', 'a.ts'),
      fileNode('root:b.ts', 'b.ts', 'b.ts'),
      fileNode('root:c.ts', 'c.ts', 'c.ts'),
    ]);

    const graph = await analyzerFor('root', files).analyze([tree]);

    expect(graph.cycles).toHaveLength(1);
    expect(new Set(graph.cycles[0])).toEqual(new Set(['root:a.ts', 'root:b.ts', 'root:c.ts']));
    expect(graph.stats.circularDependencyCount).toBe(1);
    expect(graph.edges).toHaveLength(3);
  });

  it('detects a direct self-import as a one-node cycle', async () => {
    const files = { 'a.ts': `import './a';` };
    const tree = root('root', [fileNode('root:a.ts', 'a.ts', 'a.ts')]);

    const graph = await analyzerFor('root', files).analyze([tree]);

    expect(graph.cycles).toEqual([['root:a.ts']]);
  });

  it('does not report a cycle for a plain diamond dependency (shared, non-circular)', async () => {
    const files = {
      'a.ts': `import './b';\nimport './c';`,
      'b.ts': `import './d';`,
      'c.ts': `import './d';`,
      'd.ts': ``,
    };
    const tree = root('root', [
      fileNode('root:a.ts', 'a.ts', 'a.ts'),
      fileNode('root:b.ts', 'b.ts', 'b.ts'),
      fileNode('root:c.ts', 'c.ts', 'c.ts'),
      fileNode('root:d.ts', 'd.ts', 'd.ts'),
    ]);

    const graph = await analyzerFor('root', files).analyze([tree]);

    expect(graph.cycles).toEqual([]);
    expect(graph.edges).toHaveLength(4);
  });
});

describe('DependencyAnalyzer — disconnected files', () => {
  it('still includes a file with no imports and no importers as an isolated node', async () => {
    const files = { 'a.ts': `import './b';`, 'b.ts': ``, 'isolated.ts': `const x = 1;` };
    const tree = root('root', [
      fileNode('root:a.ts', 'a.ts', 'a.ts'),
      fileNode('root:b.ts', 'b.ts', 'b.ts'),
      fileNode('root:isolated.ts', 'isolated.ts', 'isolated.ts'),
    ]);

    const graph = await analyzerFor('root', files).analyze([tree]);

    expect(graph.nodes.map((n) => n.path)).toContain('isolated.ts');
    expect(
      graph.edges.some((e) => e.source === 'root:isolated.ts' || e.target === 'root:isolated.ts'),
    ).toBe(false);
  });
});

describe('DependencyAnalyzer — nested directories and mixed languages', () => {
  it('resolves imports across subdirectories and analyzes multiple languages independently', async () => {
    const files = {
      'lib/main.dart': `import 'services/auth.dart';`,
      'lib/services/auth.dart': ``,
      'app.py': `from .helpers import thing`,
      'helpers.py': ``,
    };
    const tree = root('root', [
      dirNode('root:lib', 'lib', 'lib', [
        fileNode('root:lib/main.dart', 'main.dart', 'lib/main.dart'),
        dirNode('root:lib/services', 'services', 'lib/services', [
          fileNode('root:lib/services/auth.dart', 'auth.dart', 'lib/services/auth.dart'),
        ]),
      ]),
      fileNode('root:app.py', 'app.py', 'app.py'),
      fileNode('root:helpers.py', 'helpers.py', 'helpers.py'),
    ]);

    const graph = await analyzerFor('root', files).analyze([tree]);

    expect(graph.edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: 'root:lib/main.dart',
          target: 'root:lib/services/auth.dart',
        }),
        expect.objectContaining({ source: 'root:app.py', target: 'root:helpers.py' }),
      ]),
    );
    expect(graph.nodes.find((n) => n.path === 'lib/main.dart')?.language).toBe('dart');
    expect(graph.nodes.find((n) => n.path === 'app.py')?.language).toBe('python');
  });
});

describe('DependencyAnalyzer — missing workspace', () => {
  it('returns an empty graph without throwing when there are no roots', async () => {
    const graph = await analyzerFor('root', {}).analyze([]);
    expect(graph.nodes).toEqual([]);
    expect(graph.edges).toEqual([]);
    expect(graph.stats.filesAnalyzed).toBe(0);
  });
});
