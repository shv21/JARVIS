const OLLAMA_BASE = (process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'qwen2.5-coder:7b';

export type ChatMessage = { role: 'user' | 'assistant'; content: string };

export function ollamaConfig() {
  return { baseUrl: OLLAMA_BASE, model: OLLAMA_MODEL };
}

/** Fast health probe with a short timeout so the UI never hangs on a dead server. */
export async function isOllamaAvailable(timeoutMs = 1500): Promise<boolean> {
  try {
    const res = await fetch(`${OLLAMA_BASE}/api/tags`, { signal: AbortSignal.timeout(timeoutMs) });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Ask the local model for a JSON object. Returns null on any failure so callers
 * can fall back to deterministic parsing instead of erroring out.
 */
export async function chatJson(
  system: string,
  messages: ChatMessage[],
  { timeoutMs = 25000, temperature = 0.2 }: { timeoutMs?: number; temperature?: number } = {}
): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(`${OLLAMA_BASE}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        stream: false,
        format: 'json',
        keep_alive: '10m',
        options: { temperature, num_ctx: 4096, num_predict: 180 },
        messages: [{ role: 'system', content: system }, ...messages],
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const content: string = data?.message?.content || '';
    const parsed = JSON.parse(content);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}
