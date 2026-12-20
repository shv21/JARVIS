import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { deleteMonitor, setMonitorEnabled } from '@/lib/proactive/monitors';
import { enqueueRun } from '@/lib/proactive/scheduler';

export const dynamic = 'force-dynamic';

const patchSchema = z.object({ enabled: z.boolean().optional(), run: z.boolean().optional() });

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const { enabled, run } = patchSchema.parse(await req.json());
    if (run) {
      const { prisma } = await import('@/lib/db');
      const rule = await prisma.monitorRule.findUnique({ where: { id } });
      if (!rule) throw new Error('Monitor not found.');
      const queued = await enqueueRun({ kind: rule.type, ruleId: rule.id, runAt: new Date() });
      return NextResponse.json({ queued: Boolean(queued) });
    }
    return NextResponse.json({ monitor: await setMonitorEnabled(id, Boolean(enabled)) });
  } catch {
    return NextResponse.json({ error: { code: 'DB_ERROR', message: 'Could not update the monitor.' } }, { status: 500 });
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await deleteMonitor(id).catch(() => {});
  return NextResponse.json({ ok: true });
}
