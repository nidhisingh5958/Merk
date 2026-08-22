import { useEffect, useState } from 'react';
import { useAskMerk } from '../../hooks/useAskMerk';

export interface AskMerkPresetNode {
  nodeId: string;
  path: string;
}

interface AskMerkPanelProps {
  open: boolean;
  onClose: () => void;
  presetNode?: AskMerkPresetNode;
  presetQuestion?: string;
  /** A reference in an answer was clicked — highlight/frame those real
   * node ids in the Structure graph (task section 10). Reuses the exact
   * same "highlight this set of node ids" mechanism the Architecture
   * panel's layer diagram already uses (see MerkWorkspace.tsx) rather
   * than a second highlighting path. */
  onOpenReference: (nodeIds: readonly string[]) => void;
}

const SUGGESTED_QUESTIONS = [
  'What depends on this file?',
  'What does this file connect to?',
  'What architectural layer is this?',
  'Why is this file important?',
  'Show the dependency path through this file.',
];

/**
 * The "Ask Merk" panel (task section 8) — a docked panel consistent with
 * VS Code's own sidebar/panel styling, not a separate floating chatbot
 * widget. Owns only input/composer UI state; the actual conversation
 * (transcript, loading/error/cancelled status) lives in useAskMerk.ts, and
 * every fact in an answer came from the host's AiAssistant — this
 * component never talks to a provider or builds context itself.
 */
export function AskMerkPanel({
  open,
  onClose,
  presetNode,
  presetQuestion,
  onOpenReference,
}: AskMerkPanelProps): JSX.Element | null {
  const { turns, isLoading, ask, cancel, newConversation } = useAskMerk();
  const [input, setInput] = useState('');
  const [includeSourceContext, setIncludeSourceContext] = useState(false);

  // A preset question (from a suggested-question button, or a future
  // "Explain Architecture"/"Explain Dependencies" action) fills the box
  // rather than auto-submitting — the user should always see and be able
  // to edit what's about to be asked.
  useEffect(() => {
    if (open && presetQuestion) {
      setInput(presetQuestion);
    }
  }, [open, presetQuestion]);

  if (!open) {
    return null;
  }

  const handleSubmit = (question: string): void => {
    const trimmed = question.trim();
    if (!trimmed || isLoading) return;
    ask(trimmed, presetNode?.nodeId, includeSourceContext && Boolean(presetNode));
    setInput('');
  };

  return (
    <aside className="ask-merk-panel">
      <div className="ask-merk-header">
        <h3>Ask Merk</h3>
        <button
          type="button"
          className="ask-merk-close"
          onClick={onClose}
          aria-label="Close Ask Merk"
        >
          ×
        </button>
      </div>

      {presetNode && <div className="ask-merk-context-note">About: {presetNode.path}</div>}

      <div className="ask-merk-transcript">
        {turns.length === 0 && (
          <p className="ask-merk-empty">
            Ask a question about this project&apos;s structure, dependencies, or architecture.
          </p>
        )}
        {turns.map((turn) => (
          <div key={turn.id} className="ask-merk-turn">
            <div className="ask-merk-question">{turn.question}</div>
            {turn.status === 'loading' && <div className="ask-merk-thinking">Thinking…</div>}
            {turn.status === 'cancelled' && <div className="ask-merk-cancelled">Cancelled.</div>}
            {turn.status === 'error' && <div className="ask-merk-error">{turn.errorMessage}</div>}
            {turn.status === 'success' && (
              <div className="ask-merk-answer">
                <div className="ask-merk-answer-label">Merk</div>
                <div className="ask-merk-answer-text">{turn.text}</div>
                {turn.sourceFilesSent && turn.sourceFilesSent.length > 0 && (
                  <div className="ask-merk-source-indicator">
                    Source code sent: {turn.sourceFilesSent.join(', ')}
                  </div>
                )}
                {turn.references && turn.references.length > 0 && (
                  <div className="ask-merk-references">
                    {turn.references.map((ref, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() =>
                          onOpenReference(ref.kind === 'node' ? [ref.nodeId] : ref.nodeIds)
                        }
                      >
                        {ref.kind === 'node' ? `Focus ${ref.label}` : `Show Path: ${ref.label}`}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      {presetNode && turns.length === 0 && (
        <div className="ask-merk-suggestions">
          {SUGGESTED_QUESTIONS.map((q) => (
            <button key={q} type="button" onClick={() => handleSubmit(q)}>
              {q}
            </button>
          ))}
        </div>
      )}

      <div className="ask-merk-composer">
        <label className="ask-merk-source-toggle">
          <input
            type="checkbox"
            checked={includeSourceContext}
            disabled={!presetNode}
            onChange={(e) => setIncludeSourceContext(e.target.checked)}
          />
          Include source code
        </label>
        {includeSourceContext && presetNode && (
          <div className="ask-merk-source-warning">
            Source code context enabled — will include {presetNode.path} and its direct
            dependencies.
          </div>
        )}
        {!presetNode && (
          <div className="ask-merk-source-hint">Select a file to enable source-code context.</div>
        )}

        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="How does authentication work?"
          rows={2}
        />
        <div className="ask-merk-actions">
          <button type="button" onClick={newConversation}>
            New conversation
          </button>
          {isLoading ? (
            <button type="button" onClick={cancel}>
              Cancel
            </button>
          ) : (
            <button type="button" onClick={() => handleSubmit(input)} disabled={!input.trim()}>
              Ask
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
