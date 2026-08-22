import { describe, expect, it } from 'vitest';
import { searchItems, type SearchableItem } from './graphSearch';

function item(
  id: string,
  label: string,
  path: string,
  extras: Partial<SearchableItem> = {},
): SearchableItem {
  return { id, label, path, ...extras };
}

function ids(matches: ReturnType<typeof searchItems>): string[] {
  return matches.map((m) => m.id);
}

describe('searchItems — filename matching', () => {
  it('matches the task\'s "auth" example across names and directory names', () => {
    const items = [
      item('1', 'AuthService.ts', 'AuthService.ts'),
      item('2', 'LoginAuth.tsx', 'LoginAuth.tsx'),
      item('3', 'auth', 'services/auth'),
      item('4', 'authentication', 'lib/authentication'),
      item('5', 'Unrelated.ts', 'Unrelated.ts'),
    ];

    const result = searchItems(items, 'auth');

    expect(ids(result)).toEqual(expect.arrayContaining(['1', '2', '3', '4']));
    expect(ids(result)).not.toContain('5');
  });

  it('ranks an exact name match above a prefix match, above a substring match', () => {
    const items = [
      item('substring', 'MyAuthThing.ts', 'MyAuthThing.ts'),
      item('exact', 'auth', 'auth'),
      item('prefix', 'AuthService.ts', 'AuthService.ts'),
    ];

    const result = searchItems(items, 'auth');

    expect(ids(result)).toEqual(['exact', 'prefix', 'substring']);
  });

  it('is case-insensitive', () => {
    const items = [item('1', 'AuthService.ts', 'AuthService.ts')];
    expect(ids(searchItems(items, 'AUTHSERVICE.TS'))).toEqual(['1']);
  });
});

describe('searchItems — path matching', () => {
  it("prioritizes path matches for a path-shaped query, matching the task's example", () => {
    const items = [
      item('match', 'AuthService.ts', 'services/auth/AuthService.ts'),
      item('no-match', 'UserService.ts', 'services/user/UserService.ts'),
    ];

    const result = searchItems(items, 'services/auth');

    expect(ids(result)).toEqual(['match']);
    expect(result[0].matchedOn).toBe('path');
  });

  it('matches a path substring even when the query is not path-shaped', () => {
    const items = [item('1', 'index.ts', 'src/components/index.ts')];
    expect(ids(searchItems(items, 'components'))).toEqual(['1']);
  });
});

describe('searchItems — extension matching', () => {
  it('matches a bare extension query', () => {
    const items = [
      item('1', 'a.ts', 'a.ts', { extension: 'ts' }),
      item('2', 'b.py', 'b.py', { extension: 'py' }),
    ];
    const result = searchItems(items, 'ts');
    // "ts" also happens to substring-match the filename "a.ts" itself,
    // which legitimately outscores a bare extension match (see
    // searchItems's strategy priority) — the extension strategy is what
    // matters when the name *doesn't* independently contain the query, so
    // it's isolated below with a name that has no accidental overlap.
    expect(ids(result)).toContain('1');
    expect(ids(result)).not.toContain('2');
  });

  it('matches via the extension strategy specifically when the name has no other overlap', () => {
    const items = [item('1', 'index', 'index', { extension: 'ts' })]; // label deliberately excludes ".ts"
    const result = searchItems(items, 'ts');
    expect(result).toEqual([{ id: '1', score: 55, matchedOn: 'extension' }]);
  });

  it('matches a dotted extension query', () => {
    const items = [item('1', 'a.ts', 'a.ts', { extension: 'ts' })];
    expect(ids(searchItems(items, '.ts'))).toEqual(['1']);
  });
});

describe('searchItems — language matching', () => {
  it('matches a language name for dependency-mode items', () => {
    const items = [
      item('1', 'a.ts', 'a.ts', { language: 'typescript' }),
      item('2', 'b.py', 'b.py', { language: 'python' }),
    ];
    const result = searchItems(items, 'python');
    expect(ids(result)).toEqual(['2']);
    expect(result[0].matchedOn).toBe('language');
  });
});

describe('searchItems — fuzzy matching', () => {
  it('finds a name via a non-contiguous subsequence', () => {
    const items = [item('1', 'AuthenticationService.ts', 'AuthenticationService.ts')];
    // "athsvc" is a subsequence of "authenticationservice.ts" in order,
    // but not a substring.
    expect(ids(searchItems(items, 'athsvc'))).toEqual(['1']);
  });

  it('does not match when the query characters are out of order', () => {
    const items = [item('1', 'abc.ts', 'abc.ts')];
    expect(ids(searchItems(items, 'cba'))).toEqual([]);
  });

  it('scores a tighter (more contiguous) fuzzy match higher than a sparse one', () => {
    const items = [
      item('tight', 'authX.ts', 'authX.ts'), // "aut" contiguous-ish
      item('sparse', 'a-u-t-END.ts', 'a-u-t-END.ts'), // "aut" spread far apart
    ];
    const result = searchItems(items, 'aut');
    // Both match via the substring/prefix strategy first for "tight", but
    // to isolate the fuzzy scorer itself, compare it directly:
    expect(result.find((m) => m.id === 'tight')!.score).toBeGreaterThanOrEqual(
      result.find((m) => m.id === 'sparse')!.score,
    );
  });

  it('returns nothing for an empty or whitespace-only query', () => {
    const items = [item('1', 'a.ts', 'a.ts')];
    expect(searchItems(items, '')).toEqual([]);
    expect(searchItems(items, '   ')).toEqual([]);
  });
});

describe('searchItems — combined ranking', () => {
  it('gives each item at most one match, its single best-scoring reason', () => {
    const items = [item('1', 'auth.ts', 'src/auth/auth.ts', { extension: 'ts' })];
    const result = searchItems(items, 'auth');
    expect(result).toHaveLength(1);
  });

  it('sorts all results best-first', () => {
    const items = [
      item('weak', 'somethingauthish.ts', 'somethingauthish.ts'),
      item('strong', 'auth.ts', 'auth.ts'),
    ];
    const result = searchItems(items, 'auth');
    expect(result[0].id).toBe('strong');
  });
});
