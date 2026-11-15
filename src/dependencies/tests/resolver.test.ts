import { describe, expect, it } from 'vitest';
import type { ProjectRoot } from '../../scanner/types';
import {
  buildFileIndex,
  resolveDartImport,
  resolvePythonAbsoluteImport,
  resolvePythonRelativeImport,
  resolveTypeScriptImport,
} from '../resolver';

function fileSet(...paths: string[]): Set<string> {
  return new Set(paths);
}

describe('resolveTypeScriptImport', () => {
  it('resolves an exact match with no extension probing needed', () => {
    const files = fileSet('src/foo.ts', 'src/bar.ts');
    expect(resolveTypeScriptImport('src/foo.ts', './bar', files)).toBe('src/bar.ts');
  });

  it('probes extensions in the documented order', () => {
    const files = fileSet('src/foo.ts', 'src/bar.tsx');
    expect(resolveTypeScriptImport('src/foo.ts', './bar', files)).toBe('src/bar.tsx');
  });

  it('resolves a directory import to its index file', () => {
    const files = fileSet('src/foo.ts', 'src/services/index.ts', 'src/services/auth.ts');
    expect(resolveTypeScriptImport('src/foo.ts', './services', files)).toBe(
      'src/services/index.ts',
    );
  });

  it('does not resolve a directory import when no index file exists', () => {
    const files = fileSet('src/foo.ts', 'src/services/auth.ts');
    expect(resolveTypeScriptImport('src/foo.ts', './services', files)).toBeUndefined();
  });

  it('returns undefined for a nonexistent target', () => {
    const files = fileSet('src/foo.ts');
    expect(resolveTypeScriptImport('src/foo.ts', './missing', files)).toBeUndefined();
  });

  it('never attempts to resolve a bare (external) specifier', () => {
    const files = fileSet('src/foo.ts', 'react.ts'); // even if a same-named file exists
    expect(resolveTypeScriptImport('src/foo.ts', 'react', files)).toBeUndefined();
  });

  it('resolves "../" correctly up a directory level', () => {
    const files = fileSet('src/utils/format.ts', 'src/index.ts');
    expect(resolveTypeScriptImport('src/utils/format.ts', '../index', files)).toBe('src/index.ts');
  });

  describe('path aliases / baseUrl imports', () => {
    it('never attempts alias resolution for a single-segment bare specifier', () => {
      const files = fileSet('src/foo.ts', 'lodash.ts'); // even if a same-named file exists
      expect(resolveTypeScriptImport('src/foo.ts', 'lodash', files)).toBeUndefined();
    });

    it("resolves a root-relative (baseUrl='.') specifier directly", () => {
      const files = fileSet('src/foo.ts', 'src/utils/format.ts');
      expect(resolveTypeScriptImport('src/foo.ts', 'src/utils/format', files)).toBe(
        'src/utils/format.ts',
      );
    });

    it('resolves an "@/" alias via an unambiguous suffix match', () => {
      const files = fileSet('src/foo.ts', 'src/utils/format.ts', 'src/utils/other.ts');
      expect(resolveTypeScriptImport('src/foo.ts', '@/utils/format', files)).toBe(
        'src/utils/format.ts',
      );
    });

    it('resolves a "~/" alias via an unambiguous suffix match', () => {
      const files = fileSet('src/foo.ts', 'src/utils/format.ts');
      expect(resolveTypeScriptImport('src/foo.ts', '~/utils/format', files)).toBe(
        'src/utils/format.ts',
      );
    });

    it('resolves an "@/" alias to a directory index file', () => {
      const files = fileSet('src/foo.ts', 'src/services/index.ts');
      expect(resolveTypeScriptImport('src/foo.ts', '@/services', files)).toBe(
        'src/services/index.ts',
      );
    });

    it('refuses to resolve an "@/" alias when more than one file matches the suffix', () => {
      const files = fileSet('src/foo.ts', 'src/moduleA/utils.ts', 'src/moduleB/utils.ts');
      expect(resolveTypeScriptImport('src/foo.ts', '@/utils', files)).toBeUndefined();
    });

    it('prefers a root-relative direct match over alias suffix matching', () => {
      // 'shared/utils' is itself a real root-relative path, so it should
      // resolve directly rather than falling through to the (unrelated)
      // suffix match against 'other/shared/utils.ts'.
      const files = fileSet('src/foo.ts', 'shared/utils.ts', 'other/shared/utils.ts');
      expect(resolveTypeScriptImport('src/foo.ts', 'shared/utils', files)).toBe('shared/utils.ts');
    });
  });
});

describe('resolveDartImport', () => {
  it('resolves a bare relative specifier (no leading dot)', () => {
    const files = fileSet('lib/a.dart', 'lib/b.dart');
    expect(resolveDartImport('lib/a.dart', 'b.dart', files)).toBe('lib/b.dart');
  });

  it('resolves a parent-relative specifier', () => {
    const files = fileSet('lib/models/user.dart', 'lib/main.dart');
    expect(resolveDartImport('lib/main.dart', 'models/user.dart', files)).toBe(
      'lib/models/user.dart',
    );
  });

  it('never attempts to resolve a package: import', () => {
    const files = fileSet('lib/a.dart');
    expect(resolveDartImport('lib/a.dart', 'package:flutter/material.dart', files)).toBeUndefined();
  });

  it('returns undefined for a nonexistent target', () => {
    const files = fileSet('lib/a.dart');
    expect(resolveDartImport('lib/a.dart', 'missing.dart', files)).toBeUndefined();
  });
});

describe('resolvePythonRelativeImport / resolvePythonAbsoluteImport', () => {
  it('resolves a single-dot relative import to a sibling module', () => {
    const files = fileSet('pkg/a.py', 'pkg/b.py');
    expect(resolvePythonRelativeImport('pkg/a.py', 1, 'b', files)).toBe('pkg/b.py');
  });

  it('resolves a double-dot relative import up one package level', () => {
    const files = fileSet('pkg/sub/a.py', 'pkg/b.py');
    expect(resolvePythonRelativeImport('pkg/sub/a.py', 2, 'b', files)).toBe('pkg/b.py');
  });

  it('resolves a bare "from . import x" to the package __init__.py', () => {
    const files = fileSet('pkg/sub/a.py', 'pkg/sub/__init__.py');
    expect(resolvePythonRelativeImport('pkg/sub/a.py', 1, '', files)).toBe('pkg/sub/__init__.py');
  });

  it('resolves an absolute import against the workspace root', () => {
    const files = fileSet('pkg/__init__.py', 'pkg/sub.py');
    expect(resolvePythonAbsoluteImport('pkg.sub', files)).toBe('pkg/sub.py');
  });

  it('resolves an absolute import to a package directory', () => {
    const files = fileSet('pkg/__init__.py');
    expect(resolvePythonAbsoluteImport('pkg', files)).toBe('pkg/__init__.py');
  });

  it('returns undefined for an external package', () => {
    const files = fileSet('pkg/a.py');
    expect(resolvePythonAbsoluteImport('numpy', files)).toBeUndefined();
  });
});

describe('buildFileIndex', () => {
  it('collects every file path in the tree and excludes directory paths', () => {
    const root: ProjectRoot = {
      id: 'root',
      name: 'root',
      path: '',
      type: 'directory',
      rootIndex: 0,
      children: [
        {
          id: 'root:src',
          name: 'src',
          path: 'src',
          type: 'directory',
          children: [{ id: 'root:src/a.ts', name: 'a.ts', path: 'src/a.ts', type: 'file' }],
        },
        { id: 'root:readme.md', name: 'readme.md', path: 'readme.md', type: 'file' },
      ],
    };

    const index = buildFileIndex(root);

    expect(index.has('src/a.ts')).toBe(true);
    expect(index.has('readme.md')).toBe(true);
    expect(index.has('src')).toBe(false);
  });
});
