import type { ProjectNode, ProjectRoot, ScannerLogger } from '../scanner/types';
import { parseDart } from './parsers/dartParser';
import { parsePython } from './parsers/pythonParser';
import { parseTypeScript } from './parsers/typescriptParser';
import type { RawImport, SourceFile } from './parsers/types';
import {
  buildFileIndex,
  resolveDartImport,
  resolvePythonAbsoluteImport,
  resolvePythonRelativeImport,
  resolveTypeScriptImport,
  type FileIndex,
} from './resolver';
import {
  detectLanguage,
  type DependencyEdge,
  type DependencyGraph,
  type DependencyNode,
  type FileContentReader,
  type SupportedLanguage,
  type UnresolvedDependency,
  type UnresolvedReason,
} from './types';

const noopLogger: ScannerLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

export interface DependencyAnalyzerOptions {
  logger?: ScannerLogger;
}

/**
 * Builds a DependencyGraph from an already-scanned ProjectNode tree.
 *
 * Deliberately takes the *tree* WorkspaceScanner already produced rather
 * than walking the filesystem again — see resolver.ts's FileIndex, built
 * once per root straight from that tree. The only new I/O this subsystem
 * does that the scanner didn't is reading file *contents* (the scanner
 * only ever recorded metadata), via the injected FileContentReader — same
 * seam-by-injection pattern as WorkspaceScanner's ScannerFileSystem, for
 * the same reason: it keeps this class testable with an in-memory fake
 * and free of any `vscode` import (see vscodeAdapter.ts for the one file
 * that isn't).
 */
export class DependencyAnalyzer {
  private readonly reader: FileContentReader;
  private readonly logger: ScannerLogger;

  constructor(reader: FileContentReader, options: DependencyAnalyzerOptions = {}) {
    this.reader = reader;
    this.logger = options.logger ?? noopLogger;
  }

  async analyze(roots: readonly ProjectRoot[]): Promise<DependencyGraph> {
    const nodes: DependencyNode[] = [];
    const edges: DependencyEdge[] = [];
    const unresolved: UnresolvedDependency[] = [];
    let filesAnalyzed = 0;

    for (const root of roots) {
      const fileIndex = buildFileIndex(root);
      const sourceFiles = collectSourceFiles(root);

      for (const fileNode of sourceFiles) {
        const language = detectLanguage(fileNode.path);
        if (!language) {
          continue; // shouldn't happen — collectSourceFiles already filtered — defensive only
        }

        let content: string;
        try {
          content = await this.reader.readText(root.id, fileNode.path);
        } catch (error) {
          this.logger.warn(`Could not read ${fileNode.path}: ${describeError(error)}`);
          continue;
        }

        filesAnalyzed++;
        nodes.push({ id: fileNode.id, path: fileNode.path, language, label: fileNode.name });

        let rawImports: RawImport[];
        try {
          rawImports = parseFile(language, { path: fileNode.path, content });
        } catch (error) {
          this.logger.warn(`Failed to parse ${fileNode.path}: ${describeError(error)}`);
          continue;
        }

        const seenTargets = new Set<string>();
        for (const raw of rawImports) {
          const resolvedPath = resolveImport(language, fileNode.path, raw, fileIndex);

          if (resolvedPath && detectLanguage(resolvedPath)) {
            const targetId = `${root.id}:${resolvedPath}`;
            const edgeId = `${fileNode.id}->${targetId}`;
            if (!seenTargets.has(edgeId)) {
              seenTargets.add(edgeId);
              edges.push({
                id: edgeId,
                source: fileNode.id,
                target: targetId,
                importType: raw.kind,
                specifier: raw.specifier,
              });
            }
            continue;
          }

          unresolved.push({
            sourceId: fileNode.id,
            specifier: raw.specifier,
            kind: raw.kind,
            line: raw.line,
            reason: classifyUnresolved(language, raw, resolvedPath !== undefined),
          });
        }
      }
    }

    const cycles = findCycles(nodes, edges);

    return {
      nodes,
      edges,
      unresolvedDependencies: unresolved,
      cycles,
      stats: {
        filesAnalyzed,
        dependenciesFound: edges.length + unresolved.length,
        resolvedDependencies: edges.length,
        unresolvedDependencies: unresolved.length,
        circularDependencyCount: cycles.length,
      },
      analyzedAt: new Date().toISOString(),
    };
  }
}

function collectSourceFiles(root: ProjectRoot): ProjectNode[] {
  const files: ProjectNode[] = [];
  const visit = (node: ProjectNode): void => {
    if (node.type === 'file') {
      if (detectLanguage(node.path)) {
        files.push(node);
      }
    } else if (node.type === 'directory') {
      for (const child of node.children ?? []) {
        visit(child);
      }
    }
  };
  visit(root);
  return files;
}

function parseFile(language: SupportedLanguage, file: SourceFile): RawImport[] {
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

function resolveImport(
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
function classifyUnresolved(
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

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Finds circular dependency clusters via Tarjan's strongly-connected-
 * components algorithm — O(V+E), and the standard approach for "does this
 * directed graph have cycles, and which nodes are in them" without
 * enumerating every individual simple cycle (which is exponential in the
 * worst case for a dense graph). Each SCC of size > 1, plus any single
 * node with a direct self-import, is reported as one cycle.
 *
 * Recursive (one stack frame per node in a DFS branch) — fine for
 * realistic projects, but a pathological, very deep linear import chain
 * could exhaust the call stack. Documented as a known limitation rather
 * than solved here; an iterative rewrite is the fix if it's ever hit.
 */
function findCycles(
  nodes: readonly DependencyNode[],
  edges: readonly DependencyEdge[],
): string[][] {
  const adjacency = new Map<string, string[]>();
  for (const node of nodes) {
    adjacency.set(node.id, []);
  }
  for (const edge of edges) {
    adjacency.get(edge.source)?.push(edge.target);
  }

  let counter = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const cycles: string[][] = [];

  const strongConnect = (v: string): void => {
    indices.set(v, counter);
    lowlink.set(v, counter);
    counter++;
    stack.push(v);
    onStack.add(v);

    for (const w of adjacency.get(v) ?? []) {
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v)!, indices.get(w)!));
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const component: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        component.push(w);
      } while (w !== v);

      const isSelfLoop =
        component.length === 1 && (adjacency.get(component[0]) ?? []).includes(component[0]);
      if (component.length > 1 || isSelfLoop) {
        cycles.push(component.reverse());
      }
    }
  };

  for (const node of nodes) {
    if (!indices.has(node.id)) {
      strongConnect(node.id);
    }
  }

  return cycles;
}
