import { describe, expect, it } from 'vitest';
import { detectArchitecture } from '../ArchitectureDetector';
import type { FrameworkDetectionResult } from '../types';
import {
  buildCleanArchitectureRoot,
  cleanArchitectureDependencyGraph,
  depEdge,
  depNode,
  dirNode,
  emptyDependencyGraph,
  fileNode,
  projectRoot,
} from './fixtures';

const unknownFramework: FrameworkDetectionResult = { framework: 'unknown', evidence: [] };
const flutterFramework: FrameworkDetectionResult = {
  framework: 'flutter',
  evidence: [{ description: 'pubspec.yaml found', relatedPaths: [] }],
};

describe('detectArchitecture — Clean Architecture', () => {
  it('classifies a presentation/domain/data(+core) tree with matching dependency direction as Clean Architecture', () => {
    const root = buildCleanArchitectureRoot();
    const graph = cleanArchitectureDependencyGraph();
    const result = detectArchitecture(root, graph, flutterFramework);

    expect(result.architecture).toBe('clean-architecture');
    expect(result.confidence).toBe('high');
    expect(result.layers.map((l) => l.role).sort()).toEqual([
      'core',
      'data',
      'domain',
      'presentation',
    ]);
    expect(result.warnings).toEqual([]);
    // domain -> core isn't counted: 'core' is an optional role, not part of
    // clean-architecture's defined order — only presentation->domain and
    // domain->data are measured.
    expect(result.directionConsistency).toEqual({ matchingEdges: 2, violatingEdges: 0 });
    expect(result.evidence.some((e) => e.type === 'folder-structure')).toBe(true);
    expect(result.evidence.some((e) => e.type === 'dependency-direction')).toBe(true);
    expect(result.explanation).toContain('Clean Architecture');
    expect(result.rootId).toBe(root.id);
    expect(result.framework).toBe('flutter');
  });

  it('still classifies correctly without a dependency graph, just with a lower score', () => {
    const root = buildCleanArchitectureRoot();
    const result = detectArchitecture(root, undefined, unknownFramework);
    expect(result.architecture).toBe('clean-architecture');
    expect(result.evidence.some((e) => e.type === 'dependency-direction')).toBe(false);
  });

  it('flags a presentation -> data edge that skips domain as a boundary violation', () => {
    const root = buildCleanArchitectureRoot();
    const graph = cleanArchitectureDependencyGraph();
    const violatingGraph = {
      ...graph,
      edges: [
        ...graph.edges,
        depEdge('root:lib/presentation/login_screen.dart', 'root:lib/data/auth_repository.dart'),
      ],
    };
    const result = detectArchitecture(root, violatingGraph, flutterFramework);
    expect(result.architecture).toBe('clean-architecture');
    const violation = result.warnings.find((w) => w.type === 'boundary-violation');
    expect(violation).toBeDefined();
    expect(violation!.message).toContain('presentation');
    expect(violation!.message).toContain('data');
    expect(result.explanation).toContain('do not match the expected direction');
  });

  it('flags a full presentation -> domain -> data -> presentation cycle', () => {
    const root = buildCleanArchitectureRoot();
    const graph = cleanArchitectureDependencyGraph();
    const cyclicGraph = {
      ...graph,
      edges: [
        ...graph.edges,
        depEdge('root:lib/data/auth_repository.dart', 'root:lib/presentation/login_screen.dart'),
      ],
    };
    const result = detectArchitecture(root, cyclicGraph, flutterFramework);
    const cycleWarning = result.warnings.find((w) => w.type === 'layer-cycle');
    expect(cycleWarning).toBeDefined();
    expect(cycleWarning!.message).toContain('Potential architectural cycle');
  });
});

describe('detectArchitecture — MVC', () => {
  it('classifies a models/views/controllers tree as MVC', () => {
    const root = projectRoot('root', [
      dirNode('root:models', 'models', 'models', [
        fileNode('root:models/user_model.ts', 'UserModel.ts', 'models/UserModel.ts'),
      ]),
      dirNode('root:views', 'views', 'views', [
        fileNode('root:views/login_view.ts', 'LoginView.ts', 'views/LoginView.ts'),
      ]),
      dirNode('root:controllers', 'controllers', 'controllers', [
        fileNode(
          'root:controllers/auth_controller.ts',
          'AuthController.ts',
          'controllers/AuthController.ts',
        ),
      ]),
    ]);
    const result = detectArchitecture(root, undefined, unknownFramework);
    expect(result.architecture).toBe('mvc');
    expect(result.layers.map((l) => l.role).sort()).toEqual(['controllers', 'models', 'views']);
    // MVC has no defined direction order, so there's nothing to measure.
    expect(result.directionConsistency).toBeUndefined();
  });
});

describe('detectArchitecture — MVVM', () => {
  it('classifies a views/viewmodels/models tree with matching direction as MVVM', () => {
    const root = projectRoot('root', [
      dirNode('root:views', 'views', 'views', [
        fileNode('v1', 'LoginView.ts', 'views/LoginView.ts'),
      ]),
      dirNode('root:viewmodels', 'viewmodels', 'viewmodels', [
        fileNode('vm1', 'AuthViewModel.ts', 'viewmodels/AuthViewModel.ts'),
      ]),
      dirNode('root:models', 'models', 'models', [fileNode('m1', 'User.ts', 'models/User.ts')]),
    ]);
    const graph = {
      ...emptyDependencyGraph(),
      nodes: [
        depNode('v1', 'views/LoginView.ts'),
        depNode('vm1', 'viewmodels/AuthViewModel.ts'),
        depNode('m1', 'models/User.ts'),
      ],
      edges: [depEdge('v1', 'vm1'), depEdge('vm1', 'm1')],
    };
    const result = detectArchitecture(root, graph, unknownFramework);
    expect(result.architecture).toBe('mvvm');
  });
});

describe('detectArchitecture — Layered', () => {
  it('classifies a controllers/services/repositories(+models) tree as Layered', () => {
    const root = projectRoot('root', [
      dirNode('root:controllers', 'controllers', 'controllers'),
      dirNode('root:services', 'services', 'services'),
      dirNode('root:repositories', 'repositories', 'repositories'),
      dirNode('root:models', 'models', 'models'),
    ]);
    const result = detectArchitecture(root, undefined, unknownFramework);
    expect(result.architecture).toBe('layered');
    expect(result.layers.map((l) => l.role).sort()).toEqual([
      'controllers',
      'models',
      'repositories',
      'services',
    ]);
  });
});

describe('detectArchitecture — Hexagonal', () => {
  it('classifies a ports/adapters(+domain) tree as Hexagonal', () => {
    const root = projectRoot('root', [
      dirNode('root:domain', 'domain', 'domain', [fileNode('d1', 'Order.ts', 'domain/Order.ts')]),
      dirNode('root:ports', 'ports', 'ports', [
        fileNode('p1', 'OrderPort.ts', 'ports/OrderPort.ts'),
      ]),
      dirNode('root:adapters', 'adapters', 'adapters', [
        fileNode('a1', 'OrderAdapter.ts', 'adapters/OrderAdapter.ts'),
      ]),
    ]);
    const graph = {
      ...emptyDependencyGraph(),
      nodes: [
        depNode('d1', 'domain/Order.ts'),
        depNode('p1', 'ports/OrderPort.ts'),
        depNode('a1', 'adapters/OrderAdapter.ts'),
      ],
      edges: [depEdge('a1', 'p1'), depEdge('p1', 'd1')],
    };
    const result = detectArchitecture(root, graph, unknownFramework);
    expect(result.architecture).toBe('hexagonal');
  });
});

describe('detectArchitecture — Feature-First', () => {
  it('classifies a features/ tree whose modules each have their own layering as Feature-First', () => {
    const root = projectRoot('root', [
      dirNode('root:features', 'features', 'features', [
        dirNode('root:features/auth', 'auth', 'features/auth', [
          dirNode('root:features/auth/presentation', 'presentation', 'features/auth/presentation'),
          dirNode('root:features/auth/domain', 'domain', 'features/auth/domain'),
        ]),
        dirNode('root:features/profile', 'profile', 'features/profile', [
          dirNode(
            'root:features/profile/presentation',
            'presentation',
            'features/profile/presentation',
          ),
          dirNode('root:features/profile/data', 'data', 'features/profile/data'),
        ]),
      ]),
    ]);
    const result = detectArchitecture(root, undefined, unknownFramework);
    expect(result.architecture).toBe('feature-first');
    expect(result.layers.map((l) => l.name).sort()).toEqual(['auth', 'profile']);
  });
});

describe('detectArchitecture — Repository/Service fallback', () => {
  it('classifies repositories+services (without controllers) as Repository/Service, capped below the more specific patterns', () => {
    const root = projectRoot('root', [
      dirNode('root:repositories', 'repositories', 'repositories'),
      dirNode('root:services', 'services', 'services'),
    ]);
    const result = detectArchitecture(root, undefined, unknownFramework);
    expect(result.architecture).toBe('repository-service');
    expect(result.score).toBeLessThanOrEqual(70);
  });
});

describe('detectArchitecture — Mixed/Unknown', () => {
  it('does not force a classification when no recognizable layering exists', () => {
    const root = projectRoot('root', [
      fileNode('1', 'index.ts', 'index.ts'),
      dirNode('root:utils', 'utils', 'utils'),
    ]);
    const result = detectArchitecture(root, undefined, unknownFramework);
    expect(result.architecture).toBe('mixed-unknown');
    expect(result.confidence).toBe('low');
    expect(result.layers).toEqual([]);
    expect(result.explanation).toContain('could not identify a dominant architecture pattern');
    expect(result.directionConsistency).toBeUndefined();
  });
});

describe('detectArchitecture — alternatives', () => {
  it('lists a weaker competing pattern as an alternative, excluding the winner', () => {
    const root = projectRoot('root', [
      dirNode('root:lib', 'lib', 'lib', [
        dirNode('root:lib/presentation', 'presentation', 'lib/presentation'),
        dirNode('root:lib/domain', 'domain', 'lib/domain'),
        dirNode('root:lib/data', 'data', 'lib/data'),
        dirNode('root:lib/models', 'models', 'lib/models'),
        dirNode('root:lib/views', 'views', 'lib/views'),
        dirNode('root:lib/controllers', 'controllers', 'lib/controllers'),
      ]),
    ]);
    const result = detectArchitecture(root, undefined, flutterFramework);
    expect(result.architecture).toBe('clean-architecture'); // flutter-compatible bonus tips the balance
    const alternativeArchitectures = result.alternatives.map((a) => a.architecture);
    expect(alternativeArchitectures).toContain('mvc');
    expect(alternativeArchitectures).not.toContain('clean-architecture');
    // alternatives sorted descending by score
    for (let i = 1; i < result.alternatives.length; i++) {
      expect(result.alternatives[i - 1].score).toBeGreaterThanOrEqual(result.alternatives[i].score);
    }
  });
});

describe('detectArchitecture — multi-root independence', () => {
  it('never mixes another root’s nodes into this root’s layers or dependency evidence, even given a combined multi-root dependency graph', () => {
    const rootA = buildCleanArchitectureRoot('rootA');
    const graphA = cleanArchitectureDependencyGraph('rootA');
    const graphB = cleanArchitectureDependencyGraph('rootB');
    // A single combined graph across both roots — exactly what
    // IncrementalAnalyzer.analyzeAll(allRoots) produces in GraphViewPanel.
    const combinedGraph = {
      ...graphA,
      nodes: [...graphA.nodes, ...graphB.nodes],
      edges: [...graphA.edges, ...graphB.edges],
    };

    const result = detectArchitecture(rootA, combinedGraph, unknownFramework);

    expect(result.rootId).toBe('rootA');
    expect(result.layers.every((l) => l.nodeIds.every((id) => id.startsWith('rootA:')))).toBe(true);
    // Same evidence/score as analyzing rootA with only its own graph —
    // rootB's presence in the combined graph must not add or remove
    // dependency-direction evidence.
    const isolatedResult = detectArchitecture(rootA, graphA, unknownFramework);
    expect(result.score).toBe(isolatedResult.score);
  });
});
