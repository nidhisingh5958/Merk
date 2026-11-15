import { describe, expect, it } from 'vitest';
import {
  buildLayerGroups,
  buildLayersFromGroup,
  computeFeatureEncapsulation,
  detectFeatureFirst,
  selectBestGroup,
} from '../layerDetection';
import { ARCHITECTURE_PATTERNS } from '../architecturePatterns';
import { findLayerDirectories, ROLE_LABELS } from '../layerRoles';
import { buildCleanArchitectureRoot, depEdge, dirNode, fileNode, projectRoot } from './fixtures';

const cleanDef = ARCHITECTURE_PATTERNS.find((d) => d.pattern === 'clean-architecture')!;

describe('buildLayerGroups + selectBestGroup', () => {
  it('finds the sibling group satisfying a pattern’s required roles', () => {
    const root = buildCleanArchitectureRoot();
    const groups = buildLayerGroups(findLayerDirectories(root));
    const best = selectBestGroup(groups, cleanDef);
    expect(best).toBeDefined();
    expect([...best!.roles.keys()].sort()).toEqual(['core', 'data', 'domain', 'presentation']);
  });

  it('returns undefined when a required role is missing', () => {
    const root = projectRoot('root', [
      dirNode('root:presentation', 'presentation', 'presentation'),
      dirNode('root:domain', 'domain', 'domain'),
      // no "data" directory
    ]);
    const groups = buildLayerGroups(findLayerDirectories(root));
    expect(selectBestGroup(groups, cleanDef)).toBeUndefined();
  });

  it('prefers the shallowest qualifying group when several exist', () => {
    const root = projectRoot('root', [
      dirNode('root:lib', 'lib', 'lib', [
        dirNode('root:lib/presentation', 'presentation', 'lib/presentation'),
        dirNode('root:lib/domain', 'domain', 'lib/domain'),
        dirNode('root:lib/data', 'data', 'lib/data'),
        // a deeper, unrelated nested clean-architecture-shaped subtree
        dirNode('root:lib/legacy', 'legacy', 'lib/legacy', [
          dirNode('root:lib/legacy/presentation', 'presentation', 'lib/legacy/presentation'),
          dirNode('root:lib/legacy/domain', 'domain', 'lib/legacy/domain'),
          dirNode('root:lib/legacy/data', 'data', 'lib/legacy/data'),
        ]),
      ]),
    ]);
    const groups = buildLayerGroups(findLayerDirectories(root));
    const best = selectBestGroup(groups, cleanDef);
    expect(best!.parentPath).toBe('lib');
  });

  it('breaks a depth tie in favor of the group with more optional roles present', () => {
    const root = projectRoot('root', [
      dirNode('root:moduleA', 'moduleA', 'moduleA', [
        dirNode('root:moduleA/presentation', 'presentation', 'moduleA/presentation'),
        dirNode('root:moduleA/domain', 'domain', 'moduleA/domain'),
        dirNode('root:moduleA/data', 'data', 'moduleA/data'),
        // no "core" — satisfies clean-architecture's required roles only
      ]),
      dirNode('root:moduleB', 'moduleB', 'moduleB', [
        dirNode('root:moduleB/presentation', 'presentation', 'moduleB/presentation'),
        dirNode('root:moduleB/domain', 'domain', 'moduleB/domain'),
        dirNode('root:moduleB/data', 'data', 'moduleB/data'),
        dirNode('root:moduleB/core', 'core', 'moduleB/core'), // the optional role
      ]),
    ]);
    const groups = buildLayerGroups(findLayerDirectories(root));
    const best = selectBestGroup(groups, cleanDef);
    expect(best!.parentPath).toBe('moduleB');
  });
});

describe('buildLayersFromGroup', () => {
  it('maps each role to a Layer with real node ids covering the whole subtree', () => {
    const root = buildCleanArchitectureRoot();
    const groups = buildLayerGroups(findLayerDirectories(root));
    const best = selectBestGroup(groups, cleanDef)!;
    const layers = buildLayersFromGroup(best, ROLE_LABELS);
    const presentation = layers.find((l) => l.role === 'presentation')!;
    expect(presentation.name).toBe('Presentation');
    expect(presentation.paths).toEqual(['lib/presentation']);
    expect(presentation.nodeIds).toContain('root:lib/presentation');
    expect(presentation.nodeIds).toContain('root:lib/presentation/login_screen.dart');
  });

  it('supports a layer whose directory has multiple files (multiple paths worth of nodes)', () => {
    const root = projectRoot('root', [
      dirNode('root:presentation', 'presentation', 'presentation', [
        fileNode('root:presentation/a.ts', 'a.ts', 'presentation/a.ts'),
        fileNode('root:presentation/b.ts', 'b.ts', 'presentation/b.ts'),
      ]),
      dirNode('root:domain', 'domain', 'domain'),
      dirNode('root:data', 'data', 'data'),
    ]);
    const groups = buildLayerGroups(findLayerDirectories(root));
    const best = selectBestGroup(groups, cleanDef)!;
    const layers = buildLayersFromGroup(best, ROLE_LABELS);
    const presentation = layers.find((l) => l.role === 'presentation')!;
    expect(presentation.nodeIds).toHaveLength(3); // dir + 2 files
  });
});

describe('detectFeatureFirst', () => {
  function buildFeatureFirstRoot(): ReturnType<typeof projectRoot> {
    return projectRoot('root', [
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
        // a folder with no recognizable internal layering — must not qualify
        dirNode('root:features/misc', 'misc', 'features/misc', [
          dirNode('root:features/misc/utils', 'utils', 'features/misc/utils'),
        ]),
      ]),
    ]);
  }

  it('finds feature modules that each have their own internal layering', () => {
    const root = buildFeatureFirstRoot();
    const candidate = detectFeatureFirst(findLayerDirectories(root));
    expect(candidate).toBeDefined();
    expect(candidate!.qualifyingFeatures.map((f) => f.name).sort()).toEqual(['auth', 'profile']);
  });

  it('requires at least two qualifying features', () => {
    const root = projectRoot('root', [
      dirNode('root:features', 'features', 'features', [
        dirNode('root:features/auth', 'auth', 'features/auth', [
          dirNode('root:features/auth/presentation', 'presentation', 'features/auth/presentation'),
          dirNode('root:features/auth/domain', 'domain', 'features/auth/domain'),
        ]),
      ]),
    ]);
    expect(detectFeatureFirst(findLayerDirectories(root))).toBeUndefined();
  });

  it('returns undefined when there is no features/modules directory at all', () => {
    const root = buildCleanArchitectureRoot();
    expect(detectFeatureFirst(findLayerDirectories(root))).toBeUndefined();
  });
});

describe('computeFeatureEncapsulation', () => {
  it('scores 1.0 when every cross-checked edge stays within its feature', () => {
    const root = projectRoot('root', [
      dirNode('root:features', 'features', 'features', [
        dirNode('root:features/auth', 'auth', 'features/auth', [
          dirNode('root:features/auth/presentation', 'presentation', 'features/auth/presentation', [
            fileNode(
              'root:features/auth/presentation/a.ts',
              'a.ts',
              'features/auth/presentation/a.ts',
            ),
          ]),
          dirNode('root:features/auth/domain', 'domain', 'features/auth/domain', [
            fileNode('root:features/auth/domain/b.ts', 'b.ts', 'features/auth/domain/b.ts'),
          ]),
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
    const candidate = detectFeatureFirst(findLayerDirectories(root))!;
    const nodesById = new Map([
      [
        'root:features/auth/presentation/a.ts',
        { id: 'a', path: 'a', language: 'typescript' as const, label: 'a' },
      ],
      [
        'root:features/auth/domain/b.ts',
        { id: 'b', path: 'b', language: 'typescript' as const, label: 'b' },
      ],
    ]);
    const edges = [
      depEdge('root:features/auth/presentation/a.ts', 'root:features/auth/domain/b.ts'),
    ];
    expect(computeFeatureEncapsulation(candidate, edges, nodesById)).toBe(1);
  });

  it('returns undefined when no edge touches any feature node', () => {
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
    const candidate = detectFeatureFirst(findLayerDirectories(root))!;
    expect(
      computeFeatureEncapsulation(candidate, [depEdge('unrelated:a', 'unrelated:b')], new Map()),
    ).toBeUndefined();
  });
});
