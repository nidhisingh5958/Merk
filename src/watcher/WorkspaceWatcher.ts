import * as vscode from 'vscode';
import {
  createDefaultIgnoreRules,
  IgnoreMatcher,
  type IgnoreRuleSet,
} from '../scanner/ignoreRules';
import type { ScanRoot, ScannerLogger } from '../scanner/types';
import { ChangeDebouncer } from './ChangeDebouncer';
import { isIgnoredPath } from './ignoreRules';
import type { FileChangeEvent } from './types';

const noopLogger: ScannerLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

export interface WorkspaceWatcherOptions {
  debounceMs?: number;
  ignoreRules?: IgnoreRuleSet;
  logger?: ScannerLogger;
}

/**
 * Watches every supported workspace root for file changes and emits
 * debounced, ignore-filtered batches of FileChangeEvent — the vscode-
 * specific boundary for the watching subsystem (mirrors
 * scanner/vscodeAdapter.ts and dependencies/vscodeAdapter.ts: this is the
 * one file here that imports `vscode`; the actual coalescing and
 * rename-inference logic it delegates to, ChangeDebouncer and
 * interpretBatch, are plain and directly unit tested).
 *
 * One real `vscode.FileSystemWatcher` per workspace root (via
 * RelativePattern), rather than a single global watcher, so every event
 * is unambiguously attributable to the root it came from — required for
 * "a change in root A must never affect root B" in a multi-root
 * workspace.
 *
 * Watches broadly (`**\/*` per root) and filters in the callback rather
 * than trying to bake ignore rules into the watcher's glob pattern:
 * `createFileSystemWatcher` takes one positive glob with no clean
 * "exclude" syntax, and the OS-level recursive watch this creates is
 * cheap regardless of what ends up filtered out — the cost that actually
 * matters (parsing, dependency analysis) never happens for a filtered
 * path, since filtering happens before anything is ever queued.
 */
export class WorkspaceWatcher implements vscode.Disposable {
  private readonly matcher: IgnoreMatcher;
  private readonly logger: ScannerLogger;
  private readonly debouncer: ChangeDebouncer;
  private readonly watchers: vscode.FileSystemWatcher[] = [];
  private readonly listeners = new Set<(events: readonly FileChangeEvent[]) => void>();
  private disposed = false;

  constructor(roots: readonly ScanRoot[], options: WorkspaceWatcherOptions = {}) {
    this.matcher = new IgnoreMatcher(options.ignoreRules ?? createDefaultIgnoreRules());
    this.logger = options.logger ?? noopLogger;
    this.debouncer = new ChangeDebouncer((events) => this.emit(events), {
      debounceMs: options.debounceMs,
    });

    for (const root of roots) {
      this.watchRoot(root);
    }
  }

  private watchRoot(root: ScanRoot): void {
    const pattern = new vscode.RelativePattern(vscode.Uri.parse(root.path), '**/*');
    const watcher = vscode.workspace.createFileSystemWatcher(pattern);

    watcher.onDidCreate((uri) => this.handleRawEvent('created', uri));
    watcher.onDidChange((uri) => this.handleRawEvent('changed', uri));
    watcher.onDidDelete((uri) => this.handleRawEvent('deleted', uri));

    this.watchers.push(watcher);
  }

  private handleRawEvent(type: FileChangeEvent['type'], uri: vscode.Uri): void {
    if (this.disposed) {
      return;
    }

    const folder = vscode.workspace.getWorkspaceFolder(uri);
    if (!folder) {
      return; // outside any known workspace root — shouldn't happen, defensive only
    }

    const relativePath = vscode.workspace.asRelativePath(uri, false);
    if (isIgnoredPath(relativePath, this.matcher)) {
      return;
    }

    this.debouncer.push({ type, path: relativePath, rootId: folder.uri.toString() });
  }

  private emit(events: readonly FileChangeEvent[]): void {
    for (const event of events) {
      this.logger.info(`Watcher: ${event.type} ${event.path}`);
    }
    for (const listener of this.listeners) {
      listener(events);
    }
  }

  /** Subscribes to debounced, coalesced change batches. Returns a
   * Disposable to unsubscribe — does not stop the watcher itself. */
  onDidChangeBatch(listener: (events: readonly FileChangeEvent[]) => void): vscode.Disposable {
    this.listeners.add(listener);
    return new vscode.Disposable(() => this.listeners.delete(listener));
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.debouncer.dispose();
    for (const watcher of this.watchers) {
      watcher.dispose();
    }
    this.watchers.length = 0;
    this.listeners.clear();
  }
}
