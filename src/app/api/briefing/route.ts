import { NextResponse } from 'next/server';
import { generateBriefing, latestBriefing } from '@/lib/proactive/briefing';

export const dynamic = 'force-dynamic';

export async function GET() {
  const briefing = await latestBriefing();
  return NextResponse.json({ briefing });
}

export async function POST() {
  try {
    const result = await generateBriefing();
    return NextResponse.json(result);
  } catch (err) {
    console.error('POST /api/briefing failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: { code: 'BRIEFING_ERROR', message: 'Could not generate the briefing.' } }, { status: 500 });
  }
}
