import { NextRequest, NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { createTaskFromGoal, createTaskFromPlan, listTasks } from '@/lib/agent/taskEngine/service';
import { createTaskSchema } from '@/lib/agent/taskEngine/types';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const items = await listTasks({ status: searchParams.get('status') || undefined });
  return NextResponse.json({ items });
}

export async function POST(req: NextRequest) {
  try {
    const body = createTaskSchema.parse(await req.json());
    if (body.plan) {
      const created = await createTaskFromPlan(body.plan, body.source);
      return NextResponse.json(created, { status: 201 });
    }
    const created = await createTaskFromGoal(String(body.goal), body.source);
    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    if (err instanceof ZodError) {
      return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid task.', details: err.issues } }, { status: 400 });
    }
    console.error('POST /api/agent-tasks failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: { code: 'TASK_ERROR', message: err instanceof Error ? err.message : 'Could not create the task.' } }, { status: 500 });
  }
}
