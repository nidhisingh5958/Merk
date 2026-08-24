import { useEffect, useRef, useState } from 'react';
import type { ArchitectureAnalysis } from '../../architecture/types';
import { onHostMessage, postMessageToHost } from '../vscodeApi';

export type ArchitectureAnalysisState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; analyses: ArchitectureAnalysis[] };

/**
 * Requests architecture analysis and tracks the result — same on-demand,
 * request-once, keep-warm pattern as useDependencyGraph.ts (see its own
 * comment for the full rationale). host:architectureAnalysis (both the
 * initial response and every incremental re-analysis GraphViewPanel pushes
 * afterward) simply replaces `analyses` wholesale; no webview-side diffing.
 */
export function useArchitectureAnalysis(ready = true): ArchitectureAnalysisState {
  const [state, setState] = useState<ArchitectureAnalysisState>({ status: 'loading' });
  const hasRequested = useRef(false);

  useEffect(() => {
    const unsubscribe = onHostMessage((message) => {
      if (message.type === 'host:architectureAnalysis') {
        setState({ status: 'ready', analyses: message.analyses });
      } else if (message.type === 'host:architectureAnalysisError') {
        setState({ status: 'error', message: message.message });
      }
    });

    if (ready && !hasRequested.current) {
      hasRequested.current = true;
      postMessageToHost({ type: 'webview:requestArchitectureAnalysis' });
    }

    return unsubscribe;
  }, [ready]);

  return state;
}
