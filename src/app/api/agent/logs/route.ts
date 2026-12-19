import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const items = await prisma.actionLog.findMany({ orderBy: { createdAt: 'desc' }, take: 50 });
    return NextResponse.json({ items });
  } catch (err) {
    console.error('GET /api/agent/logs failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: { code: 'DB_ERROR', message: 'Could not load activity.' } }, { status: 500 });
  }
}
