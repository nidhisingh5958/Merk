import { useEffect, useRef, useState } from 'react';
import type { HealthAnalysis } from '../../health/types';
import { onHostMessage, postMessageToHost } from '../vscodeApi';

export type HealthAnalysisState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; analyses: HealthAnalysis[] };

/**
 * Requests health/insights analysis and tracks the result — same request-
 * once, keep-warm pattern as useArchitectureAnalysis.ts, with one
 * deliberate difference: this hook is used from MerkWorkspace.tsx (rather
 * than owned by the Insights view alone), so health data is available for
 * NodeDetails' per-file hotspot/cycle/layer enhancement (task section 12)
 * in *every* mode, not just while the Insights tab is open.
 *
 * That's a considered relaxation of "analyze lazily," not an oversight:
 * unlike dependency/architecture analysis, analyzeHealth is a pure,
 * synchronous, no-I/O function over data Merk already has in memory (task
 * sections 1/18) — the cost this task actually warns against (filesystem
 * scans, reparsing, repeated expensive traversals) simply doesn't apply
 * here, so requesting it once up front and keeping it warm incrementally
 * (see GraphViewPanel) costs nothing extra while making cross-mode
 * NodeDetails info always available.
 */
export function useHealthAnalysis(): HealthAnalysisState {
  const [state, setState] = useState<HealthAnalysisState>({ status: 'loading' });
  const hasRequested = useRef(false);

  useEffect(() => {
    const unsubscribe = onHostMessage((message) => {
      if (message.type === 'host:healthAnalysis') {
        setState({ status: 'ready', analyses: message.analyses });
      } else if (message.type === 'host:healthAnalysisError') {
        setState({ status: 'error', message: message.message });
      }
    });

    if (!hasRequested.current) {
      hasRequested.current = true;
      postMessageToHost({ type: 'webview:requestHealthAnalysis' });
    }

    return unsubscribe;
  }, []);

  return state;
}
