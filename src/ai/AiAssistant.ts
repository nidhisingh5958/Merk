import type { AiChatMessage, AiGenerateOutcome, AiProvider } from './AiProvider';
import { type BuildContextOptions, buildContext, type ProjectData } from './contextBuilder';
import {
  candidatesFromContext,
  pathReferenceFromContext,
  resolveReferences,
} from './graphReferences';
import { buildPrompt, formatContext } from './promptBuilder';
import type { AiContext, GraphReference } from './types';

const DEFAULT_TIMEOUT_MS = 30_000;
/** A hard backstop, not the primary defense — sourceContext.ts already
 * caps source-file content before it ever reaches here (task section 14).
 * This exists for the case where metadata context alone (many mentioned
 * entities, a long dependency path, ...) happens to add up to something
 * unreasonably large. */
const MAX_PROMPT_CHARS = 24_000;

export interface AskOptions {
  selectedNodeId?: string;
  sourceFiles?: BuildContextOptions['sourceFiles'];
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface AskResult {
  outcome: AiGenerateOutcome;
  /** Only ever non-empty when outcome.ok — see graphReferences.ts. */
  references: GraphReference[];
  /** The context actually sent — used by the UI to show what was included
   * (task section 3's "must clearly indicate" requirement) and by tests. */
  context: AiContext;
}

/**
 * The orchestrator: builds context, builds a prompt, calls the provider,
 * resolves references, and tracks this session's conversation history
 * (task section 20 — in-memory only, cleared on newConversation(), never
 * persisted). One instance lives for the lifetime of a single Ask Merk
 * session (see GraphViewPanel, which creates it lazily like
 * ArchitectureAnalyzer/IncrementalAnalyzer and keeps it around).
 *
 * Never scans the workspace, parses a file, or runs architecture
 * detection — `data: ProjectData` is supplied fresh on every call by the
 * caller (already-cached data GraphViewPanel holds from Parts 5/6/8), the
 * same "pass current data in, don't own it" shape as
 * ArchitectureAnalyzer.analyze(roots, dependencyGraph).
 *
 * `provider` is likewise supplied fresh to each ask() call rather than
 * fixed at construction — settings (provider/model/API key) can change
 * between two questions in the same session, and re-reading them each
 * time (cheap: no I/O beyond what the caller already did) means a
 * provider/model switch takes effect on the very next question without
 * losing this conversation's history, which lives on the instance itself.
 */
export class AiAssistant {
  private history: AiChatMessage[] = [];

  async ask(
    question: string,
    provider: AiProvider,
    data: ProjectData,
    options: AskOptions = {},
  ): Promise<AskResult> {
    const context = buildContext(question, data, {
      selectedNodeId: options.selectedNodeId,
      sourceFiles: options.sourceFiles,
    });

    const messages = buildPrompt(question, context, this.history);

    const promptSize = messages.reduce((sum, m) => sum + m.content.length, 0);
    if (promptSize > MAX_PROMPT_CHARS) {
      return {
        outcome: {
          ok: false,
          reason: 'context-too-large',
          message:
            'The selected context is too large to send. Try disabling source-code context or asking about a smaller file.',
        },
        references: [],
        context,
      };
    }

    const outcome = await this.generateWithTimeout(provider, messages, options);

    if (outcome.ok) {
      this.history.push({ role: 'user', content: question });
      this.history.push({ role: 'assistant', content: outcome.text });
    }

    const references = outcome.ok ? this.resolveAnswerReferences(outcome.text, context) : [];

    return { outcome, references, context };
  }

  /** "New conversation" (task section 20) — drops history only; does not
   * touch anything else (provider, cached project data ownership lives
   * with the caller). */
  newConversation(): void {
    this.history = [];
  }

  private resolveAnswerReferences(answerText: string, context: AiContext): GraphReference[] {
    const references = resolveReferences(answerText, candidatesFromContext(context));
    const pathReference = pathReferenceFromContext(context);
    return pathReference ? [pathReference, ...references] : references;
  }

  private async generateWithTimeout(
    provider: AiProvider,
    messages: AiChatMessage[],
    options: AskOptions,
  ): Promise<AiGenerateOutcome> {
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const timeoutController = new AbortController();
    const forwardAbort = (): void => timeoutController.abort();
    options.signal?.addEventListener('abort', forwardAbort);

    const timeout = new Promise<AiGenerateOutcome>((resolve) => {
      const timer = setTimeout(() => {
        timeoutController.abort();
        resolve({
          ok: false,
          reason: 'timeout',
          message: 'The AI provider took too long to respond.',
        });
      }, timeoutMs);
      timeoutController.signal.addEventListener('abort', () => clearTimeout(timer));
    });

    try {
      return await Promise.race([
        provider.generate({ messages, signal: timeoutController.signal }),
        timeout,
      ]);
    } finally {
      options.signal?.removeEventListener('abort', forwardAbort);
    }
  }
}

// Re-exported for callers that only need the pure formatting step (e.g.
// showing "what would be sent" in the UI before a request is made).
export { formatContext };
