import { NextResponse } from 'next/server';
import { listConnectionStatuses } from '@/lib/integrations/store';
import { googleOAuthConfigured } from '@/lib/integrations/oauth';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const items = await listConnectionStatuses();
    return NextResponse.json({ items, googleOAuthConfigured: googleOAuthConfigured() });
  } catch (err) {
    console.error('GET /api/integrations failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: { code: 'DB_ERROR', message: 'Could not load integrations.' } }, { status: 500 });
  }
}
