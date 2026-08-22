import type { HostToWebviewMessage, WebviewToHostMessage } from '../shared/messages';

/**
 * Typed wrapper around the `acquireVsCodeApi()` global that VS Code injects
 * into every webview. It must be called exactly once per webview lifetime
 * (calling it twice throws), so we call it here at module load and export
 * the single instance rather than letting components call it directly.
 */
interface VsCodeApi {
  postMessage(message: WebviewToHostMessage): void;
  getState(): unknown;
  setState(state: unknown): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

const vscodeApi = acquireVsCodeApi();

export function postMessageToHost(message: WebviewToHostMessage): void {
  vscodeApi.postMessage(message);
}

export function onHostMessage(listener: (message: HostToWebviewMessage) => void): () => void {
  const handler = (event: MessageEvent<HostToWebviewMessage>): void => listener(event.data);
  window.addEventListener('message', handler);
  return () => window.removeEventListener('message', handler);
}
