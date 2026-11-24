import { describe, expect, it } from 'vitest';
import {
  createDefaultIgnoreRules,
  DEFAULT_IGNORED_DIRECTORY_NAMES,
  IgnoreMatcher,
} from './ignoreRules';

describe('DEFAULT_IGNORED_DIRECTORY_NAMES', () => {
  it('includes every directory the scanner is required to ignore by default', () => {
    const required = [
      'node_modules',
      '.git',
      '.vscode',
      'dist',
      'build',
      '.dart_tool',
      '.idea',
      'coverage',
      '__pycache__',
      'target',
      '.venv',
      'venv',
    ];
    for (const name of required) {
      expect(DEFAULT_IGNORED_DIRECTORY_NAMES).toContain(name);
    }
  });
});

describe('IgnoreMatcher', () => {
  it('ignores default directory names when the entry is a directory', () => {
    const matcher = new IgnoreMatcher(createDefaultIgnoreRules());
    expect(matcher.isIgnored('node_modules', 'directory')).toBe(true);
    expect(matcher.isIgnored('.git', 'directory')).toBe(true);
    expect(matcher.isIgnored('src', 'directory')).toBe(false);
  });

  it('ignores Python virtual environment directories (.venv and venv)', () => {
    const matcher = new IgnoreMatcher(createDefaultIgnoreRules());
    expect(matcher.isIgnored('.venv', 'directory')).toBe(true);
    expect(matcher.isIgnored('venv', 'directory')).toBe(true);
  });

  it('does not ignore a file that happens to share a name with an ignored directory', () => {
    const matcher = new IgnoreMatcher(createDefaultIgnoreRules());
    expect(matcher.isIgnored('dist', 'file')).toBe(false);
  });

  it('supports custom directory name overrides', () => {
    const matcher = new IgnoreMatcher(
      createDefaultIgnoreRules({ directoryNames: new Set(['vendor']) }),
    );
    expect(matcher.isIgnored('vendor', 'directory')).toBe(true);
    expect(matcher.isIgnored('node_modules', 'directory')).toBe(false);
  });

  it('matches glob-style patterns against basenames regardless of kind', () => {
    const matcher = new IgnoreMatcher(
      createDefaultIgnoreRules({ directoryNames: new Set(), patterns: ['*.log'] }),
    );
    expect(matcher.isIgnored('debug.log', 'file')).toBe(true);
    expect(matcher.isIgnored('debug.txt', 'file')).toBe(false);
  });

  it('treats "?" as a single-character wildcard', () => {
    const matcher = new IgnoreMatcher(
      createDefaultIgnoreRules({ directoryNames: new Set(), patterns: ['a?c.txt'] }),
    );
    expect(matcher.isIgnored('abc.txt', 'file')).toBe(true);
    expect(matcher.isIgnored('abbc.txt', 'file')).toBe(false);
  });
});
