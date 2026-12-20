import { NextRequest, NextResponse } from 'next/server';
import { deleteProjectMemory } from '@/lib/agent/memory';

export const dynamic = 'force-dynamic';

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    await deleteProjectMemory(id);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: { code: 'DB_ERROR', message: 'Could not delete that project memory.' } }, { status: 500 });
  }
}
