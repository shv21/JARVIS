import { NextRequest, NextResponse } from 'next/server';
import { deleteMemory } from '@/lib/agent/memory';

export const dynamic = 'force-dynamic';

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    await deleteMemory(id);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { error: { code: 'DB_ERROR', message: 'Could not delete that memory.' } },
      { status: 500 }
    );
  }
}
