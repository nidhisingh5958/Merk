import type {
  AiGenerateOutcome,
  AiGenerateRequest,
  AiProvider,
  AiProviderName,
} from '../AiProvider';

export interface OllamaProviderConfig {
  /** The normal local Ollama endpoint by default — but this class never
   * assumes Ollama is actually installed or running there; every failure
   * to reach it produces an 'unavailable' outcome with a message pointing
   * back at the endpoint (task section 15). */
  endpoint: string;
  model: string;
}

export const DEFAULT_OLLAMA_ENDPOINT = 'http://localhost:11434';

/** Talks to a local (or remote, if configured) Ollama server's chat API
 * via `fetch` — same "REST call, no SDK" reasoning as OpenAIProvider.ts;
 * Ollama doesn't have an official Node SDK to weigh against anyway. */
export class OllamaProvider implements AiProvider {
  readonly name: AiProviderName = 'ollama';

  constructor(private readonly config: OllamaProviderConfig) {}

  async isAvailable(): Promise<boolean> {
    return this.config.endpoint.trim().length > 0 && this.config.model.trim().length > 0;
  }

  async generate(request: AiGenerateRequest): Promise<AiGenerateOutcome> {
    if (!this.config.model.trim()) {
      return {
        ok: false,
        reason: 'not-configured',
        message: 'No Ollama model is configured. Set one in Merk settings.',
      };
    }

    let response: Response;
    try {
      response = await fetch(`${this.config.endpoint}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.config.model,
          messages: request.messages.map((m) => ({ role: m.role, content: m.content })),
          stream: false,
        }),
        signal: request.signal,
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        return { ok: false, reason: 'cancelled', message: 'Request cancelled.' };
      }
      return {
        ok: false,
        reason: 'unavailable',
        message: `Could not reach Ollama at ${this.config.endpoint}. Make sure Ollama is running, or update the endpoint in Merk settings.`,
      };
    }

    if (response.status === 404) {
      return {
        ok: false,
        reason: 'model-unavailable',
        message: `Ollama model "${this.config.model}" is not installed. Try "ollama pull ${this.config.model}".`,
      };
    }
    if (!response.ok) {
      return {
        ok: false,
        reason: 'unknown',
        message: `Ollama request failed (HTTP ${response.status}).`,
      };
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      return {
        ok: false,
        reason: 'malformed-response',
        message: 'Ollama returned an unreadable response.',
      };
    }

    const text = extractOllamaText(body);
    if (text === undefined) {
      return {
        ok: false,
        reason: 'malformed-response',
        message: 'Ollama returned an unexpected response format.',
      };
    }
    return { ok: true, text };
  }
}

function extractOllamaText(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  const message = (body as { message?: unknown }).message;
  if (typeof message !== 'object' || message === null) return undefined;
  const content = (message as { content?: unknown }).content;
  return typeof content === 'string' ? content : undefined;
}
