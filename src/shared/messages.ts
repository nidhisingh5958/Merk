/**
 * Message contracts shared between the extension host (src/panels) and the
 * webview UI (src/webview). Defining these once and importing them on both
 * sides keeps the `postMessage` boundary type-safe in both directions instead
 * of each side guessing at the other's payload shape.
 *
 * Keep this file free of `vscode` or DOM imports — it is included in both the
 * Node build and the browser build (see tsconfig.json / tsconfig.webview.json),
 * so it must be valid in either environment. `ScanResult`/`DependencyGraph`
 * are safe to import here because scanner/types.ts and dependencies/types.ts
 * have the same constraint (see their file headers) and these are
 * type-only imports, erased before either bundle exists.
 */
import type { ScanResult } from '../scanner/types';
import type { DependencyGraph } from '../dependencies/types';
import type { ArchitectureAnalysis } from '../architecture/types';
import type { AiErrorReason } from '../ai/AiProvider';
import type { GraphReference } from '../ai/types';
import type { HealthAnalysis } from '../health/types';

/**
 * webview:openFile / webview:revealInExplorer (Part 7) carry just the
 * node's existing stable id (`${rootId}:${relativePath}`) — the same id
 * every graph node already has, so no webview-side data model needs a new
 * field for this. The host never trusts it directly: it recovers
 * (rootId, relativePath) by matching the id's prefix against the
 * *current* workspace roots (safe — see GraphViewPanel's splitNodeId,
 * which is not the same thing as blindly splitting on the first ':',
 * since a root id is itself a URI that can contain colons), then
 * re-validates the path with resolveWorkspacePath before doing anything
 * with it — see panels/workspacePath.ts, the actual security boundary.
 * An id that doesn't match any current root (stale, forged, or the
 * workspace changed) is simply rejected, never guessed at.
 */
export type WebviewToHostMessage =
  | { type: 'webview:ready' }
  | { type: 'webview:ping' }
  | { type: 'webview:requestDependencyGraph' }
  | { type: 'webview:openFile'; nodeId: string }
  | { type: 'webview:revealInExplorer'; nodeId: string }
  /** Part 8: analyzed lazily, same pattern as requestDependencyGraph —
   * only triggered once the user actually opens the Architecture panel,
   * never on every root scan (task section 19). */
  | { type: 'webview:requestArchitectureAnalysis' }
  /**
   * Part 9 — "Ask Merk". `selectedNodeId` is the node currently selected
   * in whichever graph mode the question was asked from (undefined for a
   * general question with nothing selected) — the host builds context
   * around it, never the webview (see AiAssistant/contextBuilder, which
   * are pure and vscode-free). `includeSourceContext` is the explicit,
   * per-question opt-in (task sections 3/13): when true, the host reads
   * and attaches the selected file's own content plus its immediate
   * dependency neighbors (after the secret-file filter), never the whole
   * repository, and never anything at all when this is false/omitted —
   * the default.
   */
  | {
      type: 'webview:askMerk';
      question: string;
      selectedNodeId?: string;
      includeSourceContext?: boolean;
    }
  /** Cancels whichever Ask Merk request is currently in flight for this
   * panel (task section 19's "allow the user to cancel"). A no-op if
   * nothing is in flight. */
  | { type: 'webview:cancelAiRequest' }
  /** "New conversation" (task section 20) — drops this session's AI
   * conversation history only; touches nothing else. */
  | { type: 'webview:newAiConversation' }
  /** Part 10: analyzed lazily, same pattern as
   * requestArchitectureAnalysis — only triggered once the user opens the
   * Insights tab (task section 19), never on every scan. */
  | { type: 'webview:requestHealthAnalysis' };

/**
 * host:projectTreeUpdated / host:dependencyGraphUpdated (Part 6, file
 * watching) carry the *same full payload shape* as the initial
 * host:projectTree / host:dependencyGraph rather than an incremental diff.
 * That's a deliberate tradeoff, not a missed optimization: the expensive
 * part of an update — rescanning the filesystem, re-reading and
 * re-parsing files — already doesn't happen on every change (see
 * WorkspaceWatcher, treeUpdater, and IncrementalAnalyzer, which do exactly
 * targeted, minimal work on the host side). What's left is re-serializing
 * an already-computed, metadata-only object (no file contents) over
 * `postMessage` — cheap regardless of whether it's a full tree or a diff.
 * A real diff protocol would also require the webview to maintain its own
 * patchable copy of the tree/graph and correctly apply arbitrary add/
 * remove/rename patches, which is meaningfully more protocol surface and
 * failure modes for a cost this small. The webview already treats
 * "receive a tree/graph" as the atomic unit of truth (see
 * useProjectGraph/useDependencyGraphFlow's memoization) — reusing that
 * exact shape means zero new webview-side parsing logic, only new
 * *reducer* logic for what happens on receipt (see useProjectScan /
 * useDependencyGraph for the loading/empty/ready/updated states).
 */
export type HostToWebviewMessage =
  | { type: 'host:pong' }
  | { type: 'host:projectTree'; tree: ScanResult }
  | { type: 'host:projectTreeUpdated'; tree: ScanResult }
  | { type: 'host:dependencyGraph'; graph: DependencyGraph }
  | { type: 'host:dependencyGraphUpdated'; graph: DependencyGraph }
  | { type: 'host:dependencyGraphError'; message: string }
  /**
   * The active VS Code editor changed. `nodeId` reuses the scanner's
   * stable ProjectNode/DependencyNode id (they're the same id scheme) —
   * null when the active file isn't part of the currently-known workspace
   * tree (an output panel, a file outside every root, nothing open). The
   * host resolves this via an in-memory lookup against the already-scanned
   * tree (findNode), never a filesystem scan — see GraphViewPanel.
   */
  | { type: 'host:activeFileChanged'; nodeId: string | null }
  /** "Merk: Focus Current File" — select and frame `nodeId` in Structure mode. */
  | { type: 'host:focusNode'; nodeId: string }
  /** "Merk: Show Dependencies/Dependents of Current File" — switch to
   * Dependency mode (requesting analysis first if it hasn't run yet) and
   * focus `nodeId`'s neighborhood in `direction`. */
  | { type: 'host:showDependencyNeighborhood'; nodeId: string; direction: 'incoming' | 'outgoing' }
  /** "Merk: Reset Graph Filters". */
  | { type: 'host:resetFilters' }
  /** Part 8: one ArchitectureAnalysis per workspace root (task section
   * 15 — never combined). Sent in response to
   * webview:requestArchitectureAnalysis, and again whenever a relevant
   * incremental update (a tree change, or a dependency-graph update while
   * architecture analysis is active) makes it stale — the exact same
   * gating GraphViewPanel already uses for host:dependencyGraphUpdated,
   * reused rather than invented anew (see GraphViewPanel.processChangeBatch). */
  | { type: 'host:architectureAnalysis'; analyses: ArchitectureAnalysis[] }
  | { type: 'host:architectureAnalysisError'; message: string }
  /**
   * Part 9 — the answer to a webview:askMerk request. `question` is
   * echoed back so the UI can pair this response with the right entry in
   * its transcript even if the user changed the input box in the
   * meantime. `references` are already-resolved real graph node ids —
   * see graphReferences.ts's reliability boundary, never ids the model
   * invented. `sourceFilesSent` lists exactly which file paths were
   * included as source-code context for *this* answer (empty when
   * includeSourceContext was false) — the UI's "clear indication that
   * source code is being sent" (task section 3) reads directly off this,
   * not off client-side guesswork about what the host might have sent.
   */
  | {
      type: 'host:aiResponse';
      question: string;
      text: string;
      references: GraphReference[];
      sourceFilesSent: string[];
    }
  | { type: 'host:aiError'; question: string; reason: AiErrorReason; message: string }
  /** "Merk: Ask Merk" command (task section 8) — opens/focuses the Ask
   * Merk panel. Carries no question; the user types one in the webview. */
  | { type: 'host:openAskMerk' }
  /** Part 10: one HealthAnalysis per workspace root (never combined,
   * same reasoning as host:architectureAnalysis). Sent in response to
   * webview:requestHealthAnalysis, and again whenever a relevant
   * incremental update makes it stale — the same tree-changed/dependency-
   * graph-changed gating already used for architecture (see
   * GraphViewPanel.processChangeBatch). */
  | { type: 'host:healthAnalysis'; analyses: HealthAnalysis[] }
  | { type: 'host:healthAnalysisError'; message: string };
