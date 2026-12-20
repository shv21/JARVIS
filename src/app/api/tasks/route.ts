import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createTask, listTasks } from '@/lib/proactive/tasks';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const items = await listTasks({ status: searchParams.get('status') || undefined });
  return NextResponse.json({ items });
}

const createSchema = z.object({
  title: z.string().trim().min(1).max(300),
  description: z.string().trim().max(2000).optional(),
  priority: z.enum(['low', 'medium', 'high']).optional(),
  dueAt: z.coerce.date().nullable().optional(),
  recurrence: z.enum(['daily', 'weekly', 'weekdays', 'monthly']).nullable().optional(),
  project: z.string().trim().max(120).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const data = createSchema.parse(await req.json());
    const task = await createTask(data);
    return NextResponse.json({ task }, { status: 201 });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid task.', details: err.issues } }, { status: 400 });
    }
    return NextResponse.json({ error: { code: 'DB_ERROR', message: err instanceof Error ? err.message : 'Could not create the task.' } }, { status: 500 });
  }
}
