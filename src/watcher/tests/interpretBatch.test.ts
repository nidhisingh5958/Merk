import { describe, expect, it } from 'vitest';
import { interpretBatch } from '../interpretBatch';
import type { FileChangeEvent } from '../types';

function event(type: FileChangeEvent['type'], path: string, rootId = 'root'): FileChangeEvent {
  return { type, path, rootId };
}

describe('interpretBatch — unambiguous single events', () => {
  it('passes through a single created event', () => {
    const result = interpretBatch([event('created', 'a.ts')]);
    expect(result.changes).toEqual([{ kind: 'created', rootId: 'root', path: 'a.ts' }]);
    expect(result.ambiguousRoots.size).toBe(0);
  });

  it('passes through a single changed event', () => {
    const result = interpretBatch([event('changed', 'a.ts')]);
    expect(result.changes).toEqual([{ kind: 'changed', rootId: 'root', path: 'a.ts' }]);
  });

  it('passes through multiple independent creates with no deletes', () => {
    const result = interpretBatch([event('created', 'a.ts'), event('created', 'b.ts')]);
    expect(result.changes).toEqual(
      expect.arrayContaining([
        { kind: 'created', rootId: 'root', path: 'a.ts' },
        { kind: 'created', rootId: 'root', path: 'b.ts' },
      ]),
    );
    expect(result.ambiguousRoots.size).toBe(0);
  });

  it('passes through multiple independent deletes with no creates', () => {
    const result = interpretBatch([event('deleted', 'a.ts'), event('deleted', 'b.ts')]);
    expect(result.changes).toEqual(
      expect.arrayContaining([
        { kind: 'deleted', rootId: 'root', path: 'a.ts' },
        { kind: 'deleted', rootId: 'root', path: 'b.ts' },
      ]),
    );
    expect(result.ambiguousRoots.size).toBe(0);
  });
});

describe('interpretBatch — rename inference', () => {
  it('treats exactly one delete + one create as a rename', () => {
    const result = interpretBatch([event('deleted', 'old.ts'), event('created', 'new.ts')]);
    expect(result.changes).toEqual([
      { kind: 'renamed', rootId: 'root', fromPath: 'old.ts', toPath: 'new.ts' },
    ]);
    expect(result.ambiguousRoots.size).toBe(0);
  });

  it('still reports unrelated changed events alongside the rename', () => {
    const result = interpretBatch([
      event('deleted', 'old.ts'),
      event('created', 'new.ts'),
      event('changed', 'other.ts'),
    ]);
    expect(result.changes).toEqual(
      expect.arrayContaining([
        { kind: 'renamed', rootId: 'root', fromPath: 'old.ts', toPath: 'new.ts' },
        { kind: 'changed', rootId: 'root', path: 'other.ts' },
      ]),
    );
  });
});

describe('interpretBatch — ambiguous fallback', () => {
  it('flags the root as ambiguous for 2 deletes + 1 create', () => {
    const result = interpretBatch([
      event('deleted', 'a.ts'),
      event('deleted', 'b.ts'),
      event('created', 'c.ts'),
    ]);
    expect(result.ambiguousRoots).toEqual(new Set(['root']));
    expect(result.changes).toEqual([]);
  });

  it('flags the root as ambiguous for 1 delete + 2 creates', () => {
    const result = interpretBatch([
      event('deleted', 'a.ts'),
      event('created', 'b.ts'),
      event('created', 'c.ts'),
    ]);
    expect(result.ambiguousRoots).toEqual(new Set(['root']));
  });

  it('flags the root as ambiguous for a multi-file directory-move-shaped batch', () => {
    const result = interpretBatch([
      event('deleted', 'old/a.ts'),
      event('deleted', 'old/b.ts'),
      event('created', 'new/a.ts'),
      event('created', 'new/b.ts'),
    ]);
    expect(result.ambiguousRoots).toEqual(new Set(['root']));
  });
});

describe('interpretBatch — multi-root isolation', () => {
  it("an ambiguous batch in one root does not affect another root's unambiguous events", () => {
    const result = interpretBatch([
      event('deleted', 'a.ts', 'root-a'),
      event('deleted', 'b.ts', 'root-a'),
      event('created', 'c.ts', 'root-a'),
      event('changed', 'x.ts', 'root-b'),
    ]);

    expect(result.ambiguousRoots).toEqual(new Set(['root-a']));
    expect(result.changes).toEqual([{ kind: 'changed', rootId: 'root-b', path: 'x.ts' }]);
  });

  it('a rename in one root and a rename in another are both interpreted independently', () => {
    const result = interpretBatch([
      event('deleted', 'old-a.ts', 'root-a'),
      event('created', 'new-a.ts', 'root-a'),
      event('deleted', 'old-b.ts', 'root-b'),
      event('created', 'new-b.ts', 'root-b'),
    ]);

    expect(result.changes).toEqual(
      expect.arrayContaining([
        { kind: 'renamed', rootId: 'root-a', fromPath: 'old-a.ts', toPath: 'new-a.ts' },
        { kind: 'renamed', rootId: 'root-b', fromPath: 'old-b.ts', toPath: 'new-b.ts' },
      ]),
    );
    expect(result.ambiguousRoots.size).toBe(0);
  });
});
