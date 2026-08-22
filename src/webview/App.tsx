import { useEffect, useState } from 'react';
import type { ScanResult } from '../scanner/types';
import { onHostMessage, postMessageToHost } from './vscodeApi';

/**
 * Root component for the graph webview.
 *
 * The scanned project tree is rendered as raw formatted JSON for now — this
 * is deliberately not the graph UI. It exists to prove the scan pipeline
 * (host scans → typed message → webview receives) works end to end before
 * any graph-rendering code is built on top of it.
 */
export function App(): JSX.Element {
  const [connected, setConnected] = useState(false);
  const [tree, setTree] = useState<ScanResult | undefined>(undefined);

  useEffect(() => {
    const unsubscribe = onHostMessage((message) => {
      if (message.type === 'host:pong') {
        setConnected(true);
      } else if (message.type === 'host:projectTree') {
        setTree(message.tree);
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

      <section>
        <h2>Scanned project tree (temporary JSON view)</h2>
        {tree ? (
          <>
            <p className="status">
              {tree.stats.fileCount} files, {tree.stats.directoryCount} directories,{' '}
              {tree.stats.symlinkCount} symlinks, {tree.stats.errorCount} errors (
              {tree.stats.durationMs}ms)
            </p>
            <pre className="tree-json">{JSON.stringify(tree, null, 2)}</pre>
          </>
        ) : (
          <p className="status">Waiting for workspace scan…</p>
        )}
      </section>
    </main>
  );
}
