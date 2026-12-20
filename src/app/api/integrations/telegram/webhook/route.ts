import { NextRequest, NextResponse } from 'next/server';
import { getCredentials } from '@/lib/integrations/store';
import { telegramProvider, telegramWebhookSecret } from '@/lib/integrations/providers/telegram';
import { schedulerOverview } from '@/lib/proactive/scheduler';

export const dynamic = 'force-dynamic';

/**
 * Telegram bot webhook. Requests are authenticated with the secret token
 * header Telegram sends (derived from the bot token, never stored in plaintext).
 * Only read-only status commands are executed remotely.
 */
export async function POST(req: NextRequest) {
  let token = process.env.TELEGRAM_BOT_TOKEN || '';
  try {
    const creds = await getCredentials('telegram');
    if (creds?.accessToken) token = creds.accessToken;
  } catch {
    /* not connected */
  }
  if (!token) {
    return NextResponse.json({ ok: false, error: 'Telegram is not connected.' }, { status: 503 });
  }

  const provided = req.headers.get('x-telegram-bot-api-secret-token') || '';
  const expected = telegramWebhookSecret(token);
  if (provided !== expected) {
    return NextResponse.json({ ok: false, error: 'Invalid webhook secret.' }, { status: 401 });
  }

  const update = await req.json().catch(() => null);
  const text = String(update?.message?.text || '').trim();
  const chatId = update?.message?.chat?.id;
  if (!text || !chatId) return NextResponse.json({ ok: true });

  try {
    if (/^\/?(status|ping)$/i.test(text)) {
      const overview = await schedulerOverview();
      await telegramProvider.send({
        chatId: String(chatId),
        text: `JARVIS status\nScheduler: ${overview.running ? 'running' : 'stopped'}\nQueue: ${overview.queue.pending} pending · ${overview.queue.running} running · ${overview.queue.failed} failed\nMonitors: ${overview.activeMonitors} active`,
      });
    } else {
      await telegramProvider.send({
        chatId: String(chatId),
        text: 'Approved remote commands: /status. (Arbitrary remote execution is intentionally disabled.)',
      });
    }
  } catch {
    // Never leak bot errors (or the token) to the caller.
  }
  return NextResponse.json({ ok: true });
}
