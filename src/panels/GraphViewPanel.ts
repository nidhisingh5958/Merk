import * as vscode from 'vscode';
import type { HostToWebviewMessage, WebviewToHostMessage } from '../shared/messages';
import {
  addDirectory,
  addFile,
  createVscodeScannerFileSystem,
  findNode,
  getExtension,
  getWorkspaceScanRoots,
  removeNode,
  renameNode,
  updateFileMetadata,
  WorkspaceScanner,
  type ProjectRoot,
  type ScanResult,
} from '../scanner';
import { createVscodeFileContentReader, IncrementalAnalyzer } from '../dependencies';
import { interpretBatch, WorkspaceWatcher, type FileChangeEvent } from '../watcher';
import { logger } from '../utils/logger';

/**
 * Owns the lifecycle of Merk's single graph webview panel.
 *
 * This is a singleton-per-window ("currentPanel") rather than allowing many
 * panels: a project graph is a workspace-scoped view, and letting users spawn
 * duplicates would just fragment state we'll eventually want to keep in sync
 * (selection, layout, filters) once the graph engine exists. If we ever need
 * multiple simultaneous graphs (e.g. comparing two subprojects), this is the
 * seam where that would change.
 */
export class GraphViewPanel {
  private static currentPanel: GraphViewPanel | undefined;

  public static readonly viewType = 'merk.graphView';

  private readonly panel: vscode.WebviewPanel;
  private readonly extensionUri: vscode.Uri;
  private readonly scanner: WorkspaceScanner;
  private disposables: vscode.Disposable[] = [];

  /** The most recent workspace scan, kept so dependency analysis (and
   * every incremental update) can reuse the already-scanned ProjectNode
   * tree instead of scanning the filesystem again. */
  private lastScanResult: ScanResult | undefined;

  /** Created once file watching starts (after the first successful scan)
   * and never re-created for this panel's lifetime — see
   * startWatcherIfNeeded(), which guards against ever creating a second
   * one for the same panel. */
  private watcher: WorkspaceWatcher | undefined;

  /** Created lazily on the *first* dependency graph request (Part 5
   * behavior, unchanged) — but once created, Part 6 keeps it
   * incrementally up to date via the watcher regardless of which mode
   * the webview currently has open, so switching back to Dependencies
   * later never shows stale data. */
  private incrementalAnalyzer: IncrementalAnalyzer | undefined;

  public static createOrShow(extensionUri: vscode.Uri): void {
    const column = vscode.window.activeTextEditor?.viewColumn;

    if (GraphViewPanel.currentPanel) {
      GraphViewPanel.currentPanel.panel.reveal(column);
      return;
    }

    const panel = vscode.window.createWebviewPanel(
      GraphViewPanel.viewType,
      'Merk Graph',
      column ?? vscode.ViewColumn.One,
      {
        enableScripts: true,
        // Restricting resource roots to dist/webview means the webview can
        // never load arbitrary files from the user's disk or workspace —
        // only the compiled UI bundle we ship.
        localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'dist', 'webview')],
        // Large graphs are expensive to re-render; keeping the webview alive
        // in the background avoids rebuilding state every time the panel
        // loses focus. Revisit if memory becomes a concern for huge repos.
        retainContextWhenHidden: true,
      },
    );

    GraphViewPanel.currentPanel = new GraphViewPanel(panel, extensionUri);
  }

  private constructor(panel: vscode.WebviewPanel, extensionUri: vscode.Uri) {
    this.panel = panel;
    this.extensionUri = extensionUri;
    // `logger` already matches the scanner's minimal ScannerLogger shape
    // (info/warn/error), so it's passed straight through with no adapter.
    this.scanner = new WorkspaceScanner(createVscodeScannerFileSystem(), { logger });

    this.panel.webview.html = this.getHtmlForWebview(this.panel.webview);

    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);

    this.panel.webview.onDidReceiveMessage(
      (message: WebviewToHostMessage) => this.handleMessage(message),
      null,
      this.disposables,
    );
  }

  private handleMessage(message: WebviewToHostMessage): void {
    switch (message.type) {
      case 'webview:ready':
        logger.info('Graph webview reported ready.');
        void this.scanAndSendProjectTree();
        return;
      case 'webview:ping':
        this.postMessage({ type: 'host:pong' });
        return;
      case 'webview:requestDependencyGraph':
        void this.provideDependencyGraph();
        return;
    }
  }

  /**
   * Runs a workspace scan and forwards the resulting tree to the webview.
   * Scan failures are logged rather than thrown — a scan problem should
   * never take down the extension host, and WorkspaceScanner itself already
   * turns per-file/per-directory errors into ScanResult.errors rather than
   * exceptions, so this only guards against something unexpected.
   */
  private async scanAndSendProjectTree(): Promise<void> {
    try {
      const tree = await this.scanner.scan(getWorkspaceScanRoots());
      this.lastScanResult = tree;
      this.postMessage({ type: 'host:projectTree', tree });
      this.startWatcherIfNeeded();
    } catch (error) {
      logger.error('Workspace scan failed unexpectedly.', error);
    }
  }

  /**
   * Provides the dependency graph — analyzing fully only the first time
   * it's ever requested for this panel. After that, the watcher keeps
   * IncrementalAnalyzer's cache up to date as files change, so a repeat
   * request (e.g. switching back to Dependency mode) just returns the
   * current snapshot instantly instead of redoing a full analysis.
   */
  private async provideDependencyGraph(): Promise<void> {
    if (!this.lastScanResult) {
      logger.warn('Dependency graph requested before a workspace scan completed; ignoring.');
      return;
    }

    if (this.incrementalAnalyzer) {
      this.postMessage({
        type: 'host:dependencyGraph',
        graph: this.incrementalAnalyzer.snapshot(),
      });
      return;
    }

    try {
      const rootUrisById = new Map(getWorkspaceScanRoots().map((root) => [root.id, root.path]));
      const analyzer = new IncrementalAnalyzer(createVscodeFileContentReader(rootUrisById), {
        logger,
      });
      const graph = await analyzer.analyzeAll(this.lastScanResult.roots);
      this.incrementalAnalyzer = analyzer;
      this.postMessage({ type: 'host:dependencyGraph', graph });
    } catch (error) {
      logger.error('Dependency analysis failed unexpectedly.', error);
      this.postMessage({
        type: 'host:dependencyGraphError',
        message: 'Unable to analyze dependencies.',
      });
    }
  }

  /**
   * Starts watching the workspace for file changes, once, after the first
   * successful scan (watching before we have a baseline tree to update
   * would have nothing to apply changes to). The `this.watcher` guard
   * means this is safe to call again — it never creates a second watcher
   * for the same panel, however many times webview:ready fires.
   */
  private startWatcherIfNeeded(): void {
    if (this.watcher) {
      return;
    }
    const roots = getWorkspaceScanRoots();
    if (roots.length === 0) {
      return;
    }

    this.watcher = new WorkspaceWatcher(roots, { logger });
    this.disposables.push(this.watcher);
    this.disposables.push(
      this.watcher.onDidChangeBatch((events) => this.handleChangeBatch(events)),
    );
    logger.info(`Watching ${roots.length} workspace root(s) for changes.`);
  }

  private handleChangeBatch(events: readonly FileChangeEvent[]): void {
    void this.processChangeBatch(events).catch((error: unknown) => {
      logger.error('Failed to process a file change batch.', error);
    });
  }

  /**
   * The heart of Part 6: turns one debounced batch of raw file-change
   * events into a project-tree update and (if dependency analysis is
   * active) a dependency-graph update, doing the minimum work each change
   * actually requires — see treeUpdater.ts and IncrementalAnalyzer.ts for
   * where the real per-kind logic lives. This method's job is purely
   * orchestration: apply tree changes first so every dependency-side step
   * below sees the final, consistent post-batch tree (not a half-updated
   * one), then apply dependency changes, then push at most one update of
   * each kind to the webview regardless of how many files were in the
   * batch.
   */
  private async processChangeBatch(events: readonly FileChangeEvent[]): Promise<void> {
    if (!this.lastScanResult) {
      return;
    }

    const { changes, ambiguousRoots } = interpretBatch(events);
    let roots: readonly ProjectRoot[] = this.lastScanResult.roots;
    let treeChanged = false;
    const rescannedRoots = new Map<string, ProjectRoot>();

    for (const change of changes) {
      switch (change.kind) {
        case 'created':
        case 'changed': {
          const updated = await this.applyUpsert(change.rootId, change.path, roots);
          if (updated !== roots) {
            roots = updated;
            treeChanged = true;
          }
          break;
        }
        case 'deleted':
          if (findNode(roots, change.rootId, change.path)) {
            roots = removeNode(roots, change.rootId, change.path);
            treeChanged = true;
          }
          break;
        case 'renamed':
          if (findNode(roots, change.rootId, change.fromPath)) {
            roots = renameNode(roots, change.rootId, change.fromPath, change.toPath);
            treeChanged = true;
          }
          break;
      }
    }

    for (const rootId of ambiguousRoots) {
      logger.warn(
        `Watcher: ambiguous change batch for root ${rootId} (several creates and deletes in one ` +
          `window) — performing a controlled full rescan of this root only.`,
      );
      const scanRoot = getWorkspaceScanRoots().find((r) => r.id === rootId);
      if (!scanRoot) {
        continue;
      }
      const rescan = await this.scanner.scan([scanRoot]);
      const freshRoot = rescan.roots[0];
      if (freshRoot) {
        roots = roots.map((r) => (r.id === rootId ? freshRoot : r));
        rescannedRoots.set(rootId, freshRoot);
        treeChanged = true;
      }
    }

    if (treeChanged) {
      this.lastScanResult = {
        ...this.lastScanResult,
        roots: roots as ProjectRoot[],
        scannedAt: new Date().toISOString(),
      };
      this.postMessage({ type: 'host:projectTreeUpdated', tree: this.lastScanResult });
    }

    if (!this.incrementalAnalyzer) {
      return; // dependency analysis was never requested — nothing to keep warm
    }

    for (const change of changes) {
      switch (change.kind) {
        case 'created':
        case 'changed':
          await this.incrementalAnalyzer.fileChanged(change.rootId, change.path, roots);
          break;
        case 'deleted':
          this.incrementalAnalyzer.removePath(change.rootId, change.path, roots);
          break;
        case 'renamed':
          this.incrementalAnalyzer.renamePath(change.rootId, change.fromPath, change.toPath, roots);
          break;
      }
    }
    for (const freshRoot of rescannedRoots.values()) {
      await this.incrementalAnalyzer.analyzeRoot(freshRoot);
    }

    if (changes.length > 0 || rescannedRoots.size > 0) {
      this.postMessage({
        type: 'host:dependencyGraphUpdated',
        graph: this.incrementalAnalyzer.snapshot(),
      });
    }
  }

  /**
   * Applies a 'created' or 'changed' watcher event to the project tree.
   * Stats the path to find out what it actually is now (a raw watcher
   * event carries no type information), and — critically — checks what
   * the tree already knows about that path first: re-inserting an
   * already-known *directory* would wipe its existing children (treeUpdater
   * always fully replaces whatever's at the target path), so an
   * already-known directory is intentionally left alone here; its own
   * contents are managed by their own individual events.
   */
  private async applyUpsert(
    rootId: string,
    relativePath: string,
    roots: readonly ProjectRoot[],
  ): Promise<readonly ProjectRoot[]> {
    const scanRoot = getWorkspaceScanRoots().find((r) => r.id === rootId);
    if (!scanRoot) {
      return roots;
    }

    const fileUri = vscode.Uri.joinPath(vscode.Uri.parse(scanRoot.path), relativePath);
    let stat: vscode.FileStat;
    try {
      stat = await vscode.workspace.fs.stat(fileUri);
    } catch {
      // Common and harmless: gone again by the time we got to stat it
      // (e.g. a very quick create-then-delete our debounce window didn't
      // pair up). Nothing to add.
      logger.warn(`Watcher: could not stat "${relativePath}" — skipping.`);
      return roots;
    }

    const isDirectory = (stat.type & vscode.FileType.Directory) !== 0;
    const existing = findNode(roots, rootId, relativePath);

    if (isDirectory) {
      return existing?.type === 'directory' ? roots : addDirectory(roots, rootId, relativePath);
    }

    const name = relativePath.split('/').pop() ?? relativePath;
    const metadata = { size: stat.size, extension: getExtension(name) };
    return existing?.type === 'file'
      ? updateFileMetadata(roots, rootId, relativePath, metadata)
      : addFile(roots, rootId, relativePath, metadata);
  }

  private postMessage(message: HostToWebviewMessage): void {
    void this.panel.webview.postMessage(message);
  }

  private getHtmlForWebview(webview: vscode.Webview): string {
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview', 'index.js'),
    );
    const styleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview', 'index.css'),
    );

    // A fresh nonce per render lets the CSP allow-list this exact inline-free
    // script tag while still blocking any other script source — the standard
    // pattern recommended by the VS Code webview security guidelines.
    const nonce = getNonce();

    return /* html */ `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta
      http-equiv="Content-Security-Policy"
      content="default-src 'none'; style-src ${webview.cspSource}; img-src ${webview.cspSource} data:; script-src 'nonce-${nonce}';"
    />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <link href="${styleUri}" rel="stylesheet" />
    <title>Merk Graph</title>
  </head>
  <body>
    <div id="root"></div>
    <script nonce="${nonce}" src="${scriptUri}"></script>
  </body>
</html>`;
  }

  public dispose(): void {
    GraphViewPanel.currentPanel = undefined;

    this.panel.dispose();

    while (this.disposables.length) {
      const disposable = this.disposables.pop();
      disposable?.dispose();
    }
  }
}

function getNonce(): string {
  let text = '';
  const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  for (let i = 0; i < 32; i++) {
    text += possible.charAt(Math.floor(Math.random() * possible.length));
  }
  return text;
}
