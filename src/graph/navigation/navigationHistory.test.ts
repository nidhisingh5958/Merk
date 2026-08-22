import { describe, expect, it } from 'vitest';
import {
  canNavigateBack,
  canNavigateForward,
  createNavigationHistory,
  navigateBack,
  navigateForward,
  pushNavigationHistory,
} from './navigationHistory';

describe('navigationHistory — focus (push)', () => {
  it('starts empty with no current entry', () => {
    const state = createNavigationHistory<string>();
    expect(state.current).toBeUndefined();
    expect(canNavigateBack(state)).toBe(false);
    expect(canNavigateForward(state)).toBe(false);
  });

  it('records the current entry on the first push', () => {
    const state = pushNavigationHistory(createNavigationHistory<string>(), 'LoginScreen');
    expect(state.current).toBe('LoginScreen');
    expect(state.past).toEqual([]);
  });

  it('does not push a duplicate of the current entry', () => {
    let state = pushNavigationHistory(createNavigationHistory<string>(), 'LoginScreen');
    state = pushNavigationHistory(state, 'LoginScreen');
    expect(state.past).toEqual([]);
    expect(canNavigateBack(state)).toBe(false);
  });
});

describe('navigationHistory — building a trail', () => {
  it("matches the task's example: LoginScreen -> AuthService -> ApiClient -> HttpClient", () => {
    let state = createNavigationHistory<string>();
    state = pushNavigationHistory(state, 'LoginScreen');
    state = pushNavigationHistory(state, 'AuthService');
    state = pushNavigationHistory(state, 'ApiClient');
    state = pushNavigationHistory(state, 'HttpClient');

    expect(state.current).toBe('HttpClient');
    expect(state.past).toEqual(['LoginScreen', 'AuthService', 'ApiClient']);
  });
});

describe('navigationHistory — back/forward', () => {
  function trail(): ReturnType<typeof createNavigationHistory<string>> {
    let state = createNavigationHistory<string>();
    for (const step of ['LoginScreen', 'AuthService', 'ApiClient', 'HttpClient']) {
      state = pushNavigationHistory(state, step);
    }
    return state;
  }

  it('goes back one step at a time', () => {
    let state = trail();
    state = navigateBack(state);
    expect(state.current).toBe('ApiClient');
    state = navigateBack(state);
    expect(state.current).toBe('AuthService');
  });

  it('goes forward after going back', () => {
    let state = trail();
    state = navigateBack(state);
    state = navigateBack(state);
    state = navigateForward(state);
    expect(state.current).toBe('ApiClient');
  });

  it('is a no-op at the start of history', () => {
    let state = createNavigationHistory<string>();
    state = pushNavigationHistory(state, 'A');
    const before = state;
    state = navigateBack(state);
    expect(state).toEqual(before);
  });

  it('is a no-op at the end of history', () => {
    const state = trail();
    const forward = navigateForward(state);
    expect(forward).toEqual(state);
  });

  it('discards forward history when a fresh navigation happens after going back', () => {
    let state = trail(); // ... -> ApiClient -> HttpClient
    state = navigateBack(state); // current: ApiClient, future: [HttpClient]
    expect(canNavigateForward(state)).toBe(true);

    state = pushNavigationHistory(state, 'Logger'); // fresh navigation from ApiClient

    expect(state.current).toBe('Logger');
    expect(canNavigateForward(state)).toBe(false);
    expect(state.past).toEqual(['LoginScreen', 'AuthService', 'ApiClient']);
  });

  it('reports canNavigateBack/canNavigateForward correctly through a full round trip', () => {
    let state = trail();
    expect(canNavigateBack(state)).toBe(true);
    expect(canNavigateForward(state)).toBe(false);

    state = navigateBack(state);
    state = navigateBack(state);
    state = navigateBack(state);
    expect(state.current).toBe('LoginScreen');
    expect(canNavigateBack(state)).toBe(false);
    expect(canNavigateForward(state)).toBe(true);
  });
});
