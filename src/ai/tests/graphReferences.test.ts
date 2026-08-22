import { describe, expect, it } from 'vitest';
import {
  candidatesFromContext,
  pathReferenceFromContext,
  resolveReferences,
} from '../graphReferences';
import { buildContext } from '../contextBuilder';
import { AUTH_SERVICE, API_CLIENT, buildProjectData, LOGIN_SCREEN } from './fixtures';

describe('resolveReferences', () => {
  const candidates = [
    { nodeId: AUTH_SERVICE, label: 'AuthService' },
    { nodeId: API_CLIENT, label: 'ApiClient' },
  ];

  it('resolves a mentioned candidate name to its real node id', () => {
    const refs = resolveReferences('AuthService depends on ApiClient.', candidates);
    expect(refs).toEqual([
      { kind: 'node', nodeId: AUTH_SERVICE, label: 'AuthService' },
      { kind: 'node', nodeId: API_CLIENT, label: 'ApiClient' },
    ]);
  });

  it('rejects a name that does not appear in the text', () => {
    const refs = resolveReferences('This project has no relevant files.', candidates);
    expect(refs).toEqual([]);
  });

  it('does not match a candidate name as a substring of a longer word', () => {
    const refs = resolveReferences('The AuthServiceFactory builds things.', candidates);
    expect(refs).toEqual([]);
  });

  it('orders references by first mention in the text', () => {
    const refs = resolveReferences(
      'First ApiClient is used, then AuthService is called.',
      candidates,
    );
    expect(refs.map((r) => (r.kind === 'node' ? r.nodeId : ''))).toEqual([
      API_CLIENT,
      AUTH_SERVICE,
    ]);
  });

  it('never fabricates a reference for a name the model invented', () => {
    const refs = resolveReferences('SomeInventedClass handles everything.', candidates);
    expect(refs).toEqual([]);
  });
});

describe('candidatesFromContext', () => {
  it('builds candidates from the selected file and mentioned entities only', () => {
    const context = buildContext('What depends on AuthService?', buildProjectData(), {
      selectedNodeId: LOGIN_SCREEN,
    });
    const candidates = candidatesFromContext(context);
    const ids = candidates.map((c) => c.nodeId);
    expect(ids).toContain(LOGIN_SCREEN);
    expect(ids).toContain(AUTH_SERVICE);
  });
});

describe('pathReferenceFromContext', () => {
  it('returns a path reference when the context has a dependency path', () => {
    const context = buildContext(
      'Explain the relationship between LoginScreen and ApiClient.',
      buildProjectData(),
    );
    const ref = pathReferenceFromContext(context);
    expect(ref).toBeDefined();
    expect(ref!.kind).toBe('path');
  });

  it('returns undefined when there is no dependency path in context', () => {
    const context = buildContext('hello', buildProjectData());
    expect(pathReferenceFromContext(context)).toBeUndefined();
  });
});
