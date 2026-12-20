import { NextRequest, NextResponse } from 'next/server';
import { deleteTask, getTaskDetail } from '@/lib/agent/taskEngine/service';

export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const detail = await getTaskDetail(id);
  if (!detail) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Task not found.' } }, { status: 404 });
  }
  return NextResponse.json(detail);
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await deleteTask(id).catch(() => {});
  return NextResponse.json({ ok: true });
}
