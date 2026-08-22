import { describe, expect, it } from 'vitest';
import { createDefaultIgnoreRules, IgnoreMatcher } from '../../scanner/ignoreRules';
import { isIgnoredPath } from '../ignoreRules';

describe('isIgnoredPath', () => {
  const matcher = new IgnoreMatcher(createDefaultIgnoreRules());

  it('ignores a file directly inside an ignored directory', () => {
    expect(isIgnoredPath('node_modules/pkg/index.js', matcher)).toBe(true);
  });

  it('ignores a file nested deep inside an ignored directory', () => {
    expect(isIgnoredPath('src/foo/node_modules/pkg/index.js', matcher)).toBe(true);
  });

  it('does not ignore a normal source file', () => {
    expect(isIgnoredPath('src/components/Button.tsx', matcher)).toBe(false);
  });

  it('ignores a .git-nested path', () => {
    expect(isIgnoredPath('.git/HEAD', matcher)).toBe(true);
  });

  it('respects a custom ignore rule set', () => {
    const customMatcher = new IgnoreMatcher(
      createDefaultIgnoreRules({ directoryNames: new Set(['vendor']) }),
    );
    expect(isIgnoredPath('vendor/lib.js', customMatcher)).toBe(true);
    expect(isIgnoredPath('node_modules/pkg/index.js', customMatcher)).toBe(false);
  });
});
