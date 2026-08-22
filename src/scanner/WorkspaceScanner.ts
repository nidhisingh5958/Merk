import type { ScannerDirEntry, ScannerFileSystem } from './fileSystem';
import { createDefaultIgnoreRules, IgnoreMatcher, type IgnoreRuleSet } from './ignoreRules';
import type {
  ProjectNode,
  ProjectNodeType,
  ProjectRoot,
  ScanError,
  ScanResult,
  ScanRoot,
  ScannerLogger,
  ScanStats,
} from './types';

const noopLogger: ScannerLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

export interface WorkspaceScannerOptions {
  ignoreRules?: IgnoreRuleSet;
  /** Max directory entries processed concurrently at any one level. Bounds
   * how many filesystem calls are in flight at once so a huge repository
   * doesn't fire thousands of simultaneous readDirectory/stat calls —
   * without this, scanning a large monorepo could exhaust file descriptors
   * or overwhelm a remote/virtual filesystem provider. */
  concurrency?: number;
  logger?: ScannerLogger;
}

type MutableStats = {
  fileCount: number;
  directoryCount: number;
  symlinkCount: number;
  errorCount: number;
};

const DEFAULT_CONCURRENCY = 8;

/**
 * Builds a ProjectNode tree from one or more workspace roots.
 *
 * Design notes:
 * - Never follows symlinks. A symlinked directory is recorded as a leaf
 *   `symlink` node instead of being recursed into, which sidesteps symlink
 *   cycles entirely rather than trying to detect them. Revisit if Merk ever
 *   needs to graph what a symlink points to.
 * - Never throws on a per-entry filesystem error (permission denied, a file
 *   deleted between listing and stat, ...). Each failure is recorded in
 *   `ScanResult.errors` and logged, and the scan continues. The only way
 *   `scan()` rejects is an unexpected non-filesystem bug.
 * - Bounded concurrency (see WorkspaceScannerOptions.concurrency) plus
 *   skipping ignored directories *before* recursing into or stat-ing them
 *   keeps this viable on large repositories without an artificial cap on
 *   how much it will scan.
 */
export class WorkspaceScanner {
  private readonly fs: ScannerFileSystem;
  private readonly ignoreMatcher: IgnoreMatcher;
  private readonly concurrency: number;
  private readonly logger: ScannerLogger;

  constructor(fs: ScannerFileSystem, options: WorkspaceScannerOptions = {}) {
    this.fs = fs;
    this.ignoreMatcher = new IgnoreMatcher(options.ignoreRules ?? createDefaultIgnoreRules());
    this.concurrency = options.concurrency ?? DEFAULT_CONCURRENCY;
    this.logger = options.logger ?? noopLogger;
  }

  async scan(roots: readonly ScanRoot[]): Promise<ScanResult> {
    const start = Date.now();
    const errors: ScanError[] = [];
    const stats: MutableStats = { fileCount: 0, directoryCount: 0, symlinkCount: 0, errorCount: 0 };

    if (roots.length === 0) {
      this.logger.warn('Workspace scan requested with no workspace roots open.');
      return this.finish([], errors, stats, start);
    }

    this.logger.info(`Starting workspace scan across ${roots.length} root(s).`);
    const scannedRoots = await Promise.all(roots.map((root) => this.scanRoot(root, errors, stats)));

    const result = this.finish(scannedRoots, errors, stats, start);
    this.logger.info(
      `Workspace scan finished in ${result.stats.durationMs}ms: ` +
        `${stats.fileCount} files, ${stats.directoryCount} directories, ` +
        `${stats.symlinkCount} symlinks, ${stats.errorCount} errors.`,
    );
    return result;
  }

  private finish(
    roots: ProjectRoot[],
    errors: ScanError[],
    stats: MutableStats,
    start: number,
  ): ScanResult {
    const durationMs = Date.now() - start;
    const finalStats: ScanStats = { ...stats, durationMs };
    return { roots, stats: finalStats, errors, scannedAt: new Date().toISOString() };
  }

  private async scanRoot(
    root: ScanRoot,
    errors: ScanError[],
    stats: MutableStats,
  ): Promise<ProjectRoot> {
    stats.directoryCount++;
    const children = await this.scanDirectory(root.path, '', root.id, errors, stats);
    return {
      id: root.id,
      name: root.name,
      path: '',
      type: 'directory',
      children,
      rootIndex: root.index,
    };
  }

  private async scanDirectory(
    absolutePath: string,
    relativePath: string,
    rootId: string,
    errors: ScanError[],
    stats: MutableStats,
  ): Promise<ProjectNode[]> {
    let entries: readonly ScannerDirEntry[];
    try {
      entries = await this.fs.readDirectory(absolutePath);
    } catch (error) {
      this.recordError(errors, stats, relativePath || '.', error);
      return [];
    }

    const visible = entries.filter(
      (entry) => !this.ignoreMatcher.isIgnored(entry.name, entry.kind),
    );

    const nodes = await mapWithConcurrency(visible, this.concurrency, (entry) => {
      const childAbsolutePath = this.fs.join(absolutePath, entry.name);
      const childRelativePath = relativePath ? `${relativePath}/${entry.name}` : entry.name;
      return this.scanEntry(entry, childAbsolutePath, childRelativePath, rootId, errors, stats);
    });

    return nodes.filter((node): node is ProjectNode => node !== undefined).sort(compareNodes);
  }

  private async scanEntry(
    entry: ScannerDirEntry,
    absolutePath: string,
    relativePath: string,
    rootId: string,
    errors: ScanError[],
    stats: MutableStats,
  ): Promise<ProjectNode | undefined> {
    const id = `${rootId}:${relativePath}`;

    switch (entry.kind) {
      case 'directory': {
        stats.directoryCount++;
        const children = await this.scanDirectory(
          absolutePath,
          relativePath,
          rootId,
          errors,
          stats,
        );
        return { id, name: entry.name, path: relativePath, type: 'directory', children };
      }
      case 'symlink': {
        stats.symlinkCount++;
        return { id, name: entry.name, path: relativePath, type: 'symlink' };
      }
      case 'file': {
        let size: number;
        try {
          size = (await this.fs.stat(absolutePath)).size;
        } catch (error) {
          this.recordError(errors, stats, relativePath, error);
          return undefined;
        }
        stats.fileCount++;
        return {
          id,
          name: entry.name,
          path: relativePath,
          type: 'file',
          extension: getExtension(entry.name),
          size,
        };
      }
      default:
        this.logger.warn(`Skipping entry of unknown kind: ${relativePath}`);
        return undefined;
    }
  }

  private recordError(
    errors: ScanError[],
    stats: MutableStats,
    path: string,
    error: unknown,
  ): void {
    stats.errorCount++;
    const message = error instanceof Error ? error.message : String(error);
    errors.push({ path, message });
    this.logger.warn(`Scan error at "${path}": ${message}`);
  }
}

const TYPE_ORDER: Record<ProjectNodeType, number> = { directory: 0, file: 1, symlink: 2 };

/** Exported so treeUpdater.ts (Part 6) can keep incrementally-inserted
 * siblings in the exact same order a fresh scan would produce, without
 * duplicating this comparator. */
export function compareNodes(a: ProjectNode, b: ProjectNode): number {
  if (a.type !== b.type) {
    return TYPE_ORDER[a.type] - TYPE_ORDER[b.type];
  }
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
}

/** Exported for the same reason as compareNodes — treeUpdater.ts needs to
 * compute a new file's extension exactly the way a fresh scan would. */
export function getExtension(fileName: string): string | undefined {
  const lastDot = fileName.lastIndexOf('.');
  // lastDot <= 0 covers both "no dot" (-1) and a dotfile with no further dot
  // (e.g. ".gitignore"), neither of which has a conventional "extension".
  if (lastDot <= 0) {
    return undefined;
  }
  return fileName.slice(lastDot + 1).toLowerCase();
}

/**
 * Runs `fn` over `items` with at most `limit` calls in flight at once,
 * preserving result order. A small hand-rolled worker pool rather than a
 * dependency — see WorkspaceScannerOptions.concurrency for why this exists.
 */
async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIndex = 0;

  async function worker(): Promise<void> {
    for (;;) {
      const currentIndex = nextIndex++;
      if (currentIndex >= items.length) {
        return;
      }
      results[currentIndex] = await fn(items[currentIndex]);
    }
  }

  const workerCount = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}
