import type { RawImport } from './parsers/types';
import type { DependencyEdge, DependencyNode, UnresolvedDependency } from './types';

/**
 * Everything known about one source file's own imports: its raw parsed
 * imports (kept specifically so a *different* file's create/delete can
 * trigger cheap re-resolution of this file's imports — see
 * IncrementalAnalyzer — without re-reading or re-parsing this file), plus
 * the outgoing edges/unresolved entries resolution produced from them.
 */
export interface DependencyCacheEntry {
  node: DependencyNode;
  rawImports: RawImport[];
  edges: DependencyEdge[];
  unresolved: UnresolvedDependency[];
}

/**
 * Per-file store of parsed+resolved dependency information, keyed by
 * DependencyNode id. This — not a separately-maintained DependencyGraph
 * object — is the source of truth IncrementalAnalyzer keeps up to date:
 * a full DependencyGraph snapshot is assembled from it on demand (flatten
 * every entry's node/edges/unresolved, recompute cycles) rather than
 * maintained as its own parallel structure that could drift out of sync.
 *
 * Deliberately a thin store with no policy of its own — *when* to
 * invalidate or re-populate an entry is IncrementalAnalyzer's job; this
 * class only needs to hold and retrieve entries correctly, which is what
 * makes it trivial to test in isolation from parsing/resolution.
 */
export class DependencyCache {
  private readonly entries = new Map<string, DependencyCacheEntry>();

  get(nodeId: string): DependencyCacheEntry | undefined {
    return this.entries.get(nodeId);
  }

  set(nodeId: string, entry: DependencyCacheEntry): void {
    this.entries.set(nodeId, entry);
  }

  has(nodeId: string): boolean {
    return this.entries.has(nodeId);
  }

  delete(nodeId: string): boolean {
    return this.entries.delete(nodeId);
  }

  clear(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }

  /** All node ids currently cached under `rootId` — used when a whole
   * directory (or root) needs its cached entries dropped in one go. */
  idsUnderRoot(rootId: string): string[] {
    const prefix = `${rootId}:`;
    return Array.from(this.entries.keys()).filter((id) => id.startsWith(prefix));
  }

  values(): IterableIterator<DependencyCacheEntry> {
    return this.entries.values();
  }
}
