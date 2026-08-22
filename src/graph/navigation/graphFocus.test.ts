import { describe, expect, it } from 'vitest';
import { computeFocus, depthLimitToMaxDepth } from './graphFocus';
import type { DirectedEdge } from './types';

describe('depthLimitToMaxDepth', () => {
  it('converts "all" to Infinity and numeric limits to themselves', () => {
    expect(depthLimitToMaxDepth('all')).toBe(Infinity);
    expect(depthLimitToMaxDepth(1)).toBe(1);
    expect(depthLimitToMaxDepth(4)).toBe(4);
  });
});

describe('computeFocus', () => {
  const edges: DirectedEdge[] = [
    { source: 'AuthService', target: 'LoginScreen' },
    { source: 'AuthService', target: 'ApiClient' },
    { source: 'ApiClient', target: 'HttpClient' },
  ];

  it('isolates a bounded-depth outgoing neighborhood', () => {
    const result = computeFocus('AuthService', edges, { direction: 'outgoing', depth: 1 });
    expect(result.nodeIds).toEqual(new Set(['AuthService', 'LoginScreen', 'ApiClient']));
    expect(result.depths.get('AuthService')).toBe(0);
    expect(result.depths.get('LoginScreen')).toBe(1);
  });

  it('isolates an unlimited-depth neighborhood with depth "all"', () => {
    const result = computeFocus('AuthService', edges, { direction: 'outgoing', depth: 'all' });
    expect(result.nodeIds).toEqual(
      new Set(['AuthService', 'LoginScreen', 'ApiClient', 'HttpClient']),
    );
  });

  it('supports incoming and both directions', () => {
    expect(
      computeFocus('ApiClient', edges, { direction: 'incoming', depth: 'all' }).nodeIds,
    ).toEqual(new Set(['ApiClient', 'AuthService']));
    expect(computeFocus('ApiClient', edges, { direction: 'both', depth: 1 }).nodeIds).toEqual(
      new Set(['ApiClient', 'AuthService', 'HttpClient']),
    );
  });
});
