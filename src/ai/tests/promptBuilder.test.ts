import { describe, expect, it } from 'vitest';
import { buildContext } from '../contextBuilder';
import { buildPrompt, formatContext, SYSTEM_PROMPT } from '../promptBuilder';
import { AUTH_SERVICE, buildProjectData } from './fixtures';

describe('SYSTEM_PROMPT', () => {
  it('instructs the model to use only supplied context and never fabricate', () => {
    expect(SYSTEM_PROMPT).toContain('Do not invent files');
    expect(SYSTEM_PROMPT).toContain('supplied context');
  });
  it('instructs the model not to claim to have executed code', () => {
    expect(SYSTEM_PROMPT).toMatch(/not executed any code/i);
  });
  it('instructs the model not to claim to have read source code unless supplied', () => {
    expect(SYSTEM_PROMPT).toMatch(/have not read this project's source code/i);
  });
});

describe('buildPrompt', () => {
  it('always starts with the system prompt', () => {
    const context = buildContext('hello', buildProjectData());
    const messages = buildPrompt('hello', context, []);
    expect(messages[0]).toEqual({ role: 'system', content: SYSTEM_PROMPT });
  });

  it('includes prior conversation history before the new question', () => {
    const context = buildContext('follow up', buildProjectData());
    const history = [
      { role: 'user' as const, content: 'first question' },
      { role: 'assistant' as const, content: 'first answer' },
    ];
    const messages = buildPrompt('follow up', context, history);
    expect(messages.slice(1, 3)).toEqual(history);
    expect(messages.at(-1)!.role).toBe('user');
  });

  it('includes the question text in the final message', () => {
    const context = buildContext('What depends on AuthService?', buildProjectData());
    const messages = buildPrompt('What depends on AuthService?', context, []);
    expect(messages.at(-1)!.content).toContain('Question: What depends on AuthService?');
  });
});

describe('formatContext — project facts', () => {
  it('includes project name, framework, architecture, file and dependency counts', () => {
    const context = buildContext('hello', buildProjectData());
    const text = formatContext(context);
    expect(text).toContain('Project: demo-app');
    expect(text).toContain('Framework: react');
    expect(text).toContain('Architecture: clean-architecture');
    expect(text).toContain('Files: 5');
    expect(text).toContain('Dependencies: 3');
  });
});

describe('formatContext — selected node', () => {
  it('includes the selected file’s path, layer, and neighbors', () => {
    const context = buildContext('what is this?', buildProjectData(), {
      selectedNodeId: AUTH_SERVICE,
    });
    const text = formatContext(context);
    expect(text).toContain('Selected file:');
    expect(text).toContain('src/domain/AuthService.ts');
    expect(text).toContain('Layer: Domain');
    expect(text).toContain('LoginScreen.tsx');
    expect(text).toContain('ApiClient.ts');
  });
});

describe('formatContext — architecture evidence', () => {
  it('includes the architecture pattern, confidence, and each evidence line', () => {
    const context = buildContext('What architecture does this use?', buildProjectData());
    const text = formatContext(context);
    expect(text).toContain('Pattern: clean-architecture');
    expect(text).toContain('Confidence: high (85/100)');
    expect(text).toContain('Presentation/Domain/Data folder separation found (+30)');
  });
});

describe('formatContext — no fabricated context', () => {
  it('never mentions layers/architecture/source files that were not part of the context', () => {
    const context = buildContext('What depends on AuthService?', buildProjectData(), {
      selectedNodeId: undefined,
    });
    const text = formatContext(context);
    expect(text).not.toContain('Source files');
    // architecture only appears here because no entity/selection resolved —
    // verify it's the *actual* analyzed one, not a fabricated placeholder.
    if (text.includes('Architecture analysis')) {
      expect(text).toContain('clean-architecture');
    }
  });

  it('omits the "Source files" section entirely when none were supplied', () => {
    const context = buildContext('anything', buildProjectData());
    expect(formatContext(context)).not.toContain('Source files');
  });
});

describe('formatContext — health (Part 10)', () => {
  it('includes the structural health score and its heuristic disclaimer note', () => {
    const context = buildContext('What are the biggest hotspots?', buildProjectData());
    const text = formatContext(context);
    expect(text).toContain('Codebase health:');
    expect(text).toContain('Structural health:');
    expect(text).toMatch(/heuristic, not a quality judgment/);
  });

  it('omits the health section when no health analyses were supplied', () => {
    const withoutHealth = { ...buildProjectData(), healthAnalyses: undefined };
    const context = buildContext('What are the biggest hotspots?', withoutHealth);
    expect(formatContext(context)).not.toContain('Codebase health:');
  });
});
