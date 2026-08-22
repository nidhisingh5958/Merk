import { describe, expect, it } from 'vitest';
import { ReverseDependencyIndex } from '../ReverseDependencyIndex';

describe('ReverseDependencyIndex — add dependency', () => {
  it('records an edge in both directions', () => {
    const index = new ReverseDependencyIndex();
    index.addEdge('A', 'B');

    expect(index.getDependents('B')).toEqual(new Set(['A']));
    expect(index.getDependencies('A')).toEqual(new Set(['B']));
  });

  it('matches the task example: A->B, C->B, D->C', () => {
    const index = new ReverseDependencyIndex();
    index.addEdge('A', 'B');
    index.addEdge('C', 'B');
    index.addEdge('D', 'C');

    expect(index.getDependents('B')).toEqual(new Set(['A', 'C']));
    expect(index.getDependents('C')).toEqual(new Set(['D']));
    expect(index.getDependents('A')).toEqual(new Set());
  });
});

describe('ReverseDependencyIndex — remove dependency', () => {
  it('removes exactly one edge without affecting others', () => {
    const index = new ReverseDependencyIndex();
    index.addEdge('A', 'B');
    index.addEdge('C', 'B');

    index.removeEdge('A', 'B');

    expect(index.getDependents('B')).toEqual(new Set(['C']));
    expect(index.getDependencies('A')).toEqual(new Set());
  });

  it('is a no-op for an edge that does not exist', () => {
    const index = new ReverseDependencyIndex();
    index.addEdge('A', 'B');

    index.removeEdge('A', 'Z');

    expect(index.getDependents('B')).toEqual(new Set(['A']));
  });
});

describe('ReverseDependencyIndex — update dependencies', () => {
  it("replaces a source's whole target set, adding new and removing stale edges", () => {
    const index = new ReverseDependencyIndex();
    index.addEdge('A', 'B');
    index.addEdge('A', 'C');

    index.updateSourceDependencies('A', ['C', 'D']); // B dropped, D added, C kept

    expect(index.getDependencies('A')).toEqual(new Set(['C', 'D']));
    expect(index.getDependents('B')).toEqual(new Set());
    expect(index.getDependents('C')).toEqual(new Set(['A']));
    expect(index.getDependents('D')).toEqual(new Set(['A']));
  });

  it('handles going from some dependencies to none', () => {
    const index = new ReverseDependencyIndex();
    index.addEdge('A', 'B');

    index.updateSourceDependencies('A', []);

    expect(index.getDependencies('A')).toEqual(new Set());
    expect(index.getDependents('B')).toEqual(new Set());
  });
});

describe('ReverseDependencyIndex — find dependents', () => {
  it('returns an empty set for a node with no dependents', () => {
    const index = new ReverseDependencyIndex();
    expect(index.getDependents('nothing-imports-this')).toEqual(new Set());
  });
});

describe('ReverseDependencyIndex — remove file', () => {
  it('removes a file as both a source and a target', () => {
    const index = new ReverseDependencyIndex();
    index.addEdge('A', 'B'); // A imports B
    index.addEdge('B', 'C'); // B imports C

    index.removeFile('B');

    expect(index.getDependents('B')).toEqual(new Set()); // nobody imports B anymore (as far as the index knows)
    expect(index.getDependencies('A')).toEqual(new Set()); // A no longer shows B as a dependency
    expect(index.getDependents('C')).toEqual(new Set()); // B's own edge to C is gone too
  });

  it('is a no-op for a file with no recorded edges', () => {
    const index = new ReverseDependencyIndex();
    index.addEdge('A', 'B');

    index.removeFile('unrelated');

    expect(index.getDependents('B')).toEqual(new Set(['A']));
  });
});
