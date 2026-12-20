import { prisma } from '../../db';
import { isOllamaAvailable } from '../../ollama';
import { notify } from '../../proactive/notifications';
import { createPlan } from '../planner';
import { permissionFor } from '../tools';
import type { TaskPlanInput } from './types';

/** Persistent task records: creation, lookup and user controls. */

export type TaskSummary = {
  id: string;
  goal: string;
  status: string;
  progress: number;
  error: string | null;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  counts: { total: number; done: number; failed: number; pending: number };
};

function summarize(task: {
  id: string;
  goal: string;
  status: string;
  progress: number;
  error: string | null;
  createdAt: Date;
  updatedAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  steps?: Array<{ status: string }>;
}): TaskSummary {
  const steps = task.steps || [];
  return {
    id: task.id,
    goal: task.goal,
    status: task.status,
    progress: task.progress,
    error: task.error,
    createdAt: task.createdAt.toISOString(),
    updatedAt: task.updatedAt.toISOString(),
    startedAt: task.startedAt ? task.startedAt.toISOString() : null,
    finishedAt: task.finishedAt ? task.finishedAt.toISOString() : null,
    counts: {
      total: steps.length,
      done: steps.filter((s) => s.status === 'done').length,
      failed: steps.filter((s) => s.status === 'failed').length,
      pending: steps.filter((s) => s.status === 'pending' || s.status === 'running').length,
    },
  };
}

export async function listTasks({ status, limit = 30 }: { status?: string; limit?: number } = {}): Promise<TaskSummary[]> {
  const tasks = await prisma.agentTask.findMany({
    where: status && status !== 'all' ? { status } : {},
    orderBy: { createdAt: 'desc' },
    take: Math.min(100, limit),
    include: { steps: { select: { status: true } } },
  });
  return tasks.map(summarize);
}

export async function getTaskDetail(id: string) {
  const task = await prisma.agentTask.findUnique({ where: { id }, include: { steps: { orderBy: { index: 'asc' } } } });
  if (!task) return null;
  return {
    task: summarize(task),
    plan: (() => {
      try {
        return JSON.parse(task.plan || '{}');
      } catch {
        return {};
      }
    })(),
    steps: task.steps.map((step) => ({
      id: step.id,
      index: step.index,
      tool: step.tool,
      args: (() => {
        try {
          return JSON.parse(step.args || '{}');
        } catch {
          return {};
        }
      })(),
      description: step.description,
      dependsOn: (() => {
        try {
          return JSON.parse(step.dependsOn || '[]');
        } catch {
          return [];
        }
      })(),
      status: step.status,
      result: step.result,
      error: step.error,
      attempts: step.attempts,
      approved: step.approved,
      startedAt: step.startedAt ? step.startedAt.toISOString() : null,
      finishedAt: step.finishedAt ? step.finishedAt.toISOString() : null,
    })),
  };
}

/** Permission tiers: 1 automatic, 2 ask before execution, 3 explicit confirmation each time. */
export function permissionLevel(tool: string, args: Record<string, unknown>): 1 | 2 | 3 {
  const base = permissionFor(tool as never, args);
  if (base === 'confirm') {
    const level3 =
      tool === 'memory_forget' ||
      (tool === 'job_management' && args.action === 'delete') ||
      (tool === 'monitor_management' && args.action === 'delete');
    return level3 ? 3 : 2;
  }
  return 1;
}

export async function createTaskFromPlan(plan: TaskPlanInput, source = 'manual') {
  // A plan needs approval first when it is complex or contains sensitive steps.
  const requiresApproval =
    plan.steps.length >= 3 ||
    plan.steps.some((step) => permissionLevel(step.tool, (step.args || {}) as Record<string, unknown>) >= 2);

  const task = await prisma.agentTask.create({
    data: {
      goal: plan.goal,
      source,
      status: requiresApproval ? 'awaiting_approval' : 'pending',
      plan: JSON.stringify({ goal: plan.goal, steps: plan.steps }),
    },
  });

  for (const [index, step] of plan.steps.entries()) {
    await prisma.agentTaskStep.create({
      data: {
        taskId: task.id,
        index,
        tool: step.tool,
        args: JSON.stringify(step.args || {}),
        description: step.description || step.tool,
        // Default: each step depends on the previous one (safe sequential run).
        dependsOn: JSON.stringify(step.dependsOn ?? (index > 0 ? [index - 1] : [])),
      },
    });
  }

  return { task: summarize({ ...task, steps: plan.steps.map(() => ({ status: 'pending' })) }), requiresApproval };
}

/** Turn a natural-language goal into a stored task using the existing planner. */
export async function createTaskFromGoal(goal: string, source = 'manual') {
  const aiUp = await isOllamaAvailable();
  const plan = await createPlan(goal, [], aiUp);
  if (plan.steps.length === 0) {
    return { task: null as TaskSummary | null, reply: null as string | null, plan };
  }
  const created = await createTaskFromPlan(
    {
      goal: plan.goal || goal.slice(0, 500),
      steps: plan.steps.map((step) => ({ tool: step.tool, args: step.args, description: step.description })),
    },
    source
  );
  return { ...created, plan };
}

export async function pauseTask(id: string) {
  const res = await prisma.agentTask.updateMany({ where: { id, status: 'running' }, data: { status: 'paused' } });
  if (res.count === 0) throw new Error('Only a running task can be paused.');
  return getTaskDetail(id);
}

export async function cancelTask(id: string) {
  const res = await prisma.agentTask.updateMany({
    where: { id, status: { in: ['pending', 'running', 'paused', 'awaiting_approval'] } },
    data: { status: 'cancelled', finishedAt: new Date() },
  });
  if (res.count === 0) throw new Error('That task is already finished.');
  return getTaskDetail(id);
}

export async function retryTask(id: string) {
  const task = await prisma.agentTask.findUnique({ where: { id } });
  if (!task) throw new Error('Task not found.');
  if (!['failed', 'cancelled'].includes(task.status)) throw new Error('Only failed or cancelled tasks can be retried.');
  await prisma.agentTaskStep.updateMany({ where: { taskId: id, status: 'failed' }, data: { status: 'pending', attempts: 0, error: null } });
  await prisma.agentTask.update({ where: { id }, data: { status: 'pending', error: null, finishedAt: null } });
  return getTaskDetail(id);
}

export async function approveStep(id: string, stepIndex: number) {
  const step = await prisma.agentTaskStep.findUnique({ where: { taskId_index: { taskId: id, index: stepIndex } } });
  if (!step) throw new Error('Step not found.');
  await prisma.agentTaskStep.update({ where: { id: step.id }, data: { approved: true, error: null } });
  await prisma.agentTask.update({ where: { id }, data: { status: 'pending' } });
  return getTaskDetail(id);
}

export async function deleteTask(id: string) {
  await prisma.agentTaskStep.deleteMany({ where: { taskId: id } });
  await prisma.agentTask.delete({ where: { id } });
}

export async function notifyTaskEvent(kind: 'approval' | 'completed' | 'failed', taskId: string, detail: string) {
  const titles = { approval: 'Task needs your approval', completed: 'Task completed', failed: 'Task failed' };
  await notify({
    title: titles[kind],
    body: detail.slice(0, 300),
    kind: 'task',
    priority: kind === 'approval' ? 'high' : 'low',
    dedupeKey: `agent-task:${kind}:${taskId}`,
  });
}
