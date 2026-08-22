/**
 * Message contracts shared between the extension host (src/panels) and the
 * webview UI (src/webview). Defining these once and importing them on both
 * sides keeps the `postMessage` boundary type-safe in both directions instead
 * of each side guessing at the other's payload shape.
 *
 * Keep this file free of `vscode` or DOM imports — it is included in both the
 * Node build and the browser build (see tsconfig.json / tsconfig.webview.json),
 * so it must be valid in either environment.
 */

/** Messages sent from the webview to the extension host. */
export type WebviewToHostMessage = { type: 'webview:ready' } | { type: 'webview:ping' };

/** Messages sent from the extension host to the webview. */
export type HostToWebviewMessage = { type: 'host:pong' };
