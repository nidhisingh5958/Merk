import * as vscode from 'vscode';
import type { HostToWebviewMessage, WebviewToHostMessage } from '../shared/messages';
import {
  createVscodeScannerFileSystem,
  getWorkspaceScanRoots,
  WorkspaceScanner,
  type ScanResult,
} from '../scanner';
import { createVscodeFileContentReader, DependencyAnalyzer } from '../dependencies';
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

  /** The most recent workspace scan, kept so dependency analysis can reuse
   * the already-scanned ProjectNode tree instead of scanning the
   * filesystem again — see analyzeDependencies(). */
  private lastScanResult: ScanResult | undefined;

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
        void this.analyzeDependencies();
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
    } catch (error) {
      logger.error('Workspace scan failed unexpectedly.', error);
    }
  }

  /**
   * Analyzes dependencies for the *already-scanned* tree — never rescans
   * the filesystem. A DependencyAnalyzer (and the file-content reader it
   * needs) is built fresh per request rather than cached on the instance:
   * workspace folders could in principle change between requests, and
   * re-deriving the tiny root-URI map from getWorkspaceScanRoots() costs
   * nothing (no filesystem access, just reads workspaceFolders).
   */
  private async analyzeDependencies(): Promise<void> {
    if (!this.lastScanResult) {
      logger.warn('Dependency graph requested before a workspace scan completed; ignoring.');
      return;
    }

    try {
      const rootUrisById = new Map(getWorkspaceScanRoots().map((root) => [root.id, root.path]));
      const analyzer = new DependencyAnalyzer(createVscodeFileContentReader(rootUrisById), {
        logger,
      });
      const graph = await analyzer.analyze(this.lastScanResult.roots);
      this.postMessage({ type: 'host:dependencyGraph', graph });
    } catch (error) {
      logger.error('Dependency analysis failed unexpectedly.', error);
      this.postMessage({
        type: 'host:dependencyGraphError',
        message: 'Unable to analyze dependencies.',
      });
    }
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
