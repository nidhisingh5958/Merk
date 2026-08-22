import type {
  AiGenerateOutcome,
  AiGenerateRequest,
  AiProvider,
  AiProviderName,
} from '../AiProvider';

export interface OpenAiProviderConfig {
  apiKey: string;
  model: string;
  /** Overridable for OpenAI-compatible proxies/gateways; defaults to the
   * real OpenAI API. */
  baseUrl?: string;
}

const DEFAULT_BASE_URL = 'https://api.openai.com/v1';

/**
 * Talks to OpenAI's Chat Completions REST endpoint directly via the
 * platform `fetch` (Node 20+, available in the extension host — see
 * package.json's engines.node) rather than the `openai` npm package.
 * Deliberate: the official SDK pulls in a meaningful dependency tree for
 * functionality this class needs only a thin slice of (one POST, one
 * JSON response), and task section 25 explicitly asks to avoid
 * unnecessary provider dependencies in the shipped bundle. The REST API
 * itself is OpenAI's own officially documented interface, so this is
 * still "using the OpenAI API appropriately," just without the SDK
 * wrapper.
 */
export class OpenAIProvider implements AiProvider {
  readonly name: AiProviderName = 'openai';

  constructor(private readonly config: OpenAiProviderConfig) {}

  async isAvailable(): Promise<boolean> {
    return this.config.apiKey.trim().length > 0;
  }

  async generate(request: AiGenerateRequest): Promise<AiGenerateOutcome> {
    if (!this.config.apiKey.trim()) {
      return {
        ok: false,
        reason: 'not-configured',
        message: 'OpenAI is not configured. Add an API key in Merk settings.',
      };
    }

    let response: Response;
    try {
      response = await fetch(`${this.config.baseUrl ?? DEFAULT_BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.config.apiKey}`,
        },
        body: JSON.stringify({
          model: this.config.model,
          messages: request.messages.map((m) => ({ role: m.role, content: m.content })),
        }),
        signal: request.signal,
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        return { ok: false, reason: 'cancelled', message: 'Request cancelled.' };
      }
      return {
        ok: false,
        reason: 'network-error',
        message: 'Could not reach OpenAI. Check your network connection.',
      };
    }

    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        reason: 'invalid-credentials',
        message: 'OpenAI rejected the API key. Check the key in Merk settings.',
      };
    }
    if (response.status === 404) {
      return {
        ok: false,
        reason: 'model-unavailable',
        message: `Model "${this.config.model}" is not available for this OpenAI account.`,
      };
    }
    if (response.status === 429) {
      return {
        ok: false,
        reason: 'rate-limited',
        message: 'OpenAI rate limit reached. Try again in a moment.',
      };
    }
    if (!response.ok) {
      return {
        ok: false,
        reason: 'unknown',
        message: `OpenAI request failed (HTTP ${response.status}).`,
      };
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      return {
        ok: false,
        reason: 'malformed-response',
        message: 'OpenAI returned an unreadable response.',
      };
    }

    const text = extractOpenAiText(body);
    if (text === undefined) {
      return {
        ok: false,
        reason: 'malformed-response',
        message: 'OpenAI returned an unexpected response format.',
      };
    }
    return { ok: true, text };
  }
}

function extractOpenAiText(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  const choices = (body as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return undefined;
  const message = (choices[0] as { message?: unknown }).message;
  if (typeof message !== 'object' || message === null) return undefined;
  const content = (message as { content?: unknown }).content;
  return typeof content === 'string' ? content : undefined;
}
