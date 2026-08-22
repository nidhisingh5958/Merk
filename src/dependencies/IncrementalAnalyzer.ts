import type { ProjectRoot, ScannerLogger } from '../scanner/types';
import { buildFileOutcome, describeError, parseFile } from './analysis';
import { collectSourceFiles } from './DependencyAnalyzer';
import { DependencyCache, type DependencyCacheEntry } from './DependencyCache';
import { findCycles } from './cycles';
import type { RawImport } from './parsers/types';
import { ReverseDependencyIndex } from './ReverseDependencyIndex';
import { buildFileIndex, type FileIndex } from './resolver';
import {
  detectLanguage,
  type DependencyEdge,
  type DependencyGraph,
  type DependencyNode,
  type FileContentReader,
  type UnresolvedDependency,
} from './types';

const noopLogger: ScannerLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

export interface IncrementalAnalyzerOptions {
  logger?: ScannerLogger;
}

/** `id === \`${rootId}:${path}\`` holds for every DependencyNode by
 * construction throughout this codebase — safe to recover rootId by
 * trimming the known-length `:path` suffix, unlike trying to split on
 * ':' (a root id is itself a URI and can contain colons). */
function rootIdOf(node: DependencyNode): string {
  return node.id.slice(0, node.id.length - node.path.length - 1);
}

/**
 * Owns the live, incrementally-maintained view of the workspace's
 * dependency graph: a DependencyCache (one entry per source file — its
 * parsed imports and what they resolved to) plus a ReverseDependencyIndex
 * (who depends on whom). A DependencyGraph snapshot is assembled from
 * these on demand rather than kept as a separate parallel object, so
 * there is exactly one place that can drift out of sync with reality: the
 * cache itself.
 *
 * `analyzeAll` is the full-workspace pass (used for the initial analysis,
 * and as the "controlled full rescan" fallback for one root — see
 * GraphViewPanel/watcher/interpretBatch.ts for when that fallback fires).
 * Everything else is incremental: reads/parses only the one file that
 * actually changed, and re-resolves (never re-parses) any *other* cached
 * file whose resolution could plausibly have been affected — a sibling
 * file appearing or disappearing. Re-resolution reuses each file's stored
 * `rawImports`, so it costs a handful of string/Set operations per
 * candidate file, not a re-read or re-parse.
 */
export class IncrementalAnalyzer {
  readonly cache = new DependencyCache();
  readonly reverseIndex = new ReverseDependencyIndex();

  private readonly reader: FileContentReader;
  private readonly logger: ScannerLogger;

  constructor(reader: FileContentReader, options: IncrementalAnalyzerOptions = {}) {
    this.reader = reader;
    this.logger = options.logger ?? noopLogger;
  }

  /** Full analysis of every root, replacing the entire cache/index. */
  async analyzeAll(roots: readonly ProjectRoot[]): Promise<DependencyGraph> {
    this.cache.clear();
    this.reverseIndex.clear();

    for (const root of roots) {
      await this.analyzeRootInto(root);
    }

    this.logger.info(
      `Dependency analysis: ${this.cache.size} file(s) across ${roots.length} root(s).`,
    );
    return this.snapshot();
  }

  /** Full analysis of a single root, replacing only that root's cache
   * entries. Used as the "controlled full rescan" fallback when an
   * incremental update would be unsafe/ambiguous for one root — other
   * roots' entries are untouched (see idsUnderRoot). */
  async analyzeRoot(root: ProjectRoot): Promise<DependencyGraph> {
    for (const staleId of this.cache.idsUnderRoot(root.id)) {
      this.cache.delete(staleId);
      this.reverseIndex.removeFile(staleId);
    }
    await this.analyzeRootInto(root);
    this.logger.info(`Dependency analysis: full rescan of root ${root.id} complete.`);
    return this.snapshot();
  }

  private async analyzeRootInto(root: ProjectRoot): Promise<void> {
    const fileIndex = buildFileIndex(root);

    for (const fileNode of collectSourceFiles(root)) {
      const language = detectLanguage(fileNode.path);
      if (!language) {
        continue;
      }

      let content: string;
      try {
        content = await this.reader.readText(root.id, fileNode.path);
      } catch (error) {
        this.logger.warn(`Could not read ${fileNode.path}: ${describeError(error)}`);
        continue;
      }

      const sourceNode: DependencyNode = {
        id: fileNode.id,
        path: fileNode.path,
        language,
        label: fileNode.name,
      };

      let rawImports: RawImport[];
      try {
        rawImports = parseFile(language, { path: fileNode.path, content });
      } catch (error) {
        this.logger.warn(`Failed to parse ${fileNode.path}: ${describeError(error)}`);
        rawImports = [];
      }

      const outcome = buildFileOutcome(root.id, sourceNode, rawImports, fileIndex);
      this.cache.set(sourceNode.id, {
        node: sourceNode,
        rawImports,
        edges: outcome.edges,
        unresolved: outcome.unresolved,
      });
      for (const edge of outcome.edges) {
        this.reverseIndex.addEdge(edge.source, edge.target);
      }
    }
  }

  /**
   * A file was created or modified. Re-reads, re-parses, and re-resolves
   * *only* this file. If it's newly visible (wasn't cached before), also
   * cheaply re-checks every other cached file's *unresolved* imports in
   * the same root in case this new file is exactly what one of them was
   * looking for (task requirement: a new file some existing file already
   * imports should become visible without a manual refresh) — modifying
   * an *existing* file's content never needs that check, since its path
   * (the only thing resolution depends on) hasn't changed.
   *
   * Expects the caller to have already applied the corresponding
   * treeUpdater change, so `roots` reflects the new/changed file.
   */
  async fileChanged(
    rootId: string,
    relativePath: string,
    roots: readonly ProjectRoot[],
  ): Promise<DependencyGraph> {
    const language = detectLanguage(relativePath);
    if (!language) {
      return this.snapshot(); // unsupported file type — nothing for dependency analysis to do
    }

    const root = roots.find((r) => r.id === rootId);
    if (!root) {
      this.logger.warn(`Incremental update: unknown workspace root ${rootId}.`);
      return this.snapshot();
    }

    const nodeId = `${rootId}:${relativePath}`;
    const isNewFile = !this.cache.has(nodeId);
    const label = relativePath.split('/').pop() ?? relativePath;
    const sourceNode: DependencyNode = { id: nodeId, path: relativePath, language, label };

    let content: string;
    try {
      content = await this.reader.readText(rootId, relativePath);
    } catch (error) {
      this.logger.warn(
        `Incremental update: could not read ${relativePath}: ${describeError(error)}`,
      );
      return this.snapshot();
    }

    let rawImports: RawImport[];
    try {
      rawImports = parseFile(language, { path: relativePath, content });
    } catch (error) {
      this.logger.warn(
        `Incremental update: failed to parse ${relativePath}: ${describeError(error)}`,
      );
      rawImports = [];
    }

    const fileIndex = buildFileIndex(root);
    const outcome = buildFileOutcome(rootId, sourceNode, rawImports, fileIndex);
    this.cache.set(nodeId, {
      node: sourceNode,
      rawImports,
      edges: outcome.edges,
      unresolved: outcome.unresolved,
    });
    this.reverseIndex.updateSourceDependencies(
      nodeId,
      outcome.edges.map((e) => e.target),
    );

    if (isNewFile) {
      this.reresolveUnresolvedEntries(rootId, fileIndex);
    }

    this.logger.info(`Incremental dependency update: reanalyzed ${relativePath}.`);
    return this.snapshot();
  }

  /**
   * A file *or* directory was deleted — the caller doesn't need to know
   * which in advance (a raw watcher delete event can't reliably tell us,
   * and by the time we'd ask the tree it may already be gone from there
   * too): this removes the exact cache entry at `relativePath` if there
   * is one (the file case) *and* every cached entry nested under it as a
   * directory prefix (the directory case) — for a plain file, the prefix
   * match simply finds nothing extra. Same "generalize over both instead
   * of requiring the caller to disambiguate" approach treeUpdater.removeNode
   * takes for the project tree itself.
   *
   * Cheaply re-resolves every direct dependent's imports (captured before
   * removal) so an import that pointed at something now-removed correctly
   * becomes unresolved instead of silently pointing at a node that no
   * longer exists. Expects the caller to have already applied the
   * corresponding treeUpdater.removeNode.
   */
  removePath(rootId: string, relativePath: string, roots: readonly ProjectRoot[]): DependencyGraph {
    const nodeId = `${rootId}:${relativePath}`;
    const prefix = `${nodeId}/`;
    const idsToRemove = this.cache
      .idsUnderRoot(rootId)
      .filter((id) => id === nodeId || id.startsWith(prefix));

    this.removeAndReresolveDependents(rootId, idsToRemove, roots);
    this.logger.info(
      `Incremental dependency update: removed ${relativePath} (${idsToRemove.length} file(s)).`,
    );
    return this.snapshot();
  }

  private removeAndReresolveDependents(
    rootId: string,
    idsToRemove: readonly string[],
    roots: readonly ProjectRoot[],
  ): void {
    const removedSet = new Set(idsToRemove);
    const dependentsToRecheck = new Set<string>();
    for (const id of idsToRemove) {
      for (const dependent of this.reverseIndex.getDependents(id)) {
        if (!removedSet.has(dependent)) {
          dependentsToRecheck.add(dependent);
        }
      }
    }

    for (const id of idsToRemove) {
      this.cache.delete(id);
      this.reverseIndex.removeFile(id);
    }

    const root = roots.find((r) => r.id === rootId);
    if (!root || dependentsToRecheck.size === 0) {
      return;
    }
    const fileIndex = buildFileIndex(root);
    for (const dependentId of dependentsToRecheck) {
      this.reresolveEntry(dependentId, rootId, fileIndex);
    }
  }

  /**
   * A file or directory moved/was renamed from `fromPath` to `toPath`.
   * Content is assumed unchanged (a pure rename never touches file bytes)
   * so this never re-reads or re-parses — it re-derives every affected
   * cached entry's id/path and re-resolves its *already-parsed* imports
   * against the new path (relative imports resolve differently from a
   * different directory), and — exactly like a delete — re-checks
   * whoever depended on the old path(s), since those edges are now stale.
   * Expects the caller to have already applied the treeUpdater rename.
   *
   * Only reliable for the case the watcher can unambiguously identify as
   * a single rename (see watcher/interpretBatch.ts) — anything messier
   * takes the full-rescan fallback instead, so this method never needs to
   * guess.
   */
  renamePath(
    rootId: string,
    fromPath: string,
    toPath: string,
    roots: readonly ProjectRoot[],
  ): DependencyGraph {
    const affected = this.cache.idsUnderRoot(rootId).filter((id) => {
      const entry = this.cache.get(id)!;
      return entry.node.path === fromPath || entry.node.path.startsWith(`${fromPath}/`);
    });

    const root = roots.find((r) => r.id === rootId);
    const fileIndex = root ? buildFileIndex(root) : undefined;

    const dependentsToRecheck = new Set<string>();
    const movedIds = new Set(affected);

    for (const oldId of affected) {
      const entry = this.cache.get(oldId)!;
      for (const dependent of this.reverseIndex.getDependents(oldId)) {
        if (!movedIds.has(dependent)) {
          dependentsToRecheck.add(dependent);
        }
      }

      const newPath =
        entry.node.path === fromPath ? toPath : toPath + entry.node.path.slice(fromPath.length);
      this.cache.delete(oldId);
      this.reverseIndex.removeFile(oldId);

      const newLanguage = detectLanguage(newPath);
      if (!newLanguage || !fileIndex) {
        continue; // moved somewhere no longer supported (or unknown root) — just drop it
      }
      const newId = `${rootId}:${newPath}`;
      const newNode: DependencyNode = {
        id: newId,
        path: newPath,
        language: newLanguage,
        label: newPath.split('/').pop() ?? newPath,
      };
      const outcome = buildFileOutcome(rootId, newNode, entry.rawImports, fileIndex);
      this.cache.set(newId, {
        node: newNode,
        rawImports: entry.rawImports,
        edges: outcome.edges,
        unresolved: outcome.unresolved,
      });
      for (const edge of outcome.edges) {
        this.reverseIndex.addEdge(edge.source, edge.target);
      }
    }

    if (fileIndex) {
      for (const dependentId of dependentsToRecheck) {
        this.reresolveEntry(dependentId, rootId, fileIndex);
      }
      // The new path(s) might also be exactly what some unrelated
      // previously-unresolved import was waiting for.
      this.reresolveUnresolvedEntries(rootId, fileIndex);
    }

    this.logger.info(`Incremental dependency update: renamed ${fromPath} -> ${toPath}.`);
    return this.snapshot();
  }

  private reresolveEntry(nodeId: string, rootId: string, fileIndex: FileIndex): void {
    const entry = this.cache.get(nodeId);
    if (!entry) {
      return;
    }
    const outcome = buildFileOutcome(rootId, entry.node, entry.rawImports, fileIndex);
    this.cache.set(nodeId, { ...entry, edges: outcome.edges, unresolved: outcome.unresolved });
    this.reverseIndex.updateSourceDependencies(
      nodeId,
      outcome.edges.map((e) => e.target),
    );
  }

  private reresolveUnresolvedEntries(rootId: string, fileIndex: FileIndex): void {
    for (const entry of Array.from(this.cache.values())) {
      if (entry.unresolved.length === 0 || rootIdOf(entry.node) !== rootId) {
        continue;
      }
      this.reresolveEntry(entry.node.id, rootId, fileIndex);
    }
  }

  /** Assembles the current DependencyGraph from the cache — flattens
   * every entry's node/edges/unresolved and recomputes cycle information
   * fresh (cheap: no I/O, see cycles.ts). */
  snapshot(): DependencyGraph {
    const nodes: DependencyNode[] = [];
    const edges: DependencyEdge[] = [];
    const unresolved: UnresolvedDependency[] = [];

    for (const entry of this.cache.values()) {
      nodes.push(entry.node);
      edges.push(...entry.edges);
      unresolved.push(...entry.unresolved);
    }

    const cycles = findCycles(nodes, edges);

    return {
      nodes,
      edges,
      unresolvedDependencies: unresolved,
      cycles,
      stats: {
        filesAnalyzed: nodes.length,
        dependenciesFound: edges.length + unresolved.length,
        resolvedDependencies: edges.length,
        unresolvedDependencies: unresolved.length,
        circularDependencyCount: cycles.length,
      },
      analyzedAt: new Date().toISOString(),
    };
  }
}

export type { DependencyCacheEntry };
