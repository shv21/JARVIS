import { NextRequest, NextResponse } from 'next/server';
import { getIntegration } from '@/lib/integrations/registry';
import { disconnectIntegration } from '@/lib/integrations/store';

export const dynamic = 'force-dynamic';

export async function POST(_req: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const definition = getIntegration(provider);
  if (!definition) {
    return NextResponse.json({ error: { code: 'UNKNOWN_PROVIDER', message: 'Unknown integration.' } }, { status: 404 });
  }
  await disconnectIntegration(definition.id);
  return NextResponse.json({ ok: true, disconnected: definition.id });
}
