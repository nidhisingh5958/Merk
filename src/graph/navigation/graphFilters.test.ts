import { describe, expect, it } from 'vitest';
import {
  countByKey,
  filterByKey,
  filterToIds,
  getCyclicEdgeIds,
  getCyclicNodeIds,
} from './graphFilters';

describe('countByKey', () => {
  it("matches the task's example counts", () => {
    const items = [
      { ext: 'ts' },
      { ext: 'ts' },
      { ext: 'dart' },
      { ext: 'py' },
      { ext: 'json' },
      { ext: undefined },
    ];
    const counts = countByKey(items, (i) => i.ext);
    expect(counts.get('ts')).toBe(2);
    expect(counts.get('dart')).toBe(1);
    expect(counts.get('py')).toBe(1);
    expect(counts.get('json')).toBe(1);
    expect(counts.size).toBe(4); // undefined keys excluded
  });

  it('returns an empty map for an empty input', () => {
    expect(countByKey([], (i: { x: string }) => i.x).size).toBe(0);
  });
});

describe('filterByKey', () => {
  const items = [
    { id: 'a', lang: 'typescript' },
    { id: 'b', lang: 'python' },
    { id: 'c', lang: 'dart' },
    { id: 'd', lang: undefined },
  ];

  it('keeps everything when allowed is null (no filter active)', () => {
    expect(filterByKey(items, (i) => i.lang, null)).toEqual(items);
  });

  it('keeps only items whose key is in the allowed set (language filter)', () => {
    const result = filterByKey(items, (i) => i.lang, new Set(['typescript', 'dart']));
    expect(result.map((i) => i.id)).toEqual(['a', 'c']);
  });

  it('excludes items whose key is undefined, even with a non-null filter', () => {
    const result = filterByKey(items, (i) => i.lang, new Set(['typescript', 'python', 'dart']));
    expect(result.map((i) => i.id)).toEqual(['a', 'b', 'c']);
  });

  it('returns an empty array when the allowed set matches nothing (all checkboxes off)', () => {
    expect(filterByKey(items, (i) => i.lang, new Set<string>())).toEqual([]);
  });

  it('works identically for a node-type filter (structure graph)', () => {
    const nodes = [
      { id: '1', type: 'directory' },
      { id: '2', type: 'file' },
      { id: '3', type: 'symlink' },
    ];
    const result = filterByKey(nodes, (n) => n.type, new Set(['file', 'symlink']));
    expect(result.map((n) => n.id)).toEqual(['2', '3']);
  });

  it('works identically for an extension filter', () => {
    const files = [
      { id: '1', extension: 'ts' },
      { id: '2', extension: 'py' },
      { id: '3', extension: 'ts' },
    ];
    const result = filterByKey(files, (f) => f.extension, new Set(['ts']));
    expect(result.map((f) => f.id)).toEqual(['1', '3']);
  });
});

describe('filterToIds', () => {
  it('keeps only items whose id is in the allowed set', () => {
    const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    expect(filterToIds(items, new Set(['a', 'c']))).toEqual([{ id: 'a' }, { id: 'c' }]);
  });

  it('returns an empty array when nothing matches', () => {
    expect(filterToIds([{ id: 'a' }], new Set(['z']))).toEqual([]);
  });
});

describe('getCyclicNodeIds', () => {
  it('unions node ids across every cycle group', () => {
    const cycles = [
      ['A', 'B', 'C'],
      ['X', 'Y'],
    ];
    expect(getCyclicNodeIds(cycles)).toEqual(new Set(['A', 'B', 'C', 'X', 'Y']));
  });

  it('returns an empty set when there are no cycles', () => {
    expect(getCyclicNodeIds([])).toEqual(new Set());
  });
});

describe('getCyclicEdgeIds', () => {
  it("matches the task's example: A -> B -> C -> A", () => {
    const cycles = [['A', 'B', 'C']];
    const edges = [
      { id: 'e1', source: 'A', target: 'B' },
      { id: 'e2', source: 'B', target: 'C' },
      { id: 'e3', source: 'C', target: 'A' },
    ];
    expect(getCyclicEdgeIds(cycles, edges)).toEqual(new Set(['e1', 'e2', 'e3']));
  });

  it('excludes an edge whose endpoints are each cyclic but in different, unrelated cycles', () => {
    const cycles = [
      ['A', 'B'],
      ['C', 'D'],
    ];
    const edges = [
      { id: 'e1', source: 'A', target: 'B' }, // within cycle 1 — cyclic
      { id: 'e2', source: 'B', target: 'C' }, // crosses cycles — not cyclic
    ];
    expect(getCyclicEdgeIds(cycles, edges)).toEqual(new Set(['e1']));
  });

  it('excludes an edge that touches a cyclic node but leads to a non-cyclic one', () => {
    const cycles = [['A', 'B']];
    const edges = [
      { id: 'e1', source: 'A', target: 'B' },
      { id: 'e2', source: 'B', target: 'D' }, // D is not part of any cycle
    ];
    expect(getCyclicEdgeIds(cycles, edges)).toEqual(new Set(['e1']));
  });
});
