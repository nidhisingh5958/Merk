/**
 * A simple, generic back/forward navigation stack — deliberately not a
 * browser-history clone (no bookmarks, no session restore, no branching
 * beyond the standard "a fresh push clears forward" rule every browser
 * already uses). Callers decide what counts as a navigation step by
 * choosing when to call pushNavigationHistory — see
 * useGraphNavigationState.ts, which only pushes on deliberate focus/select
 * actions, not on every hover or incidental re-render.
 *
 * Immutable: every function returns a new state rather than mutating the
 * input, consistent with treeUpdater.ts's approach in Part 6 — safe to use
 * directly as React state.
 */

export interface NavigationHistoryState<T> {
  readonly past: readonly T[];
  readonly current: T | undefined;
  readonly future: readonly T[];
}

export function createNavigationHistory<T>(initial?: T): NavigationHistoryState<T> {
  return { past: [], current: initial, future: [] };
}

/** Records a new navigation step, discarding `future` (the standard
 * browser-history rule: navigating fresh after going Back invalidates
 * whatever was ahead). A no-op if `entry` is identical to the current
 * entry, so re-selecting the same node doesn't spam the history. */
export function pushNavigationHistory<T>(
  state: NavigationHistoryState<T>,
  entry: T,
): NavigationHistoryState<T> {
  if (state.current === entry) {
    return state;
  }
  const past = state.current === undefined ? state.past : [...state.past, state.current];
  return { past, current: entry, future: [] };
}

export function navigateBack<T>(state: NavigationHistoryState<T>): NavigationHistoryState<T> {
  if (state.past.length === 0) {
    return state;
  }
  const previous = state.past[state.past.length - 1];
  const past = state.past.slice(0, -1);
  const future = state.current === undefined ? state.future : [state.current, ...state.future];
  return { past, current: previous, future };
}

export function navigateForward<T>(state: NavigationHistoryState<T>): NavigationHistoryState<T> {
  if (state.future.length === 0) {
    return state;
  }
  const next = state.future[0];
  const future = state.future.slice(1);
  const past = state.current === undefined ? state.past : [...state.past, state.current];
  return { past, current: next, future };
}

export function canNavigateBack<T>(state: NavigationHistoryState<T>): boolean {
  return state.past.length > 0;
}

export function canNavigateForward<T>(state: NavigationHistoryState<T>): boolean {
  return state.future.length > 0;
}
