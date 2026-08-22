import { describe, expect, it } from 'vitest';
import {
  findConnectedComponents,
  findShortestPath,
  getConnectedComponent,
  getIncomingNeighbors,
  getOutgoingNeighbors,
  traverseByDepth,
} from './graphTraversal';
import type { DirectedEdge } from './types';

function edge(source: string, target: string): DirectedEdge {
  return { source, target };
}

describe('getIncomingNeighbors / getOutgoingNeighbors', () => {
  const edges = [edge('A', 'B'), edge('C', 'B'), edge('B', 'D')];

  it('finds direct incoming neighbors (who imports this node)', () => {
    expect(getIncomingNeighbors('B', edges)).toEqual(new Set(['A', 'C']));
    expect(getIncomingNeighbors('A', edges)).toEqual(new Set());
  });

  it('finds direct outgoing neighbors (what this node imports)', () => {
    expect(getOutgoingNeighbors('B', edges)).toEqual(new Set(['D']));
    expect(getOutgoingNeighbors('D', edges)).toEqual(new Set());
  });
});

describe('traverseByDepth', () => {
  // AuthService -> LoginScreen, AuthService -> RegisterScreen, AuthService -> ApiClient
  // LoginScreen -> AuthProvider, RegisterScreen -> AuthProvider, ApiClient -> HttpClient
  const edges = [
    edge('AuthService', 'LoginScreen'),
    edge('AuthService', 'RegisterScreen'),
    edge('AuthService', 'ApiClient'),
    edge('LoginScreen', 'AuthProvider'),
    edge('RegisterScreen', 'AuthProvider'),
    edge('ApiClient', 'HttpClient'),
  ];

  it("matches the task's depth-1 example", () => {
    const depths = traverseByDepth('AuthService', edges, 'outgoing', 1);
    expect(new Set(depths.keys())).toEqual(
      new Set(['AuthService', 'LoginScreen', 'RegisterScreen', 'ApiClient']),
    );
  });

  it("matches the task's depth-2 example", () => {
    const depths = traverseByDepth('AuthService', edges, 'outgoing', 2);
    expect(new Set(depths.keys())).toEqual(
      new Set([
        'AuthService',
        'LoginScreen',
        'RegisterScreen',
        'ApiClient',
        'AuthProvider',
        'HttpClient',
      ]),
    );
    expect(depths.get('AuthProvider')).toBe(2);
    expect(depths.get('AuthService')).toBe(0);
  });

  it('supports unlimited depth via Infinity', () => {
    const depths = traverseByDepth('AuthService', edges, 'outgoing', Infinity);
    expect(depths.size).toBe(6);
  });

  it('supports incoming direction', () => {
    const depths = traverseByDepth('AuthProvider', edges, 'incoming', Infinity);
    expect(new Set(depths.keys())).toEqual(
      new Set(['AuthProvider', 'LoginScreen', 'RegisterScreen', 'AuthService']),
    );
  });

  it('supports "both" direction', () => {
    const depths = traverseByDepth('LoginScreen', edges, 'both', 1);
    expect(new Set(depths.keys())).toEqual(new Set(['LoginScreen', 'AuthService', 'AuthProvider']));
  });

  it('never revisits a node, so a cycle cannot cause an infinite loop', () => {
    const cyclic = [edge('A', 'B'), edge('B', 'C'), edge('C', 'A')];
    const depths = traverseByDepth('A', cyclic, 'outgoing', Infinity);
    expect(depths.size).toBe(3);
  });

  it('returns just the start node when it has no edges', () => {
    const depths = traverseByDepth('Isolated', [], 'outgoing', Infinity);
    expect(depths).toEqual(new Map([['Isolated', 0]]));
  });
});

describe('findShortestPath', () => {
  it("matches the task's example: LoginScreen -> AuthService -> ApiClient -> DatabaseClient", () => {
    const edges = [
      edge('LoginScreen', 'AuthService'),
      edge('AuthService', 'ApiClient'),
      edge('ApiClient', 'DatabaseClient'),
      edge('ApiClient', 'Logger'), // a distractor edge — shouldn't be on the shortest path
    ];
    expect(findShortestPath('LoginScreen', 'DatabaseClient', edges)).toEqual([
      'LoginScreen',
      'AuthService',
      'ApiClient',
      'DatabaseClient',
    ]);
  });

  it('finds the shorter of two routes', () => {
    const edges = [
      edge('A', 'B'),
      edge('B', 'C'),
      edge('C', 'D'), // A -> B -> C -> D (length 3)
      edge('A', 'D'), // A -> D directly (length 1) — should win
    ];
    expect(findShortestPath('A', 'D', edges)).toEqual(['A', 'D']);
  });

  it('returns undefined when no directed path exists', () => {
    const edges = [edge('A', 'B')]; // only A -> B, nothing reaches C
    expect(findShortestPath('A', 'C', edges)).toBeUndefined();
  });

  it('respects edge direction — a reverse-only route does not count', () => {
    const edges = [edge('B', 'A')]; // B imports A, not the other way around
    expect(findShortestPath('A', 'B', edges)).toBeUndefined();
  });

  it('returns a single-element path when from === to', () => {
    expect(findShortestPath('A', 'A', [edge('A', 'B')])).toEqual(['A']);
  });

  it('does not get stuck in an infinite loop on a cyclic graph', () => {
    const edges = [edge('A', 'B'), edge('B', 'C'), edge('C', 'A'), edge('C', 'D')];
    expect(findShortestPath('A', 'D', edges)).toEqual(['A', 'B', 'C', 'D']);
  });
});

describe('findConnectedComponents / getConnectedComponent', () => {
  it("separates independent subsystems, matching the task's example", () => {
    const nodeIds = [
      'LoginScreen',
      'AuthService',
      'AnalyticsTracker',
      'AnalyticsReporter',
      'PaymentGateway',
    ];
    const edges = [
      edge('LoginScreen', 'AuthService'),
      edge('AnalyticsTracker', 'AnalyticsReporter'),
      // PaymentGateway has no edges — its own singleton component.
    ];

    const components = findConnectedComponents(nodeIds, edges);

    expect(components).toHaveLength(3);
    const sorted = components.map((c) => [...c].sort());
    expect(sorted).toEqual(
      expect.arrayContaining([
        ['AuthService', 'LoginScreen'],
        ['AnalyticsReporter', 'AnalyticsTracker'],
        ['PaymentGateway'],
      ]),
    );
  });

  it('treats edge direction as irrelevant for grouping', () => {
    const nodeIds = ['A', 'B'];
    const edges = [edge('B', 'A')]; // B -> A, still the same component as A -> B would be
    expect(findConnectedComponents(nodeIds, edges)).toEqual([['A', 'B']]);
  });

  it('getConnectedComponent isolates just the neighborhood of one node', () => {
    const nodeIds = ['A', 'B', 'C', 'D'];
    const edges = [edge('A', 'B'), edge('C', 'D')];
    expect(getConnectedComponent('A', nodeIds, edges)).toEqual(new Set(['A', 'B']));
    expect(getConnectedComponent('D', nodeIds, edges)).toEqual(new Set(['C', 'D']));
  });

  it('getConnectedComponent returns an empty set for an unknown node', () => {
    expect(getConnectedComponent('ghost', ['A'], [])).toEqual(new Set());
  });
});
