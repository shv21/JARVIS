import { NextRequest, NextResponse } from 'next/server';
import { appBaseUrl, exchangeGoogleCode } from '@/lib/integrations/oauth';
import { connectIntegration } from '@/lib/integrations/store';

export const dynamic = 'force-dynamic';

/** Google OAuth 2.0 redirect target. Validates the CSRF state, exchanges the code. */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const expected = req.cookies.get('jarvis_oauth_state')?.value;

  const redirect = (query: string) => NextResponse.redirect(new URL(`/${query}`, appBaseUrl()));

  if (searchParams.get('error')) {
    return redirect(`?integration=google&status=error&reason=${encodeURIComponent(searchParams.get('error') || 'denied')}`);
  }
  if (!code) return redirect('?integration=google&status=error&reason=missing_code');
  if (!state || !expected || state !== expected) {
    return redirect('?integration=google&status=error&reason=state_mismatch');
  }

  try {
    const tokens = await exchangeGoogleCode(code);
    await connectIntegration({
      provider: 'google',
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken || undefined,
      expiresAt: tokens.expiresAt,
      scopes: tokens.scopes,
      authType: 'oauth',
    });
    const res = redirect('?integration=google&status=connected');
    res.cookies.delete('jarvis_oauth_state');
    return res;
  } catch (err) {
    const reason = err instanceof Error ? err.message.slice(0, 120) : 'exchange_failed';
    return redirect(`?integration=google&status=error&reason=${encodeURIComponent(reason)}`);
  }
}
