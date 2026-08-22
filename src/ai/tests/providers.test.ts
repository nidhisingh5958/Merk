import { afterEach, describe, expect, it, vi } from 'vitest';
import { OpenAIProvider } from '../providers/OpenAIProvider';
import { OllamaProvider } from '../providers/OllamaProvider';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('OpenAIProvider — provider selection / configuration', () => {
  it('is unavailable with no API key', async () => {
    const provider = new OpenAIProvider({ apiKey: '', model: 'gpt-4o-mini' });
    expect(await provider.isAvailable()).toBe(false);
  });

  it('is available once an API key is set', async () => {
    const provider = new OpenAIProvider({ apiKey: 'sk-test', model: 'gpt-4o-mini' });
    expect(await provider.isAvailable()).toBe(true);
  });

  it('returns not-configured without making a network call when the key is empty', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const provider = new OpenAIProvider({ apiKey: '', model: 'gpt-4o-mini' });
    const outcome = await provider.generate({ messages: [{ role: 'user', content: 'hi' }] });
    expect(outcome).toEqual({
      ok: false,
      reason: 'not-configured',
      message: 'OpenAI is not configured. Add an API key in Merk settings.',
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('OpenAIProvider — error handling', () => {
  it('reports invalid-credentials on a 401', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(401, {})));
    const provider = new OpenAIProvider({ apiKey: 'sk-bad', model: 'gpt-4o-mini' });
    const outcome = await provider.generate({ messages: [] });
    expect(outcome).toEqual({
      ok: false,
      reason: 'invalid-credentials',
      message: 'OpenAI rejected the API key. Check the key in Merk settings.',
    });
  });

  it('reports rate-limited on a 429', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(429, {})));
    const provider = new OpenAIProvider({ apiKey: 'sk-test', model: 'gpt-4o-mini' });
    const outcome = await provider.generate({ messages: [] });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.reason).toBe('rate-limited');
  });

  it('reports model-unavailable on a 404', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(404, {})));
    const provider = new OpenAIProvider({ apiKey: 'sk-test', model: 'nonexistent-model' });
    const outcome = await provider.generate({ messages: [] });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.reason).toBe('model-unavailable');
  });

  it('reports malformed-response when the body has no choices[0].message.content', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, { choices: [] })));
    const provider = new OpenAIProvider({ apiKey: 'sk-test', model: 'gpt-4o-mini' });
    const outcome = await provider.generate({ messages: [] });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.reason).toBe('malformed-response');
  });

  it('reports network-error when fetch itself throws', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
    const provider = new OpenAIProvider({ apiKey: 'sk-test', model: 'gpt-4o-mini' });
    const outcome = await provider.generate({ messages: [] });
    expect(outcome).toEqual({
      ok: false,
      reason: 'network-error',
      message: 'Could not reach OpenAI. Check your network connection.',
    });
  });

  it('reports cancelled when the fetch is aborted', async () => {
    const abortError = new DOMException('The operation was aborted.', 'AbortError');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(abortError));
    const provider = new OpenAIProvider({ apiKey: 'sk-test', model: 'gpt-4o-mini' });
    const outcome = await provider.generate({ messages: [], signal: new AbortController().signal });
    expect(outcome).toEqual({ ok: false, reason: 'cancelled', message: 'Request cancelled.' });
  });
});

describe('OpenAIProvider — success path', () => {
  it('extracts the reply text from a well-formed response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(200, {
          choices: [{ message: { role: 'assistant', content: 'Hello from OpenAI.' } }],
        }),
      ),
    );
    const provider = new OpenAIProvider({ apiKey: 'sk-test', model: 'gpt-4o-mini' });
    const outcome = await provider.generate({ messages: [{ role: 'user', content: 'hi' }] });
    expect(outcome).toEqual({ ok: true, text: 'Hello from OpenAI.' });
  });

  it('never leaks the API key into the request body', async () => {
    const fetchSpy = vi
      .fn()
      .mockResolvedValue(jsonResponse(200, { choices: [{ message: { content: 'ok' } }] }));
    vi.stubGlobal('fetch', fetchSpy);
    const provider = new OpenAIProvider({ apiKey: 'sk-super-secret', model: 'gpt-4o-mini' });
    await provider.generate({ messages: [{ role: 'user', content: 'hi' }] });
    const [, init] = fetchSpy.mock.calls[0];
    expect(init.body).not.toContain('sk-super-secret');
    expect(init.headers.Authorization).toBe('Bearer sk-super-secret');
  });
});

describe('OllamaProvider — unavailable / configuration', () => {
  it('is unavailable with no model configured', async () => {
    const provider = new OllamaProvider({ endpoint: 'http://localhost:11434', model: '' });
    expect(await provider.isAvailable()).toBe(false);
  });

  it('reports unavailable when Ollama cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
    const provider = new OllamaProvider({ endpoint: 'http://localhost:11434', model: 'llama3' });
    const outcome = await provider.generate({ messages: [] });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.reason).toBe('unavailable');
      expect(outcome.message).toContain('http://localhost:11434');
    }
  });

  it('reports model-unavailable on a 404', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(404, {})));
    const provider = new OllamaProvider({ endpoint: 'http://localhost:11434', model: 'nope' });
    const outcome = await provider.generate({ messages: [] });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.reason).toBe('model-unavailable');
  });
});

describe('OllamaProvider — success path', () => {
  it('extracts the reply text from a well-formed response', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse(200, { message: { role: 'assistant', content: 'Hi from Ollama.' } }),
        ),
    );
    const provider = new OllamaProvider({ endpoint: 'http://localhost:11434', model: 'llama3' });
    const outcome = await provider.generate({ messages: [{ role: 'user', content: 'hi' }] });
    expect(outcome).toEqual({ ok: true, text: 'Hi from Ollama.' });
  });
});
