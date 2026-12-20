import { NextResponse } from 'next/server';
import { exportMemories } from '@/lib/agent/memory';

export const dynamic = 'force-dynamic';

export async function GET() {
  const data = await exportMemories();
  return NextResponse.json(data, {
    headers: {
      'Content-Disposition': `attachment; filename="jarvis-memory-${new Date().toISOString().slice(0, 10)}.json"`,
    },
  });
}
