import { useEffect, useRef, useState } from 'react';
import type { DependencyGraph } from '../../dependencies/types';
import { onHostMessage, postMessageToHost } from '../vscodeApi';

export type DependencyGraphState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; graph: DependencyGraph };

/**
 * Requests dependency analysis and tracks the result. Unlike the
 * project-tree scan, analysis runs on demand rather than automatically on
 * `webview:ready` — the host should only pay for it once the user actually
 * switches to Dependency mode, since it's the more expensive of the two
 * and many sessions may never need it.
 *
 * MerkWorkspace.tsx only mounts DependencyGraphView (and therefore this
 * hook) the *first* time the user switches to Dependency mode, and keeps
 * it mounted (hidden via CSS) afterward rather than unmounting on every
 * switch back to Structure — so this hook's own effect only ever runs
 * once per session. The `hasRequested` ref is a second, cheap guard
 * against firing the request twice regardless (e.g. under React
 * StrictMode's intentional double-invoke of effects in development).
 *
 * host:dependencyGraphUpdated (Part 6) is handled the same way as the
 * initial host:dependencyGraph — replace `graph` with the new one — no
 * re-request needed, since the host pushes updates unprompted once
 * analysis has been requested at least once (see GraphViewPanel).
 */
export function useDependencyGraph(ready = true): DependencyGraphState {
  const [state, setState] = useState<DependencyGraphState>({ status: 'loading' });
  const hasRequested = useRef(false);

  useEffect(() => {
    const unsubscribe = onHostMessage((message) => {
      if (
        message.type === 'host:dependencyGraph' ||
        message.type === 'host:dependencyGraphUpdated'
      ) {
        setState({ status: 'ready', graph: message.graph });
      } else if (message.type === 'host:dependencyGraphError') {
        setState({ status: 'error', message: message.message });
      }
    });

    if (ready && !hasRequested.current) {
      hasRequested.current = true;
      postMessageToHost({ type: 'webview:requestDependencyGraph' });
    }

    return unsubscribe;
  }, [ready]);

  return state;
}
