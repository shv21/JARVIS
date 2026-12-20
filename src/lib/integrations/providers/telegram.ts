import crypto from 'node:crypto';
import { getCredentials, touchLastSync } from '../store';

/**
 * Telegram Bot API adapter.
 * NOTE: this talks to a *bot* you create - it is not access to your personal
 * Telegram account.
 */

async function botToken(): Promise<string> {
  try {
    const creds = await getCredentials('telegram');
    if (creds?.accessToken) return creds.accessToken;
  } catch {
    /* fall through */
  }
  if (process.env.TELEGRAM_BOT_TOKEN) return process.env.TELEGRAM_BOT_TOKEN;
  throw new Error('Telegram is not connected. Add your bot token in Integrations (from @BotFather).');
}

async function telegramFetch(method: string, payload?: Record<string, unknown>): Promise<unknown> {
  const token = await botToken();
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: payload ? 'POST' : 'GET',
    headers: payload ? { 'Content-Type': 'application/json' } : undefined,
    body: payload ? JSON.stringify(payload) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    // The token is part of the URL - never echo it.
    throw new Error(`Telegram API error: ${data?.description || `HTTP ${res.status}`}`);
  }
  await touchLastSync('telegram');
  return data.result;
}

/** Webhook secret derived from the bot token (never stored in plaintext). */
export function telegramWebhookSecret(token: string): string {
  return crypto.createHash('sha256').update(`jarvis-telegram:${token}`).digest('hex').slice(0, 40);
}

export const telegramProvider = {
  async me() {
    const result = (await telegramFetch('getMe')) as { username?: string; first_name?: string };
    return { bot: `@${result.username || ''}`, name: result.first_name || '' };
  },

  async send({ chatId, text }: { chatId: string; text: string }) {
    if (!chatId) throw new Error('I need a chat id to send a Telegram message.');
    const result = (await telegramFetch('sendMessage', { chat_id: chatId, text: text.slice(0, 4000), parse_mode: 'HTML' })) as {
      message_id: number;
    };
    return { sent: true, messageId: result.message_id, chatId };
  },

  async updates({ limit = 10 }: { limit?: number } = {}) {
    const result = (await telegramFetch(`getUpdates?limit=${limit}`)) as Array<{
      update_id: number;
      message?: { chat: { id: number }; text?: string; from?: { username?: string } };
    }>;
    return result
      .filter((u) => u.message?.text)
      .map((u) => ({ updateId: u.update_id, chatId: String(u.message?.chat.id), from: u.message?.from?.username, text: u.message?.text }));
  },

  async setWebhook({ url }: { url: string }) {
    const token = await botToken();
    const secret = telegramWebhookSecret(token);
    await telegramFetch('setWebhook', { url, secret_token: secret, allowed_updates: ['message'] });
    return { webhookSet: url, secretHeader: 'X-Telegram-Bot-Api-Secret-Token' };
  },
};
