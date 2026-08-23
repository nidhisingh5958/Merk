import type { ArchitectureAnalysis } from '../../architecture/types';
import type { DependencyEdge, DependencyGraph, DependencyNode } from '../../dependencies/types';
import type { ProjectNode, ProjectRoot } from '../../scanner/types';

export const ROOT_ID = 'root';

export function fileNode(id: string, name: string, path: string): ProjectNode {
  return { id, name, path, type: 'file', extension: name.split('.').pop() };
}
export function dirNode(
  id: string,
  name: string,
  path: string,
  children: ProjectNode[] = [],
): ProjectNode {
  return { id, name, path, type: 'directory', children };
}
export function projectRoot(children: ProjectNode[], name = 'demo-app'): ProjectRoot {
  return { id: ROOT_ID, name, path: '', type: 'directory', rootIndex: 0, children };
}
export function depNode(id: string, path: string): DependencyNode {
  return { id, path, language: 'typescript', label: path.split('/').pop() ?? path };
}
export function depEdge(source: string, target: string): DependencyEdge {
  return { id: `${source}->${target}`, source, target, importType: 'import', specifier: '' };
}

export function emptyDependencyGraph(): DependencyGraph {
  return {
    nodes: [],
    edges: [],
    unresolvedDependencies: [],
    cycles: [],
    stats: {
      filesAnalyzed: 0,
      dependenciesFound: 0,
      resolvedDependencies: 0,
      unresolvedDependencies: 0,
      circularDependencyCount: 0,
    },
    analyzedAt: new Date().toISOString(),
  };
}

const id = (path: string): string => `${ROOT_ID}:${path}`;

/**
 * A small realistic project: AuthService is a hub (many incoming), there
 * is one 2-file cycle (CacheA <-> CacheB), one entry-point-shaped isolated
 * file (index.ts), and one genuinely isolated non-entry file (Orphan.ts).
 */
export function buildHubAndCycleProject(): {
  root: ProjectRoot;
  graph: DependencyGraph;
} {
  const authService = id('src/services/AuthService.ts');
  const consumers = ['LoginScreen', 'ProfileScreen', 'SettingsScreen', 'AdminPanel'].map((name) =>
    id(`src/screens/${name}.ts`),
  );
  const apiClient = id('src/services/ApiClient.ts');
  const cacheA = id('src/cache/CacheA.ts');
  const cacheB = id('src/cache/CacheB.ts');
  const indexFile = id('index.ts');
  const orphanFile = id('src/utils/Orphan.ts');

  const nodes: DependencyNode[] = [
    depNode(authService, 'src/services/AuthService.ts'),
    ...consumers.map((c, i) =>
      depNode(
        c,
        `src/screens/${['LoginScreen', 'ProfileScreen', 'SettingsScreen', 'AdminPanel'][i]}.ts`,
      ),
    ),
    depNode(apiClient, 'src/services/ApiClient.ts'),
    depNode(cacheA, 'src/cache/CacheA.ts'),
    depNode(cacheB, 'src/cache/CacheB.ts'),
    depNode(indexFile, 'index.ts'),
    depNode(orphanFile, 'src/utils/Orphan.ts'),
  ];

  const edges: DependencyEdge[] = [
    ...consumers.map((c) => depEdge(c, authService)),
    depEdge(authService, apiClient),
    depEdge(cacheA, cacheB),
    depEdge(cacheB, cacheA),
  ];

  const graph: DependencyGraph = {
    ...emptyDependencyGraph(),
    nodes,
    edges,
    cycles: [[cacheA, cacheB]],
  };

  const root = projectRoot([
    fileNode(indexFile, 'index.ts', 'index.ts'),
    dirNode(id('src'), 'src', 'src', [
      dirNode(id('src/services'), 'services', 'src/services', [
        fileNode(authService, 'AuthService.ts', 'src/services/AuthService.ts'),
        fileNode(apiClient, 'ApiClient.ts', 'src/services/ApiClient.ts'),
      ]),
      dirNode(id('src/screens'), 'screens', 'src/screens', [
        fileNode(consumers[0], 'LoginScreen.ts', 'src/screens/LoginScreen.ts'),
        fileNode(consumers[1], 'ProfileScreen.ts', 'src/screens/ProfileScreen.ts'),
        fileNode(consumers[2], 'SettingsScreen.ts', 'src/screens/SettingsScreen.ts'),
        fileNode(consumers[3], 'AdminPanel.ts', 'src/screens/AdminPanel.ts'),
      ]),
      dirNode(id('src/cache'), 'cache', 'src/cache', [
        fileNode(cacheA, 'CacheA.ts', 'src/cache/CacheA.ts'),
        fileNode(cacheB, 'CacheB.ts', 'src/cache/CacheB.ts'),
      ]),
      dirNode(id('src/utils'), 'utils', 'src/utils', [
        fileNode(orphanFile, 'Orphan.ts', 'src/utils/Orphan.ts'),
      ]),
    ]),
  ]);

  return { root, graph };
}

export function buildCleanArchitectureAnalysis(
  overrides: Partial<ArchitectureAnalysis> = {},
): ArchitectureAnalysis {
  return {
    rootId: ROOT_ID,
    rootName: 'demo-app',
    architecture: 'clean-architecture',
    confidence: 'high',
    score: 85,
    evidence: [],
    layers: [],
    framework: 'react',
    frameworkEvidence: [],
    warnings: [],
    alternatives: [],
    directionConsistency: { matchingEdges: 8, violatingEdges: 2 },
    explanation: 'This project appears to use Clean Architecture.',
    analyzedAt: new Date().toISOString(),
    ...overrides,
  };
}
