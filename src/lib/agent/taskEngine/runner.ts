import { prisma } from '../../db';
import { executeAgentTool } from '../tools';
import { notifyTaskEvent } from './service';
import type { TaskReport } from './types';

/**
 * Persistent execution engine.
 *
 * Every step's state is checkpointed in the database, so a task can be paused,
 * resumed, retried or recovered after a restart without re-running completed
 * steps. A task is claimed atomically - two run requests can never execute
 * the same task twice.
 */

const MAX_ATTEMPTS = 3;
const MAX_LOOP_ITERATIONS = 60;
const MAX_PARALLEL = 2;

export async function runTask(taskId: string): Promise<TaskReport> {
  const claimed = await prisma.agentTask.updateMany({
    where: { id: taskId, status: { in: ['pending', 'paused', 'awaiting_approval'] } },
    data: { status: 'running', startedAt: new Date(), error: null },
  });
  if (claimed.count === 0) {
    const existing = await prisma.agentTask.findUnique({ where: { id: taskId } });
    if (!existing) throw new Error('Task not found.');
    throw new Error(`Task is ${existing.status === 'running' ? 'already running' : existing.status} - nothing to run.`);
  }

  let approvalRequest: TaskReport['pendingApproval'];

  for (let guard = 0; guard < MAX_LOOP_ITERATIONS; guard += 1) {
    const task = await prisma.agentTask.findUnique({ where: { id: taskId } });
    if (!task) break;
    if (task.status !== 'running') {
      // Paused or cancelled from the dashboard while executing.
      return finalReport(taskId, task.status, task.progress, approvalRequest);
    }

    const steps = await prisma.agentTaskStep.findMany({ where: { taskId }, orderBy: { index: 'asc' } });
    const doneIndexes = new Set(steps.filter((s) => s.status === 'done').map((s) => s.index));
    const pending = steps.filter((s) => s.status === 'pending');
    const failed = steps.find((s) => s.status === 'failed');

    if (failed) {
      await failTask(taskId, failed.error || `Step ${failed.index} failed.`);
      return finalReport(taskId, 'failed', task.progress, approvalRequest);
    }

    if (pending.length === 0) {
      const allDone = steps.every((s) => s.status === 'done');
      if (allDone) {
        await prisma.agentTask.update({
          where: { id: taskId },
          data: { status: 'completed', progress: 100, finishedAt: new Date() },
        });
        await notifyTaskEvent('completed', taskId, `Completed "${task.goal}" (${steps.length} steps).`);
        return finalReport(taskId, 'completed', 100, approvalRequest);
      }
      await failTask(taskId, 'Some steps could not be completed.');
      return finalReport(taskId, 'failed', task.progress, approvalRequest);
    }

    const ready = pending.filter((step) =>
      (JSON.parse(step.dependsOn || '[]') as number[]).every((dep) => doneIndexes.has(dep))
    );

    if (ready.length === 0) {
      await failTask(taskId, 'A step depends on one that did not complete.');
      return finalReport(taskId, 'failed', task.progress, approvalRequest);
    }

    const batch = ready.slice(0, MAX_PARALLEL);
    const outcomes = await Promise.all(batch.map((step) => runStep(step)));

    const approval = outcomes.find((o) => o.kind === 'needs_approval');
    if (approval) {
      const step = batch[outcomes.indexOf(approval)];
      approvalRequest = { stepIndex: step.index, tool: step.tool, description: step.description };
      await prisma.agentTask.update({ where: { id: taskId }, data: { status: 'awaiting_approval' } });
      await notifyTaskEvent('approval', taskId, `"${step.description}" needs your approval.`);
      return finalReport(taskId, 'awaiting_approval', task.progress, approvalRequest);
    }

    await refreshProgress(taskId);
  }

  const final = await prisma.agentTask.findUnique({ where: { id: taskId } });
  return finalReport(taskId, final?.status || 'failed', final?.progress || 0, approvalRequest);
}

async function runStep(step: {
  id: string;
  tool: string;
  args: string;
  approved: boolean;
  attempts: number;
}): Promise<{ kind: 'ok' | 'retry' | 'failed' | 'needs_approval' }> {
  await prisma.agentTaskStep.update({
    where: { id: step.id },
    data: { status: 'running', startedAt: new Date(), attempts: { increment: 1 } },
  });

  const outcome = await executeAgentTool(step.tool, JSON.parse(step.args || '{}'), {
    approved: step.approved,
  });

  if (!outcome.ok && outcome.needsApproval) {
    await prisma.agentTaskStep.update({
      where: { id: step.id },
      data: { status: 'pending', error: 'Waiting for approval.' },
    });
    return { kind: 'needs_approval' };
  }

  if (outcome.ok) {
    await prisma.agentTaskStep.update({
      where: { id: step.id },
      data: {
        status: 'done',
        result: String(outcome.output).slice(0, 4000),
        error: null,
        finishedAt: new Date(),
        approved: false, // approvals are single-use
      },
    });
    return { kind: 'ok' };
  }

  const attempts = step.attempts + 1;
  if (attempts < MAX_ATTEMPTS) {
    await prisma.agentTaskStep.update({
      where: { id: step.id },
      data: { status: 'pending', error: String(outcome.output).slice(0, 500) },
    });
    return { kind: 'retry' };
  }

  await prisma.agentTaskStep.update({
    where: { id: step.id },
    data: { status: 'failed', error: String(outcome.output).slice(0, 500), finishedAt: new Date() },
  });
  return { kind: 'failed' };
}

async function refreshProgress(taskId: string) {
  const steps = await prisma.agentTaskStep.findMany({ where: { taskId }, select: { status: true } });
  const done = steps.filter((s) => s.status === 'done').length;
  const progress = steps.length ? Math.round((done / steps.length) * 100) : 0;
  await prisma.agentTask.update({ where: { id: taskId }, data: { progress } });
}

async function failTask(taskId: string, error: string) {
  const task = await prisma.agentTask.findUnique({ where: { id: taskId } });
  await prisma.agentTask.update({
    where: { id: taskId },
    data: { status: 'failed', error: error.slice(0, 500), finishedAt: new Date() },
  });
  await notifyTaskEvent('failed', taskId, `${task?.goal || taskId}: ${error}`);
}

async function finalReport(
  taskId: string,
  status: string,
  progress: number,
  pendingApproval?: TaskReport['pendingApproval']
): Promise<TaskReport> {
  const steps = await prisma.agentTaskStep.findMany({ where: { taskId }, select: { status: true } });
  return {
    taskId,
    status,
    progress,
    executed: steps.filter((s) => s.status === 'done').length,
    failed: steps.filter((s) => s.status === 'failed').length,
    pendingApproval,
  };
}

/**
 * Recover tasks interrupted by a crash/restart: anything left "running" with
 * no update for 5+ minutes goes back to "paused" so it can be inspected and
 * resumed by the user (steps already done are never re-executed).
 */
export async function recoverInterruptedTasks(): Promise<number> {
  const cutoff = new Date(Date.now() - 5 * 60_000);
  const res = await prisma.agentTask.updateMany({
    where: { status: 'running', updatedAt: { lt: cutoff } },
    data: { status: 'paused', error: 'Interrupted - resumed manually after a restart.' },
  });
  return res.count;
}
