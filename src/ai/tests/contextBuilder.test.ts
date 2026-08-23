import { describe, expect, it } from 'vitest';
import { buildContext, classifyQuestion, resolveMentionedEntities } from '../contextBuilder';
import {
  AUTH_SERVICE,
  API_CLIENT,
  buildDependencyGraph,
  buildProjectData,
  LOGIN_SCREEN,
  UNRELATED,
} from './fixtures';

describe('classifyQuestion', () => {
  it('classifies an architecture question', () => {
    expect(classifyQuestion('What architecture does this project use?').has('architecture')).toBe(
      true,
    );
  });
  it('classifies a path/relationship question', () => {
    expect(
      classifyQuestion('Explain the relationship between LoginScreen and ApiClient.').has('path'),
    ).toBe(true);
    expect(
      classifyQuestion('Show me the path from LoginScreen to the backend client.').has('path'),
    ).toBe(true);
  });
  it('classifies a connectivity question', () => {
    expect(
      classifyQuestion('Which parts of the project are most tightly connected?').has(
        'connectivity',
      ),
    ).toBe(true);
  });
  it('does not classify an unrelated question as architecture', () => {
    expect(classifyQuestion('What depends on AuthService?').has('architecture')).toBe(false);
  });
});

describe('buildContext — architecture question', () => {
  it('attaches the architecture summary for an architecture question', () => {
    const context = buildContext('What architecture does this project use?', buildProjectData());
    expect(context.architecture).toBeDefined();
    expect(context.architecture!.architecture).toBe('clean-architecture');
    expect(context.architecture!.layers.map((l) => l.name)).toContain('Domain');
  });

  it('also attaches architecture context by default when nothing else was resolved', () => {
    const context = buildContext('hello', buildProjectData());
    expect(context.architecture).toBeDefined();
  });
});

describe('buildContext — dependency ("what depends on X") question', () => {
  it('resolves the mentioned entity and includes its incoming/outgoing neighbors', () => {
    const context = buildContext('What depends on AuthService?', buildProjectData());
    expect(context.mentionedEntities).toHaveLength(1);
    const entity = context.mentionedEntities[0];
    expect(entity.nodeId).toBe(AUTH_SERVICE);
    expect(entity.incoming.map((r) => r.nodeId)).toContain(LOGIN_SCREEN);
    expect(entity.outgoing.map((r) => r.nodeId)).toContain(API_CLIENT);
  });

  it('does not resolve an unrelated capitalized question-starter word as an entity', () => {
    const context = buildContext('What is going on here?', buildProjectData());
    expect(context.mentionedEntities).toHaveLength(0);
  });
});

describe('buildContext — selected-file question', () => {
  it('attaches the selected file’s neighborhood, including its architecture layer', () => {
    const context = buildContext('What is this file responsible for?', buildProjectData(), {
      selectedNodeId: AUTH_SERVICE,
    });
    expect(context.selectedFile).toBeDefined();
    expect(context.selectedFile!.nodeId).toBe(AUTH_SERVICE);
    expect(context.selectedFile!.layer).toBe('Domain');
  });

  it('does not attach a default architecture summary when a selected file is already present', () => {
    const context = buildContext('What is this file responsible for?', buildProjectData(), {
      selectedNodeId: AUTH_SERVICE,
    });
    expect(context.architecture).toBeUndefined();
  });
});

describe('buildContext — path question', () => {
  it('computes a concrete dependency path between the selected file and a mentioned entity', () => {
    const context = buildContext('Show me the path from here to ApiClient.', buildProjectData(), {
      selectedNodeId: LOGIN_SCREEN,
    });
    expect(context.dependencyPath).toBeDefined();
    expect(context.dependencyPath!.nodeIds[0]).toBe(LOGIN_SCREEN);
    expect(context.dependencyPath!.nodeIds).toContain(AUTH_SERVICE);
    expect(context.dependencyPath!.nodeIds[context.dependencyPath!.nodeIds.length - 1]).toBe(
      API_CLIENT,
    );
  });

  it('computes a path between two mentioned entities without a selection', () => {
    const context = buildContext(
      'Explain the relationship between LoginScreen and ApiClient.',
      buildProjectData(),
    );
    expect(context.dependencyPath).toBeDefined();
    expect(context.dependencyPath!.pathLabels).toEqual([
      'LoginScreen.tsx',
      'AuthService.ts',
      'ApiClient.ts',
    ]);
  });
});

describe('buildContext — connectivity question', () => {
  it('includes the most-connected files', () => {
    const context = buildContext(
      'Which parts of the project are most tightly connected?',
      buildProjectData(),
    );
    expect(context.topConnected).toBeDefined();
    expect(context.topConnected!.length).toBeGreaterThan(0);
    expect(context.topConnected![0].degree).toBeGreaterThanOrEqual(
      context.topConnected!.at(-1)!.degree,
    );
  });
});

describe('buildContext — bounded context', () => {
  it('never includes more than a bounded number of mentioned entities', () => {
    const context = buildContext(
      'AuthService ApiClient HttpClient LoginScreen formatDate ExtraThing AnotherThing',
      buildProjectData(),
    );
    expect(context.mentionedEntities.length).toBeLessThanOrEqual(4);
  });

  it('always includes a project summary regardless of question content', () => {
    const context = buildContext('asdf', buildProjectData());
    expect(context.project.fileCount).toBe(5);
    expect(context.project.dependencyCount).toBe(3);
  });
});

describe('buildContext — source-code opt-in', () => {
  it('never includes source files unless explicitly passed in options', () => {
    const context = buildContext('What depends on AuthService?', buildProjectData());
    expect(context.sourceFiles).toEqual([]);
  });

  it('includes exactly the source files explicitly supplied', () => {
    const context = buildContext('What depends on AuthService?', buildProjectData(), {
      sourceFiles: [
        {
          path: 'src/domain/AuthService.ts',
          content: 'export class AuthService {}',
          truncated: false,
        },
      ],
    });
    expect(context.sourceFiles).toHaveLength(1);
    expect(context.sourceFiles[0].path).toBe('src/domain/AuthService.ts');
  });
});

describe('resolveMentionedEntities', () => {
  it('excludes the already-selected node from re-resolution', () => {
    const entities = resolveMentionedEntities(
      'What does AuthService connect to?',
      buildDependencyGraph(),
      buildProjectData().architectureAnalyses,
      AUTH_SERVICE,
    );
    expect(entities.find((e) => e.nodeId === AUTH_SERVICE)).toBeUndefined();
  });

  it('resolves a duplicate name using the selected file’s path as context', () => {
    const graph = buildDependencyGraph();
    const domainIndex = `${graph.nodes[0].id}-domain-index`;
    const utilsIndex = `${graph.nodes[0].id}-utils-index`;
    const withDuplicates = {
      ...graph,
      nodes: [
        ...graph.nodes,
        {
          id: domainIndex,
          path: 'src/domain/index.ts',
          language: 'typescript' as const,
          label: 'index.ts',
        },
        {
          id: utilsIndex,
          path: 'src/utils/index.ts',
          language: 'typescript' as const,
          label: 'index.ts',
        },
      ],
    };
    // Selecting AuthService (src/domain/AuthService.ts) should disambiguate
    // "index.ts" toward the domain one, not the utils one — same directory.
    const entities = resolveMentionedEntities(
      'What does index.ts export?',
      withDuplicates,
      buildProjectData().architectureAnalyses,
      AUTH_SERVICE,
    );
    expect(entities).toHaveLength(1);
    expect(entities[0].nodeId).toBe(domainIndex);
  });
});

describe('buildContext — health (Part 10)', () => {
  it('classifies a hotspot/coupling/circular/isolated question as health-intent', () => {
    expect(classifyQuestion('What are the biggest hotspots?').has('health')).toBe(true);
    expect(classifyQuestion('Which files are most coupled?').has('health')).toBe(true);
    expect(classifyQuestion('Are there circular dependencies?').has('health')).toBe(true);
    expect(classifyQuestion('Where are the architectural risks?').has('health')).toBe(true);
  });

  it('attaches the health summary for a health question', () => {
    const context = buildContext('What are the biggest hotspots?', buildProjectData());
    expect(context.health).toBeDefined();
    expect(context.health!.structuralHealthScore).toBeGreaterThanOrEqual(0);
  });

  it('attaches health by default when nothing else was resolved, same as architecture', () => {
    const context = buildContext('hello', buildProjectData());
    expect(context.health).toBeDefined();
  });

  it('marks the selected file as isolated when health analysis found it so', () => {
    const context = buildContext('What is this file?', buildProjectData(), {
      selectedNodeId: UNRELATED,
    });
    expect(context.selectedFile!.isIsolated).toBe(true);
  });

  it('does not mark a connected file as isolated', () => {
    const context = buildContext('What is this file?', buildProjectData(), {
      selectedNodeId: AUTH_SERVICE,
    });
    expect(context.selectedFile!.isIsolated).toBeUndefined();
  });

  it('omits health entirely when no health analyses were supplied', () => {
    const withoutHealth = { ...buildProjectData(), healthAnalyses: undefined };
    const context = buildContext('What are the biggest hotspots?', withoutHealth);
    expect(context.health).toBeUndefined();
  });
});
