import { parseDart } from './parsers/dartParser';
import { parsePython } from './parsers/pythonParser';
import { parseTypeScript } from './parsers/typescriptParser';
import type { RawImport, SourceFile } from './parsers/types';
import {
  resolveDartImport,
  resolvePythonAbsoluteImport,
  resolvePythonRelativeImport,
  resolveTypeScriptImport,
  type FileIndex,
} from './resolver';
import {
  detectLanguage,
  type DependencyEdge,
  type DependencyNode,
  type SupportedLanguage,
  type UnresolvedDependency,
  type UnresolvedReason,
} from './types';

/**
 * Per-language parse/resolve dispatch, plus buildFileOutcome — the "turn
 * one file's raw imports into edges + unresolved entries" step. Extracted
 * from DependencyAnalyzer.ts (Part 5) in Part 6 so IncrementalAnalyzer can
 * reuse the *exact* same logic for a single re-analyzed file instead of
 * duplicating it — DependencyAnalyzer.ts's full-workspace loop and
 * IncrementalAnalyzer's single-file path now both call buildFileOutcome
 * for the resolve step, so there is exactly one place that decides what
 * counts as resolved, unresolved, or an external package.
 */

export function parseFile(language: SupportedLanguage, file: SourceFile): RawImport[] {
  switch (language) {
    case 'typescript':
    case 'javascript':
      return parseTypeScript(file);
    case 'dart':
      return parseDart(file);
    case 'python':
      return parsePython(file);
  }
}

export function resolveSpecifier(
  language: SupportedLanguage,
  fromPath: string,
  raw: RawImport,
  files: FileIndex,
): string | undefined {
  switch (language) {
    case 'typescript':
    case 'javascript':
      return resolveTypeScriptImport(fromPath, raw.specifier, files);
    case 'dart':
      return resolveDartImport(fromPath, raw.specifier, files);
    case 'python': {
      const level = raw.relativeLevel ?? 0;
      if (level > 0) {
        return resolvePythonRelativeImport(fromPath, level, raw.specifier.slice(level), files);
      }
      return resolvePythonAbsoluteImport(raw.specifier, files);
    }
  }
}

/**
 * Best-effort classification for statistics/UI — not a guarantee, just a
 * reasonable guess at *why* an import didn't become an edge.
 */
export function classifyUnresolved(
  language: SupportedLanguage,
  raw: RawImport,
  resolvedToNonSourceFile: boolean,
): UnresolvedReason {
  if (resolvedToNonSourceFile) {
    return 'unsupported-file-type'; // e.g. `import './styles.css'` — the file exists, just isn't a source file we track
  }
  switch (language) {
    case 'typescript':
    case 'javascript':
      return raw.specifier.startsWith('.') || raw.specifier.startsWith('/')
        ? 'not-found'
        : 'external-package';
    case 'dart':
      return raw.specifier.includes(':') ? 'external-package' : 'not-found';
    case 'python':
      // A relative import (leading dots) is unambiguously meant to be
      // local, so failing to resolve it means "not found." An absolute
      // import is usually stdlib/third-party in practice, so we default
      // to "external" there rather than "not found" — see resolver.ts's
      // Python section for what absolute resolution does and doesn't try.
      return (raw.relativeLevel ?? 0) > 0 ? 'not-found' : 'external-package';
  }
}

export interface FileOutcome {
  edges: DependencyEdge[];
  unresolved: UnresolvedDependency[];
}

/**
 * Resolves every raw import from one file against `fileIndex`, producing
 * that file's outgoing edges (deduplicated per target — see
 * DependencyAnalyzer.ts's original comment on why duplicate imports of the
 * same target collapse to one edge) and its unresolved entries.
 *
 * Pure and cheap: no I/O, no parsing — safe to call repeatedly whenever
 * `fileIndex` changes (e.g. a sibling file was created/deleted) to
 * re-resolve a file's *already-parsed* imports without re-reading or
 * re-parsing it. That's exactly what IncrementalAnalyzer does when a new
 * file might make some other file's previously-unresolved import
 * resolvable, or when a deleted file makes a previously-resolved edge
 * unresolved.
 */
export function buildFileOutcome(
  rootId: string,
  sourceNode: DependencyNode,
  rawImports: readonly RawImport[],
  fileIndex: FileIndex,
): FileOutcome {
  const edges: DependencyEdge[] = [];
  const unresolved: UnresolvedDependency[] = [];
  const seenTargets = new Set<string>();

  for (const raw of rawImports) {
    const resolvedPath = resolveSpecifier(sourceNode.language, sourceNode.path, raw, fileIndex);

    if (resolvedPath && detectLanguage(resolvedPath)) {
      const targetId = `${rootId}:${resolvedPath}`;
      const edgeId = `${sourceNode.id}->${targetId}`;
      if (!seenTargets.has(edgeId)) {
        seenTargets.add(edgeId);
        edges.push({
          id: edgeId,
          source: sourceNode.id,
          target: targetId,
          importType: raw.kind,
          specifier: raw.specifier,
        });
      }
      continue;
    }

    unresolved.push({
      sourceId: sourceNode.id,
      specifier: raw.specifier,
      kind: raw.kind,
      line: raw.line,
      reason: classifyUnresolved(sourceNode.language, raw, resolvedPath !== undefined),
    });
  }

  return { edges, unresolved };
}

export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
