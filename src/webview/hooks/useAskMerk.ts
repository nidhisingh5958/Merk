import { useCallback, useEffect, useRef, useState } from 'react';
import type { GraphReference } from '../../ai/types';
import { onHostMessage, postMessageToHost } from '../vscodeApi';

export type AskMerkTurnStatus = 'loading' | 'success' | 'error' | 'cancelled';

export interface AskMerkTurn {
  id: number;
  question: string;
  status: AskMerkTurnStatus;
  text?: string;
  references?: GraphReference[];
  sourceFilesSent?: string[];
  errorMessage?: string;
}

/**
 * Owns one Ask Merk conversation's client-side state (task section 20 —
 * in-memory for this session only, never persisted) and the request/
 * cancel/new-conversation round-trip with the host. Only one question can
 * be in flight at a time (the UI disables the Ask button while loading —
 * see AskMerkPanel.tsx), so matching a host:aiResponse/host:aiError back
 * to "the" in-flight turn just means finding whichever turn currently has
 * status 'loading', rather than needing a request-id in the protocol.
 */
export function useAskMerk(): {
  turns: AskMerkTurn[];
  isLoading: boolean;
  ask: (question: string, selectedNodeId?: string, includeSourceContext?: boolean) => void;
  cancel: () => void;
  newConversation: () => void;
} {
  const [turns, setTurns] = useState<AskMerkTurn[]>([]);
  const nextId = useRef(0);

  useEffect(() => {
    return onHostMessage((message) => {
      if (message.type === 'host:aiResponse') {
        setTurns((previous) =>
          previous.map((turn) =>
            turn.status === 'loading'
              ? {
                  ...turn,
                  status: 'success',
                  text: message.text,
                  references: message.references,
                  sourceFilesSent: message.sourceFilesSent,
                }
              : turn,
          ),
        );
      } else if (message.type === 'host:aiError') {
        setTurns((previous) =>
          previous.map((turn) =>
            turn.status === 'loading'
              ? { ...turn, status: 'error', errorMessage: message.message }
              : turn,
          ),
        );
      }
    });
  }, []);

  const ask = useCallback(
    (question: string, selectedNodeId?: string, includeSourceContext?: boolean) => {
      const id = nextId.current++;
      setTurns((previous) => [...previous, { id, question, status: 'loading' }]);
      postMessageToHost({
        type: 'webview:askMerk',
        question,
        selectedNodeId,
        includeSourceContext,
      });
    },
    [],
  );

  const cancel = useCallback(() => {
    postMessageToHost({ type: 'webview:cancelAiRequest' });
    setTurns((previous) =>
      previous.map((turn) => (turn.status === 'loading' ? { ...turn, status: 'cancelled' } : turn)),
    );
  }, []);

  const newConversation = useCallback(() => {
    postMessageToHost({ type: 'webview:newAiConversation' });
    setTurns([]);
  }, []);

  const isLoading = turns.some((t) => t.status === 'loading');

  return { turns, isLoading, ask, cancel, newConversation };
}
