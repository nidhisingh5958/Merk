import type { EntryKind } from './fileSystem';

/**
 * Directories the scanner skips by default: generated output and
 * dependency/package caches across the ecosystems Merk is likely to
 * encounter (Node, Dart/Flutter, JetBrains IDEs, Python, Rust/Go/Java
 * build tools, plus VS Code's and git's own metadata folders).
 *
 * This is a *default*, not a hardcoded policy — see IgnoreRuleSet /
 * createDefaultIgnoreRules below, which future settings-driven code can
 * override without touching the scanner itself.
 */
export const DEFAULT_IGNORED_DIRECTORY_NAMES: readonly string[] = [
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
  // Python virtual environments — the ecosystem-standard names created by
  // `python -m venv .venv` / `venv`. Left unignored, a venv's bundled
  // third-party packages (easily tens of thousands of files) get scanned,
  // analyzed, and surfaced in Overview/Architecture right alongside the
  // user's own code — exactly the noise node_modules is already excluded
  // for, just for a different ecosystem.
  '.venv',
  'venv',
];

export interface IgnoreRuleSet {
  /** Directory basenames to skip entirely, matched exactly. Never applied
   * to files, so a file that happens to be named e.g. "dist" is unaffected. */
  directoryNames: ReadonlySet<string>;
  /** Simple glob patterns (`*` and `?` wildcards only) matched against any
   * entry's basename, regardless of file/directory. Empty by default; this
   * is the extension point for future user-configurable ignore rules
   * (e.g. "*.log", "*.min.js"). */
  patterns: readonly string[];
}

export function createDefaultIgnoreRules(overrides: Partial<IgnoreRuleSet> = {}): IgnoreRuleSet {
  return {
    directoryNames: overrides.directoryNames ?? new Set(DEFAULT_IGNORED_DIRECTORY_NAMES),
    patterns: overrides.patterns ?? [],
  };
}

/** Compiles an IgnoreRuleSet once and answers isIgnored() checks against it
 * for every entry visited during a scan. */
export class IgnoreMatcher {
  private readonly directoryNames: ReadonlySet<string>;
  private readonly compiledPatterns: readonly RegExp[];

  constructor(rules: IgnoreRuleSet) {
    this.directoryNames = rules.directoryNames;
    this.compiledPatterns = rules.patterns.map(globToRegExp);
  }

  isIgnored(name: string, kind: EntryKind): boolean {
    if (kind === 'directory' && this.directoryNames.has(name)) {
      return true;
    }
    return this.compiledPatterns.some((pattern) => pattern.test(name));
  }
}

function globToRegExp(glob: string): RegExp {
  const escaped = glob
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');
  return new RegExp(`^${escaped}$`);
}
