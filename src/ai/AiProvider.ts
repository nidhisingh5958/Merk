/**
 * The provider abstraction (task section 2) — every AI backend Merk talks
 * to implements this, and nothing outside providers/*.ts ever calls
 * OpenAI/Ollama directly. Deliberately vscode-free and network-config-free
 * at the interface level: a provider's constructor takes whatever config
 * it needs (an API key, an endpoint) as plain data, so nothing about *how*
 * a caller obtained that config (VS Code SecretStorage, a settings read)
 * leaks into this interface, and a fake provider is trivial to write for
 * tests (see AiAssistant.test.ts).
 */

export type AiProviderName = 'openai' | 'ollama';

export type AiChatRole = 'system' | 'user' | 'assistant';

export interface AiChatMessage {
  role: AiChatRole;
  content: string;
}

export interface AiGenerateRequest {
  messages: readonly AiChatMessage[];
  /** Lets a request be cancelled mid-flight (task section 19's "allow the
   * user to cancel") — threaded through to the underlying `fetch` call by
   * each provider. */
  signal?: AbortSignal;
}

export type AiErrorReason =
  | 'not-configured'
  | 'invalid-credentials'
  | 'network-error'
  | 'unavailable'
  | 'model-unavailable'
  | 'timeout'
  | 'rate-limited'
  | 'malformed-response'
  | 'context-too-large'
  | 'cancelled'
  | 'unknown';

/**
 * A typed result rather than a thrown error — same convention as
 * WorkspacePathResolution (panels/workspacePath.ts) and every other
 * "this can fail in an expected way" boundary in this codebase. Every
 * provider and AiAssistant.ask() return this shape, so callers never need
 * a try/catch to handle an ordinary "not configured" or "rate limited"
 * outcome — only for a genuinely unexpected bug. `message` is always the
 * developer-friendly string shown in the UI (task section 18) — never a
 * raw HTTP status or SDK error dump.
 */
export type AiGenerateOutcome =
  | { ok: true; text: string }
  | { ok: false; reason: AiErrorReason; message: string };

export interface AiProvider {
  readonly name: AiProviderName;
  /** Cheap, local-only check ("is there an API key at all" / "is an
   * endpoint configured") — NOT a network round-trip. Used to grey out
   * the Ask button and give an immediate "not configured" message without
   * waiting on a request. generate() is the source of truth for whether a
   * request actually succeeds. */
  isAvailable(): Promise<boolean>;
  generate(request: AiGenerateRequest): Promise<AiGenerateOutcome>;
}
