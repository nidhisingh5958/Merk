import type { ProjectNode, ProjectRoot } from '../scanner/types';
import { TS_JS_RESOLVE_EXTENSIONS } from './types';

/**
 * Module resolution: turning an import specifier into a real project file,
 * or determining it isn't one. Everything here is pure and works against a
 * FileIndex built once from the already-scanned ProjectNode tree — no
 * filesystem access, so resolving hundreds of imports costs nothing beyond
 * set lookups and string joins.
 */

/** All file paths (root-relative, posix) within one workspace root. Built
 * once per root and reused for every import resolved against it. */
export type FileIndex = ReadonlySet<string>;

export function buildFileIndex(root: ProjectRoot): FileIndex {
  const files = new Set<string>();
  const visit = (node: ProjectNode): void => {
    if (node.type === 'file') {
      files.add(node.path);
    } else if (node.type === 'directory') {
      for (const child of node.children ?? []) {
        visit(child);
      }
    }
  };
  visit(root);
  return files;
}

function dirname(path: string): string {
  const index = path.lastIndexOf('/');
  return index === -1 ? '' : path.slice(0, index);
}

/** Joins path segments and collapses `.`/`..`, posix-style — ProjectNode
 * paths are always posix regardless of OS (see scanner/types.ts). */
function joinPath(...segments: string[]): string {
  const parts: string[] = [];
  for (const raw of segments.join('/').split('/')) {
    if (raw === '' || raw === '.') {
      continue;
    }
    if (raw === '..') {
      if (parts.length > 0 && parts[parts.length - 1] !== '..') {
        parts.pop();
      }
      continue;
    }
    parts.push(raw);
  }
  return parts.join('/');
}

interface RelativeResolveOptions {
  extensions: readonly string[];
  /** Base names (without extension) tried as directory-index files, e.g.
   * ['index'] for TS/JS. Omit to disable directory resolution entirely
   * (Dart has no such convention — every import names a real file). */
  indexBaseNames?: readonly string[];
}

function resolveRelativePath(
  fromPath: string,
  specifier: string,
  files: FileIndex,
  options: RelativeResolveOptions,
): string | undefined {
  const candidate = joinPath(dirname(fromPath), specifier);

  if (files.has(candidate)) {
    return candidate; // specifier already included a real extension
  }
  for (const ext of options.extensions) {
    const withExt = `${candidate}.${ext}`;
    if (files.has(withExt)) {
      return withExt;
    }
  }
  if (options.indexBaseNames?.length) {
    for (const base of options.indexBaseNames) {
      for (const ext of options.extensions) {
        const indexPath = `${candidate}/${base}.${ext}`;
        if (files.has(indexPath)) {
          return indexPath;
        }
      }
    }
  }
  return undefined;
}

// ---------------------------------------------------------------------
// TypeScript / JavaScript
// ---------------------------------------------------------------------

/** Bare specifiers ("react", "lodash/debounce") are always npm packages or
 * Node builtins per Node's own resolution rules — never attempted as
 * local files, which is what keeps this from "falsely resolving external
 * packages as local project files." */
export function resolveTypeScriptImport(
  fromPath: string,
  specifier: string,
  files: FileIndex,
): string | undefined {
  if (specifier.startsWith('.')) {
    return resolveRelativePath(fromPath, specifier, files, {
      extensions: TS_JS_RESOLVE_EXTENSIONS,
      indexBaseNames: ['index'],
    });
  }

  // Support TS paths / baseUrl (P1-03) without reading tsconfig.
  // Ignore single-word specifiers ('react') to avoid false positives with external packages.
  if (!specifier.includes('/')) return undefined;

  // 1. Direct match from root (e.g., baseUrl='.')
  const asRoot = resolveRelativePath('', specifier, files, {
    extensions: TS_JS_RESOLVE_EXTENSIONS,
    indexBaseNames: ['index'],
  });
  if (asRoot) return asRoot;

  // 2. Suffix match for common aliases ('@/utils', 'src/utils' via baseUrl).
  const cleanSpecifier = specifier.replace(/^[@~]\/?/, '');
  
  const candidates: string[] = [];
  for (const ext of TS_JS_RESOLVE_EXTENSIONS) {
    candidates.push(`/${cleanSpecifier}.${ext}`);
    candidates.push(`/${cleanSpecifier}/index.${ext}`);
  }

  // Find all matching files. If exactly one matches, it's a safe resolution.
  let match: string | undefined;
  for (const file of files) {
    if (candidates.some(c => file.endsWith(c))) {
      if (match) return undefined; // Ambiguous, multiple files match
      match = file;
    }
  }

  return match;
}

// ---------------------------------------------------------------------
// Dart
// ---------------------------------------------------------------------

const URI_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

/** Dart has no `./` convention — a same-directory import is just a bare
 * relative path (`'utils.dart'`), and only a URI scheme (`package:`,
 * `dart:`, ...) marks a specifier as non-local. Dart also has no
 * directory-index convention, so no indexBaseNames here. */
export function resolveDartImport(
  fromPath: string,
  specifier: string,
  files: FileIndex,
): string | undefined {
  if (URI_SCHEME_RE.test(specifier)) {
    return undefined;
  }
  return resolveRelativePath(fromPath, specifier, files, { extensions: ['dart'] });
}

// ---------------------------------------------------------------------
// Python
// ---------------------------------------------------------------------

function resolvePythonModulePath(candidate: string, files: FileIndex): string | undefined {
  const asModule = `${candidate}.py`;
  if (files.has(asModule)) {
    return asModule;
  }
  const asPackage = candidate ? `${candidate}/__init__.py` : undefined;
  if (asPackage && files.has(asPackage)) {
    return asPackage;
  }
  return undefined;
}

/**
 * Resolves `from <dots><module> import ...`. Level 1 (a single dot) means
 * "this file's own package directory"; each additional dot goes up one
 * more directory. `from . import helpers` (no module name after the dots)
 * resolves to the package's own `__init__.py` rather than the specific
 * submodule `helpers` — the parser doesn't track individual imported
 * names (see pythonParser.ts), so a bare `from .` can't distinguish "the
 * package itself" from "a submodule of it." Documented simplification,
 * not a silent wrong answer: it lands on the closest real thing.
 */
export function resolvePythonRelativeImport(
  fromPath: string,
  level: number,
  module: string,
  files: FileIndex,
): string | undefined {
  let dir = dirname(fromPath);
  for (let i = 1; i < level; i++) {
    dir = dirname(dir);
  }
  const candidate = module ? joinPath(dir, module.split('.').join('/')) : dir;
  return resolvePythonModulePath(candidate, files);
}

/** Resolves `import module.sub` / `from module.sub import ...` against the
 * workspace root — the common layout where the project's own package sits
 * directly under the repo root. Does not emulate `sys.path`, `src/`
 * layouts, or `pyproject.toml`/`setup.cfg` package discovery; those are
 * out of scope for this phase (see the Part 5 report's known limitations). */
export function resolvePythonAbsoluteImport(module: string, files: FileIndex): string | undefined {
  return resolvePythonModulePath(module.split('.').join('/'), files);
}
