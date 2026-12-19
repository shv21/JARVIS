import { NextResponse } from 'next/server';
import { getStatistics } from '@/lib/tools';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const stats = await getStatistics();
    return NextResponse.json(stats);
  } catch (err) {
    console.error('GET /api/stats failed:', err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: { code: 'DB_ERROR', message: 'Could not load statistics.' } },
      { status: 500 }
    );
  }
}
