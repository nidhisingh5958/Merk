import { useEffect, useState } from 'react';
import type { ScanResult } from '../../scanner/types';
import { onHostMessage, postMessageToHost } from '../vscodeApi';

/**
 * Tracks the host's workspace scan over the message channel established in
 * App.tsx. This intentionally only distinguishes "no workspace open" from
 * "got a tree" — WorkspaceScanner itself never throws (per-entry failures
 * land in ScanResult.errors, not as a fatal condition), so there's no
 * scan-level error state to represent here. A separate, later failure mode
 * — the graph transform itself throwing on a malformed tree — is handled
 * where it happens, in useProjectGraph.
 */
export type ProjectScanState =
  { status: 'loading' } | { status: 'empty' } | { status: 'ready'; tree: ScanResult };

export function useProjectScan(): ProjectScanState {
  const [state, setState] = useState<ProjectScanState>({ status: 'loading' });

  useEffect(() => {
    const unsubscribe = onHostMessage((message) => {
      if (message.type !== 'host:projectTree') {
        return;
      }
      const { tree } = message;
      setState(tree.roots.length === 0 ? { status: 'empty' } : { status: 'ready', tree });
    });

    postMessageToHost({ type: 'webview:ready' });

    return unsubscribe;
  }, []);

  return state;
}
