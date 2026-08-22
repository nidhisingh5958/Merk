import { describe, expect, it, vi } from 'vitest';
import { AiAssistant } from '../AiAssistant';
import type {
  AiGenerateOutcome,
  AiGenerateRequest,
  AiProvider,
  AiProviderName,
} from '../AiProvider';
import { AUTH_SERVICE, buildProjectData, LOGIN_SCREEN } from './fixtures';

class FakeProvider implements AiProvider {
  readonly name: AiProviderName = 'openai';
  public lastRequest: AiGenerateRequest | undefined;
  constructor(
    private readonly outcome:
      AiGenerateOutcome | ((request: AiGenerateRequest) => Promise<AiGenerateOutcome>),
    private readonly available = true,
  ) {}

  async isAvailable(): Promise<boolean> {
    return this.available;
  }

  async generate(request: AiGenerateRequest): Promise<AiGenerateOutcome> {
    this.lastRequest = request;
    return typeof this.outcome === 'function' ? this.outcome(request) : this.outcome;
  }
}

describe('AiAssistant — provider delegation', () => {
  it('sends the built prompt to whichever provider is passed to ask()', async () => {
    const provider = new FakeProvider({ ok: true, text: 'AuthService depends on ApiClient.' });
    const assistant = new AiAssistant();
    await assistant.ask('What depends on AuthService?', provider, buildProjectData(), {
      selectedNodeId: AUTH_SERVICE,
    });
    expect(provider.lastRequest).toBeDefined();
    expect(provider.lastRequest!.messages[0].role).toBe('system');
  });

  it('resolves graph references from a successful answer', async () => {
    const provider = new FakeProvider({ ok: true, text: 'AuthService depends on ApiClient.' });
    const assistant = new AiAssistant();
    const result = await assistant.ask(
      'What depends on AuthService?',
      provider,
      buildProjectData(),
      {
        selectedNodeId: LOGIN_SCREEN,
      },
    );
    expect(result.outcome.ok).toBe(true);
    const nodeRefs = result.references.filter((r) => r.kind === 'node');
    expect(nodeRefs.some((r) => r.kind === 'node' && r.nodeId === AUTH_SERVICE)).toBe(true);
  });

  it('a provider/model switch between two questions takes effect immediately', async () => {
    const openaiProvider = new FakeProvider({ ok: true, text: 'from openai' });
    const ollamaProvider = new FakeProvider({ ok: true, text: 'from ollama' });
    const assistant = new AiAssistant();
    await assistant.ask('first', openaiProvider, buildProjectData());
    await assistant.ask('second', ollamaProvider, buildProjectData());
    expect(openaiProvider.lastRequest).toBeDefined();
    expect(ollamaProvider.lastRequest).toBeDefined();
  });
});

describe('AiAssistant — unavailable / configuration errors', () => {
  it('surfaces a not-configured outcome without throwing', async () => {
    const provider = new FakeProvider(
      {
        ok: false,
        reason: 'not-configured',
        message: 'OpenAI is not configured. Add an API key in Merk settings.',
      },
      false,
    );
    const assistant = new AiAssistant();
    const result = await assistant.ask('hello', provider, buildProjectData());
    expect(result.outcome).toEqual({
      ok: false,
      reason: 'not-configured',
      message: 'OpenAI is not configured. Add an API key in Merk settings.',
    });
    expect(result.references).toEqual([]);
  });

  it('surfaces invalid-credentials without crashing', async () => {
    const provider = new FakeProvider({
      ok: false,
      reason: 'invalid-credentials',
      message: 'bad key',
    });
    const assistant = new AiAssistant();
    const result = await assistant.ask('hello', provider, buildProjectData());
    expect(result.outcome.ok).toBe(false);
    if (!result.outcome.ok) expect(result.outcome.reason).toBe('invalid-credentials');
  });

  it('does not record a failed ask in conversation history', async () => {
    const failingProvider = new FakeProvider({ ok: false, reason: 'unknown', message: 'boom' });
    const assistant = new AiAssistant();
    await assistant.ask('first', failingProvider, buildProjectData());

    const succeedingProvider = new FakeProvider({ ok: true, text: 'ok' });
    await assistant.ask('second', succeedingProvider, buildProjectData());
    const historyMessages = succeedingProvider.lastRequest!.messages;
    expect(historyMessages.filter((m) => m.role === 'assistant')).toHaveLength(0);
  });
});

describe('AiAssistant — malformed responses', () => {
  it('surfaces a malformed-response outcome as-is', async () => {
    const provider = new FakeProvider({
      ok: false,
      reason: 'malformed-response',
      message: 'OpenAI returned an unexpected response format.',
    });
    const assistant = new AiAssistant();
    const result = await assistant.ask('hello', provider, buildProjectData());
    expect(result.outcome.ok).toBe(false);
    if (!result.outcome.ok) expect(result.outcome.reason).toBe('malformed-response');
  });
});

describe('AiAssistant — conversation history', () => {
  it('includes prior successful turns in the next prompt', async () => {
    let callCount = 0;
    const provider = new FakeProvider(async () => {
      callCount++;
      return { ok: true, text: callCount === 1 ? 'first answer' : 'second answer' };
    });
    const assistant = new AiAssistant();
    await assistant.ask('first question', provider, buildProjectData());
    await assistant.ask('second question', provider, buildProjectData());

    const messages = provider.lastRequest!.messages;
    expect(messages.some((m) => m.role === 'user' && m.content.includes('first question'))).toBe(
      true,
    );
    expect(messages.some((m) => m.role === 'assistant' && m.content === 'first answer')).toBe(true);
  });

  it('newConversation() clears history', async () => {
    const provider = new FakeProvider({ ok: true, text: 'answer' });
    const assistant = new AiAssistant();
    await assistant.ask('question one', provider, buildProjectData());
    assistant.newConversation();
    await assistant.ask('question two', provider, buildProjectData());
    const messages = provider.lastRequest!.messages;
    expect(messages.filter((m) => m.role === 'assistant')).toHaveLength(0);
  });
});

describe('AiAssistant — cancellation', () => {
  it('returns a cancelled outcome when the caller aborts', async () => {
    const provider = new FakeProvider(async (request) => {
      return new Promise<AiGenerateOutcome>((resolve) => {
        request.signal?.addEventListener('abort', () => {
          resolve({ ok: false, reason: 'cancelled', message: 'Request cancelled.' });
        });
      });
    });
    const assistant = new AiAssistant();
    const controller = new AbortController();
    const pending = assistant.ask('hello', provider, buildProjectData(), {
      signal: controller.signal,
    });
    controller.abort();
    const result = await pending;
    expect(result.outcome).toEqual({
      ok: false,
      reason: 'cancelled',
      message: 'Request cancelled.',
    });
  });
});

describe('AiAssistant — timeout', () => {
  it('returns a timeout outcome when the provider never resolves in time', async () => {
    vi.useFakeTimers();
    const provider = new FakeProvider(() => new Promise<AiGenerateOutcome>(() => {}));
    const assistant = new AiAssistant();
    const pending = assistant.ask('hello', provider, buildProjectData(), { timeoutMs: 1000 });
    await vi.advanceTimersByTimeAsync(1000);
    const result = await pending;
    expect(result.outcome).toEqual({
      ok: false,
      reason: 'timeout',
      message: 'The AI provider took too long to respond.',
    });
    vi.useRealTimers();
  });
});

describe('AiAssistant — context too large', () => {
  it('rejects before calling the provider when the prompt exceeds the size cap', async () => {
    const provider = new FakeProvider({ ok: true, text: 'should not be reached' });
    const assistant = new AiAssistant();
    const hugeContent = 'x'.repeat(50_000);
    const result = await assistant.ask('hello', provider, buildProjectData(), {
      sourceFiles: [{ path: 'huge.ts', content: hugeContent, truncated: false }],
    });
    expect(result.outcome).toEqual({
      ok: false,
      reason: 'context-too-large',
      message:
        'The selected context is too large to send. Try disabling source-code context or asking about a smaller file.',
    });
    expect(provider.lastRequest).toBeUndefined();
  });
});
