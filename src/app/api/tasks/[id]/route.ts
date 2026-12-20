import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { completeTask, deleteTask, updateTask } from '@/lib/proactive/tasks';

export const dynamic = 'force-dynamic';

const patchSchema = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  description: z.string().trim().max(2000).optional(),
  priority: z.enum(['low', 'medium', 'high']).optional(),
  dueAt: z.coerce.date().nullable().optional(),
  recurrence: z.enum(['daily', 'weekly', 'weekdays', 'monthly']).nullable().optional(),
  project: z.string().trim().max(120).optional(),
  status: z.enum(['pending', 'in_progress', 'completed', 'cancelled']).optional(),
  progress: z.coerce.number().int().min(0).max(100).optional(),
  complete: z.boolean().optional(),
});

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const { complete, ...patch } = patchSchema.parse(await req.json());
    if (complete) {
      const result = await completeTask(id);
      return NextResponse.json(result);
    }
    return NextResponse.json({ task: await updateTask(id, patch) });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid update.', details: err.issues } }, { status: 400 });
    }
    return NextResponse.json({ error: { code: 'DB_ERROR', message: err instanceof Error ? err.message : 'Could not update the task.' } }, { status: 500 });
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    await deleteTask(id);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: { code: 'DB_ERROR', message: 'Could not delete the task.' } }, { status: 500 });
  }
}
