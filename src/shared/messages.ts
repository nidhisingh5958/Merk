/**
 * Message contracts shared between the extension host (src/panels) and the
 * webview UI (src/webview). Defining these once and importing them on both
 * sides keeps the `postMessage` boundary type-safe in both directions instead
 * of each side guessing at the other's payload shape.
 *
 * Keep this file free of `vscode` or DOM imports — it is included in both the
 * Node build and the browser build (see tsconfig.json / tsconfig.webview.json),
 * so it must be valid in either environment. `ScanResult` is safe to import
 * here because src/scanner/types.ts has the same constraint (see its file
 * header) and this is a type-only import, erased before either bundle exists.
 */
import type { ScanResult } from '../scanner/types';

/** Messages sent from the webview to the extension host. */
export type WebviewToHostMessage = { type: 'webview:ready' } | { type: 'webview:ping' };

/** Messages sent from the extension host to the webview. */
export type HostToWebviewMessage =
  { type: 'host:pong' } | { type: 'host:projectTree'; tree: ScanResult };
