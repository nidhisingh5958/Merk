const EMPTY_SET: ReadonlySet<string> = new Set();

function addToSetMap(map: Map<string, Set<string>>, key: string, value: string): void {
  let set = map.get(key);
  if (!set) {
    set = new Set();
    map.set(key, set);
  }
  set.add(value);
}

function removeFromSetMap(map: Map<string, Set<string>>, key: string, value: string): void {
  const set = map.get(key);
  if (!set) {
    return;
  }
  set.delete(value);
  if (set.size === 0) {
    map.delete(key);
  }
}

/**
 * Tracks "who imports what" in both directions, so IncrementalAnalyzer can
 * answer "if this file changes, who might be affected?" in O(1) instead of
 * scanning every file's edges. Maintains forward (source → targets) and
 * reverse (target → sources) maps in lockstep internally — every mutating
 * method updates both — so callers never need to reconstruct the reverse
 * mapping themselves or risk the two drifting out of sync.
 *
 * Example from the task:
 *
 *   A → B
 *   C → B
 *   D → C
 *
 *   getDependents('B') → {A, C}
 *   getDependents('C') → {D}
 */
export class ReverseDependencyIndex {
  private readonly dependents = new Map<string, Set<string>>(); // target -> sources
  private readonly dependencies = new Map<string, Set<string>>(); // source -> targets

  addEdge(source: string, target: string): void {
    addToSetMap(this.dependents, target, source);
    addToSetMap(this.dependencies, source, target);
  }

  removeEdge(source: string, target: string): void {
    removeFromSetMap(this.dependents, target, source);
    removeFromSetMap(this.dependencies, source, target);
  }

  /** Replaces every one of `source`'s outgoing edges with `newTargets` in
   * one operation — the usual way this index gets updated in practice,
   * since re-resolving a file produces its whole new target *set*, not
   * one edge at a time. Only the actual differences are added/removed. */
  updateSourceDependencies(source: string, newTargets: readonly string[]): void {
    const oldTargets = new Set(this.dependencies.get(source) ?? EMPTY_SET);
    const newSet = new Set(newTargets);

    for (const oldTarget of oldTargets) {
      if (!newSet.has(oldTarget)) {
        this.removeEdge(source, oldTarget);
      }
    }
    for (const newTarget of newSet) {
      if (!oldTargets.has(newTarget)) {
        this.addEdge(source, newTarget);
      }
    }
  }

  /** Files that import `target`, directly. */
  getDependents(target: string): ReadonlySet<string> {
    return this.dependents.get(target) ?? EMPTY_SET;
  }

  /** Files that `source` imports, directly. */
  getDependencies(source: string): ReadonlySet<string> {
    return this.dependencies.get(source) ?? EMPTY_SET;
  }

  /** Removes `nodeId` entirely: as a target (nobody's dependency list
   * references it anymore) and as a source (its own outgoing edges are
   * dropped from every target it pointed to). Used when a file is
   * deleted — see IncrementalAnalyzer.fileDeleted. */
  removeFile(nodeId: string): void {
    const targets = this.dependencies.get(nodeId);
    if (targets) {
      for (const target of targets) {
        removeFromSetMap(this.dependents, target, nodeId);
      }
      this.dependencies.delete(nodeId);
    }

    const sources = this.dependents.get(nodeId);
    if (sources) {
      for (const source of sources) {
        removeFromSetMap(this.dependencies, source, nodeId);
      }
      this.dependents.delete(nodeId);
    }
  }

  clear(): void {
    this.dependents.clear();
    this.dependencies.clear();
  }
}
