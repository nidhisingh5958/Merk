import type { ImportKind } from './parsers/types';

/**
 * Core dependency-graph model. Like scanner/types.ts, this file has zero
 * runtime dependency on `vscode`, React, or React Flow — see the module
 * comments on DependencyAnalyzer.ts and vscodeAdapter.ts for where those
 * boundaries live. Kept separate from scanner/types.ts deliberately: the
 * scanner knows nothing about programming languages or imports, and this
 * subsystem knows nothing about how the filesystem was walked — the only
 * thing they share is reusing the same stable ProjectNode ids.
 */

export type SupportedLanguage = 'typescript' | 'javascript' | 'dart' | 'python';

/** Extensions (lowercase, no leading dot) recognized per language. Also
 * doubles as the source of truth for "is this file supported at all" —
 * see detectLanguage(). */
export const LANGUAGE_EXTENSIONS: Record<SupportedLanguage, readonly string[]> = {
  typescript: ['ts', 'tsx', 'mts', 'cts'],
  javascript: ['js', 'jsx', 'mjs', 'cjs'],
  dart: ['dart'],
  python: ['py'],
};

/** All TS/JS extensions in the exact resolution-preference order the task
 * specifies — a .ts file can import a .js file and vice versa, so
 * resolution tries every one of them regardless of the importing file's
 * own language. */
export const TS_JS_RESOLVE_EXTENSIONS: readonly string[] = [
  ...LANGUAGE_EXTENSIONS.typescript.slice(0, 2), // ts, tsx
  ...LANGUAGE_EXTENSIONS.javascript.slice(0, 2), // js, jsx
  ...LANGUAGE_EXTENSIONS.typescript.slice(2), // mts, cts
  ...LANGUAGE_EXTENSIONS.javascript.slice(2), // mjs, cjs
];

export function detectLanguage(path: string): SupportedLanguage | undefined {
  const ext = path.split('.').pop()?.toLowerCase();
  if (!ext) {
    return undefined;
  }
  for (const language of Object.keys(LANGUAGE_EXTENSIONS) as SupportedLanguage[]) {
    if (LANGUAGE_EXTENSIONS[language].includes(ext)) {
      return language;
    }
  }
  return undefined;
}

/**
 * A `type` alias rather than an `interface` deliberately — the webview
 * extends this with UI-only fields to use as a React Flow node's `data`,
 * which requires satisfying `Record<string, unknown>`. Only object-literal
 * type aliases pick up the implicit index signature that needs; an
 * `interface` with identical members does not. Same reasoning as
 * GraphNodeData in src/graph/types.ts.
 */
export type DependencyNode = {
  /** Reuses the scanner's ProjectNode id verbatim — never a generated id. */
  id: string;
  /** Root-relative path, same convention as ProjectNode.path. */
  path: string;
  language: SupportedLanguage;
  label: string;
};

export interface DependencyEdge {
  /** Deterministic `${source}->${target}` — unique by construction since
   * edges are deduplicated per (source, target) pair (see
   * DependencyAnalyzer.ts on why duplicate imports of the same target
   * collapse to one edge). */
  id: string;
  source: string;
  target: string;
  importType: ImportKind;
  /** The original specifier text, kept for the node-details panel. */
  specifier: string;
}

export type UnresolvedReason = 'external-package' | 'not-found' | 'unsupported-file-type';

export interface UnresolvedDependency {
  /** The DependencyNode id of the file containing the import. */
  sourceId: string;
  specifier: string;
  kind: ImportKind;
  line: number;
  reason: UnresolvedReason;
}

export interface DependencyGraphStats {
  filesAnalyzed: number;
  dependenciesFound: number;
  resolvedDependencies: number;
  unresolvedDependencies: number;
  circularDependencyCount: number;
}

export interface DependencyGraph {
  nodes: DependencyNode[];
  edges: DependencyEdge[];
  unresolvedDependencies: UnresolvedDependency[];
  /** Each cycle as a group of mutually-dependent node ids (a strongly
   * connected component of size > 1, or a single node with a self-import).
   * Not necessarily the single "shortest" cycle within that group — see
   * findCycles() in DependencyAnalyzer.ts. */
  cycles: string[][];
  stats: DependencyGraphStats;
  /** ISO-8601 timestamp of when analysis completed. */
  analyzedAt: string;
}

/** Reads one file's text content, given the scanner-stable root id and the
 * file's root-relative path — the two pieces DependencyNode.id is made of,
 * kept separate here rather than as one combined string so no caller ever
 * needs to parse a `${rootId}:${relativePath}` id back apart (root ids are
 * full URIs and can themselves contain ':', so that split would be
 * ambiguous). Implemented by vscodeAdapter.ts against the real workspace;
 * tests supply an in-memory fake. */
export interface FileContentReader {
  readText(rootId: string, relativePath: string): Promise<string>;
}
