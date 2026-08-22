import { useEffect, useState } from 'react';
import { onHostMessage, postMessageToHost } from './vscodeApi';

/**
 * Placeholder root component for the graph webview.
 *
 * This intentionally renders nothing graph-related yet — it exists to prove
 * the extension-host <-> webview pipeline (bundling, CSP, message passing)
 * works end to end before any graph-rendering code is built on top of it.
 */
export function App(): JSX.Element {
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const unsubscribe = onHostMessage((message) => {
      if (message.type === 'host:pong') {
        setConnected(true);
      }
    });

    postMessageToHost({ type: 'webview:ready' });
    postMessageToHost({ type: 'webview:ping' });

    return unsubscribe;
  }, []);

  return (
    <main className="app">
      <h1>Merk</h1>
      <p>Graph view foundation is ready.</p>
      <p className="status">
        Extension host connection: <strong>{connected ? 'connected' : 'connecting…'}</strong>
      </p>
    </main>
  );
}
