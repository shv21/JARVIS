import { prisma } from '../db';
import { nextOccurrence } from './naturalTime';

/** Personal task management with recurring-task support. */

export type TaskInput = {
  title: string;
  description?: string;
  priority?: 'low' | 'medium' | 'high';
  dueAt?: Date | null;
  recurrence?: string | null;
  project?: string | null;
  source?: string;
};

export async function createTask(input: TaskInput) {
  const title = String(input.title || '').trim().slice(0, 300);
  if (!title) throw new Error('A task needs a title.');
  return prisma.task.create({
    data: {
      title,
      description: input.description?.slice(0, 2000) || null,
      priority: input.priority || 'medium',
      dueAt: input.dueAt || null,
      recurrence: input.recurrence || null,
      project: input.project?.slice(0, 120) || null,
      source: input.source || 'manual',
    },
  });
}

export async function listTasks({ status, limit = 50 }: { status?: string; limit?: number } = {}) {
  return prisma.task.findMany({
    where: status && status !== 'all' ? { status } : {},
    orderBy: [{ status: 'asc' }, { dueAt: 'asc' }, { createdAt: 'desc' }],
    take: Math.min(200, limit),
  });
}

export async function updateTask(
  id: string,
  patch: Partial<Pick<TaskInput, 'title' | 'description' | 'priority' | 'dueAt' | 'recurrence' | 'project'>> & {
    status?: string;
    progress?: number;
  }
) {
  return prisma.task.update({
    where: { id },
    data: {
      ...(patch.title !== undefined ? { title: String(patch.title).slice(0, 300) } : {}),
      ...(patch.description !== undefined ? { description: patch.description?.slice(0, 2000) || null } : {}),
      ...(patch.priority !== undefined ? { priority: patch.priority } : {}),
      ...(patch.dueAt !== undefined ? { dueAt: patch.dueAt } : {}),
      ...(patch.recurrence !== undefined ? { recurrence: patch.recurrence } : {}),
      ...(patch.project !== undefined ? { project: patch.project } : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.progress !== undefined ? { progress: Math.min(100, Math.max(0, patch.progress)) } : {}),
    },
  });
}

/** Complete a task; recurring tasks spawn their next occurrence. */
export async function completeTask(id: string) {
  const task = await prisma.task.findUnique({ where: { id } });
  if (!task) throw new Error('Task not found.');
  const completed = await prisma.task.update({
    where: { id },
    data: { status: 'completed', progress: 100, completedAt: new Date() },
  });
  let next = null;
  if (task.recurrence && task.dueAt) {
    next = await prisma.task.create({
      data: {
        title: task.title,
        description: task.description,
        priority: task.priority,
        dueAt: nextOccurrence(task.dueAt, task.recurrence),
        recurrence: task.recurrence,
        project: task.project,
        source: 'recurrence',
      },
    });
  }
  return { task: completed, next };
}

export async function deleteTask(id: string) {
  return prisma.task.delete({ where: { id } });
}

/** Simple prioritization: overdue first, then high priority, then soonest due. */
export async function focusToday(limit = 5) {
  const now = new Date();
  const tasks = await prisma.task.findMany({
    where: { status: { in: ['pending', 'in_progress'] } },
    take: 200,
  });
  const weight = (t: (typeof tasks)[number]) => {
    let score = 0;
    if (t.dueAt && t.dueAt < now) score += 100;
    else if (t.dueAt && t.dueAt.getTime() - now.getTime() < 86_400_000) score += 50;
    score += t.priority === 'high' ? 30 : t.priority === 'medium' ? 15 : 5;
    if (t.status === 'in_progress') score += 10;
    return score;
  };
  return tasks.sort((a, b) => weight(b) - weight(a)).slice(0, limit);
}
