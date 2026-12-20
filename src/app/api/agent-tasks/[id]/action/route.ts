import { NextRequest, NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { approveStep, cancelTask, getTaskDetail, pauseTask, retryTask } from '@/lib/agent/taskEngine/service';
import { runTask } from '@/lib/agent/taskEngine/runner';
import { taskActionSchema } from '@/lib/agent/taskEngine/types';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const { action, stepIndex } = taskActionSchema.parse(await req.json());

    if (action === 'run') {
      const report = await runTask(id);
      return NextResponse.json({ report, detail: await getTaskDetail(id) });
    }
    if (action === 'pause') return NextResponse.json({ detail: await pauseTask(id) });
    if (action === 'cancel') return NextResponse.json({ detail: await cancelTask(id) });
    if (action === 'retry') return NextResponse.json({ detail: await retryTask(id) });
    if (action === 'approve') {
      if (stepIndex === undefined) throw new Error('stepIndex is required to approve a step.');
      return NextResponse.json({ detail: await approveStep(id, stepIndex) });
    }
    return NextResponse.json({ error: { code: 'UNKNOWN_ACTION', message: 'Unknown action.' } }, { status: 400 });
  } catch (err) {
    if (err instanceof ZodError) {
      return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid action.', details: err.issues } }, { status: 400 });
    }
    const message = err instanceof Error ? err.message : 'Task action failed.';
    const conflict = /already running|already finished|nothing to run|Only/i.test(message);
    return NextResponse.json({ error: { code: conflict ? 'CONFLICT' : 'TASK_ERROR', message } }, { status: conflict ? 409 : 500 });
  }
}
