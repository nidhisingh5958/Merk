import { describe, expect, it } from 'vitest';
import { DependencyCache, type DependencyCacheEntry } from '../DependencyCache';

function entry(id: string): DependencyCacheEntry {
  return {
    node: { id, path: id, language: 'typescript', label: id },
    rawImports: [],
    edges: [],
    unresolved: [],
  };
}

describe('DependencyCache — cache hit', () => {
  it('returns a previously stored entry unchanged', () => {
    const cache = new DependencyCache();
    const e = entry('root:a.ts');
    cache.set('root:a.ts', e);

    expect(cache.get('root:a.ts')).toBe(e);
    expect(cache.has('root:a.ts')).toBe(true);
  });

  it('returns undefined for a miss', () => {
    const cache = new DependencyCache();
    expect(cache.get('root:missing.ts')).toBeUndefined();
    expect(cache.has('root:missing.ts')).toBe(false);
  });
});

describe('DependencyCache — cache invalidation', () => {
  it('overwrites an existing entry when set again', () => {
    const cache = new DependencyCache();
    cache.set('root:a.ts', entry('root:a.ts'));
    const replacement = entry('root:a.ts');
    cache.set('root:a.ts', replacement);

    expect(cache.get('root:a.ts')).toBe(replacement);
    expect(cache.size).toBe(1);
  });

  it('clear() removes every entry', () => {
    const cache = new DependencyCache();
    cache.set('root:a.ts', entry('root:a.ts'));
    cache.set('root:b.ts', entry('root:b.ts'));

    cache.clear();

    expect(cache.size).toBe(0);
    expect(cache.has('root:a.ts')).toBe(false);
  });
});

describe('DependencyCache — file deletion', () => {
  it('delete() removes exactly one entry and reports whether it existed', () => {
    const cache = new DependencyCache();
    cache.set('root:a.ts', entry('root:a.ts'));
    cache.set('root:b.ts', entry('root:b.ts'));

    expect(cache.delete('root:a.ts')).toBe(true);
    expect(cache.delete('root:a.ts')).toBe(false); // already gone
    expect(cache.has('root:a.ts')).toBe(false);
    expect(cache.has('root:b.ts')).toBe(true);
  });
});

describe('DependencyCache — dependency update', () => {
  it('idsUnderRoot returns only ids belonging to the given root', () => {
    const cache = new DependencyCache();
    cache.set('root-a:x.ts', entry('root-a:x.ts'));
    cache.set('root-a:sub/y.ts', entry('root-a:sub/y.ts'));
    cache.set('root-b:x.ts', entry('root-b:x.ts'));

    expect(new Set(cache.idsUnderRoot('root-a'))).toEqual(
      new Set(['root-a:x.ts', 'root-a:sub/y.ts']),
    );
  });

  it('values() reflects the current state after updates', () => {
    const cache = new DependencyCache();
    cache.set('root:a.ts', entry('root:a.ts'));
    cache.delete('root:a.ts');
    cache.set('root:b.ts', entry('root:b.ts'));

    expect(Array.from(cache.values()).map((e) => e.node.id)).toEqual(['root:b.ts']);
  });
});
