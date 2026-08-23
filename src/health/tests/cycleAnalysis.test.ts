import { describe, expect, it } from 'vitest';
import { analyzeCycles } from '../cycleAnalysis';
import { depNode } from './fixtures';

const nodesById = new Map([
  ['a', depNode('a', 'a.ts')],
  ['b', depNode('b', 'b.ts')],
  ['c', depNode('c', 'c.ts')],
  ['d', depNode('d', 'd.ts')],
]);

describe('analyzeCycles', () => {
  it('reports no cycles when none exist', () => {
    const result = analyzeCycles([], nodesById, 4);
    expect(result).toEqual({
      cycleCount: 0,
      largestCycleSize: 0,
      filesInCycles: 0,
      cycleDensity: 0,
      cycles: [],
    });
  });

  it('summarizes a single cycle, resolving node ids to real paths', () => {
    const result = analyzeCycles([['a', 'b']], nodesById, 4);
    expect(result.cycleCount).toBe(1);
    expect(result.largestCycleSize).toBe(2);
    expect(result.filesInCycles).toBe(2);
    expect(result.cycleDensity).toBe(0.5);
    expect(result.cycles).toEqual([{ nodeIds: ['a', 'b'], paths: ['a.ts', 'b.ts'], size: 2 }]);
  });

  it('handles multiple separate SCCs', () => {
    const result = analyzeCycles(
      [
        ['a', 'b'],
        ['c', 'd'],
      ],
      nodesById,
      4,
    );
    expect(result.cycleCount).toBe(2);
    expect(result.filesInCycles).toBe(4);
    expect(result.cycleDensity).toBe(1);
  });

  it('reports the largest cycle size among several', () => {
    const result = analyzeCycles(
      [
        ['a', 'b'],
        ['a', 'b', 'c', 'd'],
      ],
      nodesById,
      4,
    );
    expect(result.largestCycleSize).toBe(4);
    // filesInCycles counts distinct files, not sum of cycle sizes.
    expect(result.filesInCycles).toBe(4);
  });

  it('reports cycleDensity as 0 when there are no source files, avoiding division by zero', () => {
    const result = analyzeCycles([['a', 'b']], nodesById, 0);
    expect(result.cycleDensity).toBe(0);
  });

  it('falls back to the raw id when a cycle member has no known path', () => {
    const result = analyzeCycles([['a', 'unknown-id']], nodesById, 2);
    expect(result.cycles[0].paths).toEqual(['a.ts', 'unknown-id']);
  });
});
