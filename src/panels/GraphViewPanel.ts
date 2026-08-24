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
import { ArchitectureAnalyzer } from '../architecture/ArchitectureAnalyzer';
import type { ArchitectureAnalysis } from '../architecture/types';
import { AiAssistant } from '../ai/AiAssistant';
import { buildNodeNeighborhood } from '../ai/AiContext';
import type { ProjectData } from '../ai/contextBuilder';
import { resolveSourceFileTargets, truncateSourceFiles } from '../ai/sourceContext';
import { analyzeHealth } from '../health/HealthAnalyzer';
import type { HealthAnalysis } from '../health/types';
import { logger } from '../utils/logger';
import { createConfiguredAiProvider } from './aiProviderFactory';
import { resolveWorkspacePath, splitNodeId } from './workspacePath';

/** A navigation request made (via a VS Code command) before the webview
 * has an initial project tree to resolve it against — queued and flushed
 * once scanAndSendProjectTree completes. See flushPendingCommand. */
type PendingCommand =
  | { kind: 'focus'; uri: vscode.Uri }
  | { kind: 'neighborhood'; uri: vscode.Uri; direction: 'incoming' | 'outgoing' };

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
  private static _currentPanel: GraphViewPanel | undefined;

  /** The currently-open panel, if any — read-only from the outside.
   * extension.ts's "current file" commands use this (after calling
   * createOrShow, which owns creation/reveal) to reach the instance
   * methods that do the actual navigation. */
  public static get currentPanel(): GraphViewPanel | undefined {
    return GraphViewPanel._currentPanel;
  }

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

  /** Created lazily on the first architecture-analysis request, same
   * pattern as incrementalAnalyzer above. `lastArchitectureAnalyses` is
   * the served/cached result — kept warm by processChangeBatch once it
   * exists, so switching back to the Architecture panel never re-triggers
   * analysis (task section 19's "avoid recomputing on every render",
   * applied at the host level where the actual work happens). */
  private architectureAnalyzer: ArchitectureAnalyzer | undefined;
  private lastArchitectureAnalyses: ArchitectureAnalysis[] | undefined;

  /** Created lazily on the first health/insights request (Part 10) —
   * unlike architecture analysis, analyzeHealth is a pure synchronous
   * function with no I/O, so there's no separate analyzer instance, just
   * this cache doubling as the "has it been requested" flag. */
  private lastHealthAnalyses: HealthAnalysis[] | undefined;

  /** Created lazily on the first Ask Merk question (Part 9), same pattern
   * as the other analyzers above — this instance is what carries this
   * session's conversation history (task section 20). */
  private aiAssistant: AiAssistant | undefined;
  /** The in-flight Ask Merk request's cancellation handle, if any — set
   * just before calling AiAssistant.ask() and cleared once it settles;
   * webview:cancelAiRequest aborts it (task section 19). */
  private aiRequestController: AbortController | undefined;

  /** Set when a command (e.g. "Focus Current File") fires before the
   * initial scan has produced a tree to resolve the target file against —
   * a fresh panel's webview needs time to boot before it can act on
   * anything. Flushed once scanAndSendProjectTree completes. */
  private pendingCommand: PendingCommand | undefined;

  public static createOrShow(context: vscode.ExtensionContext): void {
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
        localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'dist', 'webview')],
        // Large graphs are expensive to re-render; keeping the webview alive
        // in the background avoids rebuilding state every time the panel
        // loses focus. Revisit if memory becomes a concern for huge repos.
        retainContextWhenHidden: true,
      },
    );

    GraphViewPanel._currentPanel = new GraphViewPanel(panel, context);
  }

  private constructor(
    panel: vscode.WebviewPanel,
    private readonly context: vscode.ExtensionContext,
  ) {
    this.panel = panel;
    this.extensionUri = context.extensionUri;
    // `logger` already matches the scanner's minimal ScannerLogger shape
    // (info/warn/error), so it's passed straight through with no adapter.
    this.scanner = new WorkspaceScanner(createVscodeScannerFileSystem(), { logger });

    this.panel.webview.html = this.getHtmlForWebview(this.panel.webview);

    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);

    this.disposables.push(
      vscode.workspace.onDidChangeWorkspaceFolders(() => {
        this.resetWorkspaceState();
        void this.scanAndSendProjectTree();
      }),
    );

    this.panel.webview.onDidReceiveMessage(
      (message: WebviewToHostMessage) => this.handleMessage(message),
      null,
      this.disposables,
    );

    // Current File Highlighting (Part 7): resolved against the
    // already-scanned tree (findNode — no filesystem access), so this
    // costs nothing beyond a small tree walk per editor switch.
    this.disposables.push(
      vscode.window.onDidChangeActiveTextEditor((editor) => this.notifyActiveFileChanged(editor)),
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
      case 'webview:requestArchitectureAnalysis':
        void this.provideArchitectureAnalysis();
        return;
      case 'webview:requestHealthAnalysis':
        this.provideHealthAnalysis();
        return;
      case 'webview:openFile':
        void this.handleOpenFile(message.nodeId);
        return;
      case 'webview:revealInExplorer':
        void this.handleRevealInExplorer(message.nodeId);
        return;
      case 'webview:askMerk':
        void this.handleAskMerk(
          message.question,
          message.selectedNodeId,
          message.includeSourceContext,
        );
        return;
      case 'webview:cancelAiRequest':
        this.aiRequestController?.abort();
        return;
      case 'webview:newAiConversation':
        this.aiAssistant?.newConversation();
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
      this.notifyActiveFileChanged(vscode.window.activeTextEditor);
      this.flushPendingCommand();
    } catch (error) {
      logger.error('Workspace scan failed unexpectedly.', error);
    }
  }

  private resetWorkspaceState(): void {
    this.watcher?.dispose();
    this.watcher = undefined;
    this.incrementalAnalyzer = undefined;
    this.architectureAnalyzer = undefined;
    this.lastArchitectureAnalyses = undefined;
    this.lastHealthAnalyses = undefined;
    this.lastScanResult = undefined;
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
      // Health analysis may already be active (requested before the
      // dependency graph existed) and would otherwise stay structure-only
      // until the next incremental file change — refresh it now that
      // dependency data actually exists to analyze.
      if (this.lastHealthAnalyses) {
        this.recomputeHealth(this.lastScanResult.roots);
      }
    } catch (error) {
      logger.error('Dependency analysis failed unexpectedly.', error);
      this.postMessage({
        type: 'host:dependencyGraphError',
        message: 'Unable to analyze dependencies.',
      });
    }
  }

  /**
   * Provides architecture analysis — analyzing fully only the first time
   * it's requested, same lazy-then-kept-warm pattern as
   * provideDependencyGraph. Reuses whatever dependency graph already
   * exists (undefined if the user has never opened Dependency mode) —
   * never triggers dependency analysis itself (task section 14/19):
   * architecture analysis works from folder structure alone when no
   * dependency graph is available yet, just with less evidence.
   */
  private async provideArchitectureAnalysis(): Promise<void> {
    if (!this.lastScanResult) {
      logger.warn('Architecture analysis requested before a workspace scan completed; ignoring.');
      return;
    }

    if (this.architectureAnalyzer && this.lastArchitectureAnalyses) {
      this.postMessage({
        type: 'host:architectureAnalysis',
        analyses: this.lastArchitectureAnalyses,
      });
      return;
    }

    if (!this.architectureAnalyzer) {
      const rootUrisById = new Map(getWorkspaceScanRoots().map((root) => [root.id, root.path]));
      this.architectureAnalyzer = new ArchitectureAnalyzer(
        createVscodeFileContentReader(rootUrisById),
        {
          logger,
        },
      );
    }
    await this.recomputeArchitecture(this.lastScanResult.roots);
    // Same reasoning as provideDependencyGraph's follow-up refresh: health
    // analysis may already be active and would otherwise miss
    // architecture-derived data (boundary violations, direction score)
    // until the next incremental update. Only reached from this
    // first-request branch, never from processChangeBatch's own
    // recomputeArchitecture call, so this can't double-recompute health
    // during an incremental update (that path already recomputes health
    // itself, once, right after this method returns).
    if (this.lastHealthAnalyses) {
      this.recomputeHealth(this.lastScanResult.roots);
    }
  }

  /**
   * Re-runs architecture analysis and pushes the fresh result, reusing
   * whatever dependency-graph snapshot currently exists. Called both from
   * the initial request above and from processChangeBatch below, whenever
   * a relevant incremental update makes the cached analysis stale — gated
   * on `this.architectureAnalyzer` already existing, so a file change
   * never triggers architecture analysis the user hasn't asked for yet.
   */
  private async recomputeArchitecture(roots: readonly ProjectRoot[]): Promise<void> {
    if (!this.architectureAnalyzer) {
      return;
    }
    try {
      const analyses = await this.architectureAnalyzer.analyze(
        roots,
        this.incrementalAnalyzer?.snapshot(),
      );
      this.lastArchitectureAnalyses = analyses;
      this.postMessage({ type: 'host:architectureAnalysis', analyses });
    } catch (error) {
      logger.error('Architecture analysis failed unexpectedly.', error);
      this.postMessage({
        type: 'host:architectureAnalysisError',
        message: 'Unable to analyze architecture.',
      });
    }
  }

  // ----------------------------------------------------------------------
  // Insights / codebase health (Part 10)
  // ----------------------------------------------------------------------

  /**
   * Provides health/insights analysis — lazily, same pattern as
   * architecture analysis. Unlike architecture analysis, `analyzeHealth`
   * is a plain pure function (no I/O, no manifest files to read), so
   * there's no separate "analyzer" instance to construct — just
   * `this.lastHealthAnalyses` marking whether it's been requested once.
   * Never rescans the filesystem or reparses dependencies (task section
   * 1) — every input is already-cached data this panel already holds.
   */
  private provideHealthAnalysis(): void {
    if (!this.lastScanResult) {
      logger.warn('Health analysis requested before a workspace scan completed; ignoring.');
      return;
    }
    if (this.lastHealthAnalyses) {
      this.postMessage({ type: 'host:healthAnalysis', analyses: this.lastHealthAnalyses });
      return;
    }
    this.recomputeHealth(this.lastScanResult.roots);
  }

  /**
   * Re-runs health analysis for every root and pushes the fresh result —
   * called both from the initial request above and from processChangeBatch
   * below, gated on `this.lastHealthAnalyses` already existing so a file
   * change never triggers health analysis the user hasn't asked for yet.
   * Synchronous (analyzeHealth does no I/O), unlike its architecture/
   * dependency counterparts.
   */
  private recomputeHealth(roots: readonly ProjectRoot[]): void {
    try {
      const dependencyGraph = this.incrementalAnalyzer?.snapshot();
      const analyses = roots.map((root) =>
        analyzeHealth(
          root,
          dependencyGraph,
          this.lastArchitectureAnalyses?.find((a) => a.rootId === root.id),
        ),
      );
      this.lastHealthAnalyses = analyses;
      this.postMessage({ type: 'host:healthAnalysis', analyses });
    } catch (error) {
      logger.error('Health analysis failed unexpectedly.', error);
      this.postMessage({
        type: 'host:healthAnalysisError',
        message: 'Unable to analyze codebase health.',
      });
    }
  }

  // ----------------------------------------------------------------------
  // Ask Merk (Part 9)
  // ----------------------------------------------------------------------

  /**
   * Handles one Ask Merk question: gathers already-computed project data
   * (never triggers a scan, dependency analysis, or architecture analysis
   * of its own — task section 19), optionally reads a bounded, filtered
   * set of source files when the user explicitly opted in, builds/reuses
   * this panel's single AiAssistant, and posts back either
   * host:aiResponse or host:aiError. Never throws to its caller — every
   * failure path (including an unexpected exception) ends in a
   * host:aiError message instead.
   */
  private async handleAskMerk(
    question: string,
    selectedNodeId: string | undefined,
    includeSourceContext: boolean | undefined,
  ): Promise<void> {
    if (!this.lastScanResult) {
      this.postMessage({
        type: 'host:aiError',
        question,
        reason: 'unknown',
        message: 'Merk has not finished scanning the workspace yet.',
      });
      return;
    }

    const dependencyGraph = this.incrementalAnalyzer?.snapshot();
    // Computed fresh rather than read from `this.lastHealthAnalyses`:
    // analyzeHealth is a pure, synchronous, no-I/O function (task section
    // 16), so recomputing it here costs nothing and guarantees Ask Merk
    // always has current health data even if the user never opened the
    // Insights tab (which is what actually populates the cache) — no
    // dependency on tab-visit ordering for a correct answer.
    const healthAnalyses = this.lastScanResult.roots.map((root) =>
      analyzeHealth(
        root,
        dependencyGraph,
        this.lastArchitectureAnalyses?.find((a) => a.rootId === root.id),
      ),
    );

    const projectData: ProjectData = {
      scanResult: this.lastScanResult,
      dependencyGraph,
      architectureAnalyses: this.lastArchitectureAnalyses ?? [],
      healthAnalyses,
    };

    const controller = new AbortController();
    this.aiRequestController = controller;

    try {
      const sourceFiles =
        includeSourceContext && selectedNodeId && dependencyGraph
          ? await this.readSourceContextFor(selectedNodeId, dependencyGraph)
          : [];

      this.aiAssistant ??= new AiAssistant();
      const provider = await createConfiguredAiProvider(this.context.secrets);

      const result = await this.aiAssistant.ask(question, provider, projectData, {
        selectedNodeId,
        sourceFiles,
        signal: controller.signal,
      });

      if (result.outcome.ok) {
        this.postMessage({
          type: 'host:aiResponse',
          question,
          text: result.outcome.text,
          references: result.references,
          sourceFilesSent: sourceFiles.map((f) => f.path),
        });
      } else {
        this.postMessage({
          type: 'host:aiError',
          question,
          reason: result.outcome.reason,
          message: result.outcome.message,
        });
      }
    } catch (error) {
      logger.error('Ask Merk request failed unexpectedly.', error);
      this.postMessage({
        type: 'host:aiError',
        question,
        reason: 'unknown',
        message: 'Something went wrong answering that question.',
      });
    } finally {
      if (this.aiRequestController === controller) {
        this.aiRequestController = undefined;
      }
    }
  }

  /**
   * Reads the selected file's own content plus its immediate dependency
   * neighbors (already secret-filtered and size-capped by
   * resolveSourceFileTargets/truncateSourceFiles — see sourceContext.ts)
   * — the only file-content reading Ask Merk ever does, and only when the
   * user explicitly turned source-code context on for this question
   * (task sections 3/13/14). Reuses the same FileContentReader used for
   * dependency analysis; every target's (rootId, relativePath) is
   * recovered via splitNodeId against the *current* workspace roots, the
   * same validated path this file already uses for Open File/Reveal in
   * Explorer.
   */
  private async readSourceContextFor(
    selectedNodeId: string,
    dependencyGraph: NonNullable<ReturnType<IncrementalAnalyzer['snapshot']>>,
  ) {
    const neighborhood = buildNodeNeighborhood(
      selectedNodeId,
      dependencyGraph,
      this.lastArchitectureAnalyses ?? [],
    );
    const targets = resolveSourceFileTargets(neighborhood);
    if (targets.length === 0) {
      return [];
    }

    const knownRoots = getWorkspaceScanRoots().map((root) => ({ id: root.id, uri: root.path }));
    const rootUrisById = new Map(getWorkspaceScanRoots().map((root) => [root.id, root.path]));
    const reader = createVscodeFileContentReader(rootUrisById);

    const readFiles: { path: string; content: string }[] = [];
    for (const target of targets) {
      const split = splitNodeId(target.nodeId, knownRoots);
      if (!split) {
        continue;
      }
      try {
        const content = await reader.readText(split.rootId, split.relativePath);
        readFiles.push({ path: target.path, content });
      } catch (error) {
        logger.warn(
          `Ask Merk: could not read "${target.path}" for source context: ${String(error)}`,
        );
      }
    }
    return truncateSourceFiles(readFiles);
  }

  // ----------------------------------------------------------------------
  // VS Code integration: Open File, Reveal in Explorer, commands, and
  // Current File Highlighting (Part 7).
  // ----------------------------------------------------------------------

  /**
   * Opens a file the webview asked for by node id — never trusted
   * directly. The id is first split back into (rootId, relativePath)
   * against the *current* workspace roots (splitNodeId), then
   * re-validated with resolveWorkspacePath, which rejects anything that
   * would resolve outside the named root, before any real URI is ever
   * constructed — see workspacePath.ts for the actual security boundary.
   */
  private async handleOpenFile(nodeId: string): Promise<void> {
    const uri = this.resolveValidatedUri(nodeId);
    if (!uri) {
      return;
    }
    try {
      const document = await vscode.workspace.openTextDocument(uri);
      await vscode.window.showTextDocument(document, { preview: false });
    } catch (error) {
      logger.error(`Failed to open file for node "${nodeId}".`, error);
    }
  }

  private async handleRevealInExplorer(nodeId: string): Promise<void> {
    const uri = this.resolveValidatedUri(nodeId);
    if (!uri) {
      return;
    }
    await vscode.commands.executeCommand('revealInExplorer', uri);
  }

  private resolveValidatedUri(nodeId: string): vscode.Uri | undefined {
    const knownRoots = getWorkspaceScanRoots().map((root) => ({ id: root.id, uri: root.path }));
    const split = splitNodeId(nodeId, knownRoots);
    if (!split) {
      logger.warn(`Rejected a request for unknown node id "${nodeId}".`);
      return undefined;
    }
    const resolution = resolveWorkspacePath(split.rootId, split.relativePath, knownRoots);
    if (!resolution.ok) {
      logger.warn(`Rejected a request to open/reveal node "${nodeId}" (${resolution.reason}).`);
      return undefined;
    }
    return vscode.Uri.parse(resolution.uri);
  }

  /** Resolves a real filesystem URI to the scanner-stable node id for it,
   * using only the already-scanned tree (findNode) — never a filesystem
   * scan. Returns null when the file isn't part of any currently-known
   * workspace root (outside the workspace, or a non-file editor). */
  private resolveNodeIdForUri(uri: vscode.Uri): string | null {
    if (!this.lastScanResult) {
      return null;
    }
    const folder = vscode.workspace.getWorkspaceFolder(uri);
    if (!folder) {
      return null;
    }
    const relativePath = vscode.workspace.asRelativePath(uri, false);
    const node = findNode(this.lastScanResult.roots, folder.uri.toString(), relativePath);
    return node ? node.id : null;
  }

  private notifyActiveFileChanged(editor: vscode.TextEditor | undefined): void {
    if (!this.lastScanResult) {
      return; // nothing to resolve against yet — the initial scan flushes this once it lands
    }
    const nodeId = editor ? this.resolveNodeIdForUri(editor.document.uri) : null;
    this.postMessage({ type: 'host:activeFileChanged', nodeId });
  }

  /** "Merk: Focus Current File" — called from extension.ts's command
   * handler with the editor URI captured *before* Merk's panel steals
   * editor focus. Queues itself if the panel was just created and has no
   * tree yet. */
  public focusFileByUri(uri: vscode.Uri): void {
    if (!this.lastScanResult) {
      this.pendingCommand = { kind: 'focus', uri };
      return;
    }
    const nodeId = this.resolveNodeIdForUri(uri);
    if (!nodeId) {
      void vscode.window.showInformationMessage(
        'Merk: this file is not part of the current workspace.',
      );
      return;
    }
    this.postMessage({ type: 'host:focusNode', nodeId });
  }

  /** "Merk: Show Dependencies/Dependents of Current File". Only resolves
   * the file against the tree — switching to Dependency mode and (if
   * needed) requesting analysis is the webview's job once it receives
   * host:showDependencyNeighborhood, same as any other mode switch. */
  public showDependencyNeighborhoodByUri(
    uri: vscode.Uri,
    direction: 'incoming' | 'outgoing',
  ): void {
    if (!this.lastScanResult) {
      this.pendingCommand = { kind: 'neighborhood', uri, direction };
      return;
    }
    const nodeId = this.resolveNodeIdForUri(uri);
    if (!nodeId) {
      void vscode.window.showInformationMessage(
        'Merk: this file is not part of the current workspace.',
      );
      return;
    }
    this.postMessage({ type: 'host:showDependencyNeighborhood', nodeId, direction });
  }

  /** "Merk: Reset Graph Filters". */
  public resetFilters(): void {
    this.postMessage({ type: 'host:resetFilters' });
  }

  /** "Merk: Ask Merk" (task section 8). */
  public openAskMerk(): void {
    this.postMessage({ type: 'host:openAskMerk' });
  }

  private flushPendingCommand(): void {
    const pending = this.pendingCommand;
    if (!pending) {
      return;
    }
    this.pendingCommand = undefined;
    if (pending.kind === 'focus') {
      this.focusFileByUri(pending.uri);
    } else {
      this.showDependencyNeighborhoodByUri(pending.uri, pending.direction);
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

  private batchQueue: Promise<void> = Promise.resolve();

  private handleChangeBatch(events: readonly FileChangeEvent[]): void {
    this.batchQueue = this.batchQueue
      .then(() => this.processChangeBatch(events))
      .catch((error: unknown) => {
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

    let dependencyGraphChanged = false;
    if (this.incrementalAnalyzer) {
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
            this.incrementalAnalyzer.renamePath(
              change.rootId,
              change.fromPath,
              change.toPath,
              roots,
            );
            break;
        }
      }
      for (const freshRoot of rescannedRoots.values()) {
        await this.incrementalAnalyzer.analyzeRoot(freshRoot);
      }

      if (changes.length > 0 || rescannedRoots.size > 0) {
        dependencyGraphChanged = true;
        this.postMessage({
          type: 'host:dependencyGraphUpdated',
          graph: this.incrementalAnalyzer.snapshot(),
        });
      }
    }

    // Architecture analysis (Part 8) reacts to the same two signals that
    // already drove the messages above — a structural tree change (new/
    // removed/renamed file or directory, which can add, remove, or move a
    // layer directory) or a dependency-graph update (which can change
    // direction/violation/cycle evidence) — rather than any new gating
    // logic of its own. A batch that touched neither (e.g. this panel has
    // no dependency analysis active and nothing in the tree moved) skips
    // architecture recomputation entirely, and it never runs at all until
    // the user has requested it once (`this.architectureAnalyzer` set).
    if (this.architectureAnalyzer && (treeChanged || dependencyGraphChanged)) {
      await this.recomputeArchitecture(roots as ProjectRoot[]);
    }

    // Health analysis (Part 10) reacts to the same signals as architecture
    // analysis above, and is recomputed *after* it so a fresh health
    // analysis always reflects this batch's up-to-date architecture
    // analysis rather than the stale pre-batch one (recomputeHealth reads
    // `this.lastArchitectureAnalyses` directly). Only runs once the user
    // has requested health analysis at least once.
    if (this.lastHealthAnalyses && (treeChanged || dependencyGraphChanged)) {
      this.recomputeHealth(roots as ProjectRoot[]);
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
    GraphViewPanel._currentPanel = undefined;

    this.aiRequestController?.abort();
    this.panel.dispose();

    while (this.disposables.length) {
      const disposable = this.disposables.pop();
      disposable?.dispose();
    }
  }
}

import * as crypto from 'crypto';

function getNonce(): string {
  return crypto.randomBytes(16).toString('hex');
}
