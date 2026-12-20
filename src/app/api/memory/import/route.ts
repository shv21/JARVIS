import { NextRequest, NextResponse } from 'next/server';
import { importMemories } from '@/lib/agent/memory';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const payload = await req.json();
    if (!payload || typeof payload !== 'object') {
      return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Expected an exported memory JSON.' } }, { status: 400 });
    }
    const result = await importMemories(payload);
    return NextResponse.json(result);
  } catch {
    return NextResponse.json({ error: { code: 'IMPORT_ERROR', message: 'Could not import that file.' } }, { status: 500 });
  }
}
