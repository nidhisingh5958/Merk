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

/** Messages sent from the extension host to the webview. */
export type HostToWebviewMessage =
  | { type: 'host:pong' }
  | { type: 'host:projectTree'; tree: ScanResult }
  | { type: 'host:dependencyGraph'; graph: DependencyGraph }
  | { type: 'host:dependencyGraphError'; message: string };
