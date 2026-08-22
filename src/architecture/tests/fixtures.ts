import type { DependencyEdge, DependencyGraph, DependencyNode } from '../../dependencies/types';
import type { ProjectNode, ProjectRoot } from '../../scanner/types';

/** Shared tree-building helpers for architecture tests — mirrors the style
 * already established in scanner/treeUpdater.test.ts, extended with a
 * couple of realistic whole-tree builders (Clean Architecture-shaped,
 * MVC-shaped, ...) reused across ArchitectureDetector.test.ts's many
 * pattern-specific cases. */

export function fileNode(id: string, name: string, path: string, extension?: string): ProjectNode {
  return { id, name, path, type: 'file', extension: extension ?? name.split('.').pop() };
}

export function dirNode(
  id: string,
  name: string,
  path: string,
  children: ProjectNode[] = [],
): ProjectNode {
  return { id, name, path, type: 'directory', children };
}

export function projectRoot(id: string, children: ProjectNode[] = [], name = 'root'): ProjectRoot {
  return { id, name, path: '', type: 'directory', rootIndex: 0, children };
}

export function depNode(
  id: string,
  path: string,
  language: DependencyNode['language'] = 'typescript',
): DependencyNode {
  return { id, path, language, label: path.split('/').pop() ?? path };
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

/**
 * A textbook Clean Architecture tree under lib/ (Flutter-shaped, matching
 * the task's own example): lib/{presentation,domain,data,core}, each with
 * one file, plus pubspec.yaml at the root so framework detection resolves
 * to Flutter.
 */
export function buildCleanArchitectureRoot(rootId = 'root'): ProjectRoot {
  return projectRoot(rootId, [
    fileNode(`${rootId}:pubspec.yaml`, 'pubspec.yaml', 'pubspec.yaml'),
    dirNode(`${rootId}:lib`, 'lib', 'lib', [
      dirNode(`${rootId}:lib/presentation`, 'presentation', 'lib/presentation', [
        fileNode(
          `${rootId}:lib/presentation/login_screen.dart`,
          'login_screen.dart',
          'lib/presentation/login_screen.dart',
        ),
      ]),
      dirNode(`${rootId}:lib/domain`, 'domain', 'lib/domain', [
        fileNode(
          `${rootId}:lib/domain/auth_usecase.dart`,
          'auth_usecase.dart',
          'lib/domain/auth_usecase.dart',
        ),
      ]),
      dirNode(`${rootId}:lib/data`, 'data', 'lib/data', [
        fileNode(
          `${rootId}:lib/data/auth_repository.dart`,
          'auth_repository.dart',
          'lib/data/auth_repository.dart',
        ),
      ]),
      dirNode(`${rootId}:lib/core`, 'core', 'lib/core', [
        fileNode(`${rootId}:lib/core/result.dart`, 'result.dart', 'lib/core/result.dart'),
      ]),
    ]),
  ]);
}

export function cleanArchitectureDependencyGraph(rootId = 'root'): DependencyGraph {
  const presentation = `${rootId}:lib/presentation/login_screen.dart`;
  const domain = `${rootId}:lib/domain/auth_usecase.dart`;
  const data = `${rootId}:lib/data/auth_repository.dart`;
  const core = `${rootId}:lib/core/result.dart`;
  return {
    ...emptyDependencyGraph(),
    nodes: [
      depNode(presentation, 'lib/presentation/login_screen.dart', 'dart'),
      depNode(domain, 'lib/domain/auth_usecase.dart', 'dart'),
      depNode(data, 'lib/data/auth_repository.dart', 'dart'),
      depNode(core, 'lib/core/result.dart', 'dart'),
    ],
    edges: [depEdge(presentation, domain), depEdge(domain, data), depEdge(domain, core)],
  };
}
