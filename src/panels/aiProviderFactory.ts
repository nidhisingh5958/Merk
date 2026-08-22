import * as vscode from 'vscode';
import type { AiProvider, AiProviderName } from '../ai/AiProvider';
import { OllamaProvider, DEFAULT_OLLAMA_ENDPOINT } from '../ai/providers/OllamaProvider';
import { OpenAIProvider } from '../ai/providers/OpenAIProvider';

/**
 * The AI subsystem's only `vscode` boundary (task section 1: keep src/ai/
 * itself free of it) — reads `merk.ai.*` settings and the OpenAI API key
 * from SecretStorage, then constructs the matching AiProvider. Called
 * fresh on every ask (see GraphViewPanel) rather than cached, so a
 * settings change takes effect on the very next question (task section
 * 15's "small settings interface").
 *
 * The API key is read here, in the extension host, and handed straight
 * into an OpenAIProvider instance that never leaves this process — the
 * WebView never sees it (task section 16).
 */

export const OPENAI_API_KEY_SECRET_KEY = 'merk.openaiApiKey';

const DEFAULT_MODELS: Record<AiProviderName, string> = {
  openai: 'gpt-4o-mini',
  ollama: 'llama3',
};

export async function createConfiguredAiProvider(
  secrets: vscode.SecretStorage,
): Promise<AiProvider> {
  const config = vscode.workspace.getConfiguration('merk.ai');
  const providerName = normalizeProviderName(config.get<string>('provider'));
  const configuredModel = config.get<string>('model', '').trim();
  const model = configuredModel || DEFAULT_MODELS[providerName];

  if (providerName === 'ollama') {
    const endpoint = config.get<string>('ollamaEndpoint', '').trim() || DEFAULT_OLLAMA_ENDPOINT;
    return new OllamaProvider({ endpoint, model });
  }

  const apiKey = (await secrets.get(OPENAI_API_KEY_SECRET_KEY)) ?? '';
  return new OpenAIProvider({ apiKey, model });
}

function normalizeProviderName(value: string | undefined): AiProviderName {
  return value === 'ollama' ? 'ollama' : 'openai';
}

export async function setOpenAiApiKey(
  secrets: vscode.SecretStorage,
  apiKey: string,
): Promise<void> {
  await secrets.store(OPENAI_API_KEY_SECRET_KEY, apiKey);
}

export async function clearOpenAiApiKey(secrets: vscode.SecretStorage): Promise<void> {
  await secrets.delete(OPENAI_API_KEY_SECRET_KEY);
}
