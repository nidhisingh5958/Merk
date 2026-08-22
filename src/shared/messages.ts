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

/** Messages sent from the webview to the extension host. */
export type WebviewToHostMessage =
  { type: 'webview:ready' } | { type: 'webview:ping' } | { type: 'webview:requestDependencyGraph' };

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
  | { type: 'host:dependencyGraphError'; message: string };
