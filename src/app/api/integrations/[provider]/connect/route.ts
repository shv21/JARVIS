import { NextRequest, NextResponse } from 'next/server';
import { getIntegration } from '@/lib/integrations/registry';
import { connectIntegration } from '@/lib/integrations/store';
import { buildGoogleAuthUrl, createOAuthState, googleOAuthConfigured, redirectUri } from '@/lib/integrations/oauth';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const definition = getIntegration(provider);
  if (!definition) {
    return NextResponse.json({ error: { code: 'UNKNOWN_PROVIDER', message: `Unknown integration "${provider}".` } }, { status: 404 });
  }

  if (provider === 'google') {
    if (!googleOAuthConfigured()) {
      return NextResponse.json(
        {
          error: {
            code: 'OAUTH_NOT_CONFIGURED',
            message: `Google OAuth is not configured yet. Create an OAuth client at ${definition.setupUrl}, add ${redirectUri()} as an authorized redirect URI, and set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and APP_BASE_URL in .env.`,
          },
        },
        { status: 400 }
      );
    }
    const state = createOAuthState();
    const res = NextResponse.json({ authUrl: buildGoogleAuthUrl(state) });
    res.cookies.set('jarvis_oauth_state', state, {
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 600,
      path: '/',
      secure: process.env.NODE_ENV === 'production',
    });
    return res;
  }

  const body = await req.json().catch(() => ({}));
  const token = String(body?.token || '').trim();
  if (!token) {
    return NextResponse.json({ error: { code: 'TOKEN_REQUIRED', message: definition.credentialHint } }, { status: 400 });
  }
  try {
    // Verify the credential with the provider before storing it - the
    // dashboard must never show a fake "Connected" status.
    if (provider === 'github') {
      const check = await fetch('https://api.github.com/user', {
        headers: { Authorization: `Bearer ${token}`, 'User-Agent': 'JARVIS-Assistant' },
        signal: AbortSignal.timeout(8000),
      });
      if (!check.ok) throw new Error(`GitHub rejected that token (HTTP ${check.status}).`);
    } else if (provider === 'telegram') {
      const check = await fetch(`https://api.telegram.org/bot${token}/getMe`, { signal: AbortSignal.timeout(8000) });
      const data = await check.json().catch(() => null);
      if (!check.ok || !data?.ok) throw new Error('Telegram rejected that bot token.');
    } else if (provider === 'notion') {
      const check = await fetch('https://api.notion.com/v1/users/me', {
        headers: { Authorization: `Bearer ${token}`, 'Notion-Version': '2022-06-28' },
        signal: AbortSignal.timeout(8000),
      });
      if (!check.ok) throw new Error(`Notion rejected that token (HTTP ${check.status}).`);
    }

    await connectIntegration({ provider: definition.id, accessToken: token, authType: definition.authType });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: { code: 'CONNECT_FAILED', message: err instanceof Error ? err.message : 'Could not verify the credential.' } },
      { status: 400 }
    );
  }
}
