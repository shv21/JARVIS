import { prisma } from '../db';
import { getSetting } from '../agent/memory';
import { notify } from './notifications';
import { nextOccurrence } from './naturalTime';
import { computeNextRun, recordMonitorFailure, runMonitor } from './monitors';
import { generateBriefing } from './briefing';
import { recoverInterruptedTasks } from '../agent/taskEngine/runner';

/**
 * Persistent background scheduler.
 *
 * Runs inside the Next.js server process (started from instrumentation.ts),
 * not in the browser. Work is stored in the ScheduledRun table so it survives
 * restarts: pending rows simply run late after the server comes back.
 * If the server process is stopped, nothing runs - the app states this openly.
 */

const INTERVAL_MS = Number(process.env.JARVIS_SCHEDULER_INTERVAL_MS || 45000);
const MAX_ATTEMPTS = 3;
const RUN_TIMEOUT_MS = 120_000;

type SchedulerHandle = { timer: ReturnType<typeof setInterval> | null; running: boolean; lastTickAt: Date | null };
const globalForScheduler = globalThis as unknown as { __jarvisScheduler?: SchedulerHandle };

export function schedulerStatus() {
  const handle = globalForScheduler.__jarvisScheduler;
  return {
    running: Boolean(handle?.running),
    intervalMs: INTERVAL_MS,
    lastTickAt: handle?.lastTickAt ? handle.lastTickAt.toISOString() : null,
  };
}

export function startScheduler(): void {
  if (globalForScheduler.__jarvisScheduler?.running) return;
  globalForScheduler.__jarvisScheduler = { timer: null, running: true, lastTickAt: null };
  const loop = async () => {
    if (!globalForScheduler.__jarvisScheduler?.running) return;
    try {
      await tick();
      if (globalForScheduler.__jarvisScheduler) globalForScheduler.__jarvisScheduler.lastTickAt = new Date();
    } catch (err) {
      console.error('JARVIS scheduler tick failed:', err instanceof Error ? err.message : err);
    }
  };
  const timer = setInterval(loop, INTERVAL_MS);
  timer.unref?.();
  globalForScheduler.__jarvisScheduler.timer = timer;
  void loop(); // run once at startup (also recovers overdue rows)
}

export function stopScheduler(): void {
  const handle = globalForScheduler.__jarvisScheduler;
  if (!handle) return;
  handle.running = false;
  if (handle.timer) clearInterval(handle.timer);
  globalForScheduler.__jarvisScheduler = undefined;
}

/** Enqueue a run with minute-bucket duplicate prevention. */
export async function enqueueRun({
  kind,
  runAt = new Date(),
  payload = {},
  ruleId = null,
}: {
  kind: string;
  runAt?: Date;
  payload?: Record<string, unknown>;
  ruleId?: string | null;
}) {
  const bucketStart = new Date(runAt);
  bucketStart.setSeconds(0, 0);
  const bucketEnd = new Date(bucketStart.getTime() + 60_000);
  const existing = await prisma.scheduledRun.findFirst({
    where: {
      kind,
      ruleId,
      status: { in: ['pending', 'running'] },
      runAt: { gte: bucketStart, lt: bucketEnd },
    },
  });
  if (existing) return null;
  return prisma.scheduledRun.create({
    data: { kind, ruleId, runAt, payload: JSON.stringify(payload) },
  });
}

/** Enqueue monitor runs whose next schedule time has passed. */
export async function enqueueDueMonitors(now = new Date()): Promise<number> {
  const rules = await prisma.monitorRule.findMany({ where: { enabled: true } });
  let enqueued = 0;
  for (const rule of rules) {
    const next = computeNextRun(rule.schedule, rule.lastRunAt || rule.createdAt);
    if (next && next <= now) {
      const run = await enqueueRun({ kind: rule.type, runAt: now, ruleId: rule.id, payload: { ruleId: rule.id } });
      if (run) enqueued += 1;
    }
  }
  return enqueued;
}

/**
 * Proactive scan: fire due reminders, flag overdue tasks and job follow-ups,
 * generate the daily briefing. All notifications are deduplicated by key.
 */
export async function scanProactive(now = new Date()): Promise<{
  remindersFired: number;
  briefingGenerated: boolean;
}> {
  let remindersFired = 0;

  const dueReminders = await prisma.reminder.findMany({
    where: { status: 'pending', remindAt: { lte: now } },
    take: 20,
  });
  for (const reminder of dueReminders) {
    await notify({
      title: 'Reminder',
      body: reminder.message,
      kind: 'reminder',
      priority: 'normal',
      dedupeKey: `reminder:${reminder.id}:${reminder.remindAt.toISOString()}`,
    });
    if (reminder.recurrence) {
      await prisma.reminder.update({
        where: { id: reminder.id },
        data: { remindAt: nextOccurrence(reminder.remindAt, reminder.recurrence), firedAt: now },
      });
    } else {
      await prisma.reminder.update({ where: { id: reminder.id }, data: { status: 'fired', firedAt: now } });
    }
    remindersFired += 1;
  }

  const dayKey = now.toISOString().slice(0, 10);

  const overdueTasks = await prisma.task.findMany({
    where: { status: { in: ['pending', 'in_progress'] }, dueAt: { lt: now } },
    take: 10,
  });
  for (const task of overdueTasks) {
    await notify({
      title: 'Task overdue',
      body: task.title,
      kind: 'task',
      priority: task.priority === 'high' ? 'high' : 'normal',
      dedupeKey: `task-overdue:${task.id}:${dayKey}`,
    });
  }

  const followUps = await prisma.job.findMany({
    where: { followUpDate: { lte: now }, status: { notIn: ['rejected', 'withdrawn'] } },
    take: 10,
  });
  for (const job of followUps) {
    await notify({
      title: 'Follow up',
      body: `${job.title} at ${job.company} - follow-up is due.`,
      kind: 'monitor',
      dedupeKey: `followup:${job.id}:${dayKey}`,
    });
  }

  const briefingHour = Number(await getSetting('briefing:hour', '9')) || 9;
  const briefingToday = await prisma.briefing.findFirst({
    where: { createdAt: { gte: new Date(now.getFullYear(), now.getMonth(), now.getDate()) } },
  });
  let briefingGenerated = false;
  if (now.getHours() >= briefingHour && !briefingToday) {
    await generateBriefing();
    briefingGenerated = true;
  }

  const failedRuns = await prisma.scheduledRun.findMany({
    where: { status: 'failed' },
    orderBy: { runAt: 'desc' },
    take: 5,
  });
  for (const run of failedRuns) {
    await notify({
      title: 'Scheduled task failed',
      body: `${run.kind}${run.lastError ? `: ${run.lastError.slice(0, 120)}` : ''}`,
      kind: 'system',
      priority: 'high',
      dedupeKey: `run-failed:${run.id}`,
    });
  }

  return { remindersFired, briefingGenerated };
}

async function executeRun(run: { kind: string; ruleId: string | null }): Promise<string> {
  switch (run.kind) {
    case 'research':
    case 'project':
    case 'job_followups': {
      if (!run.ruleId) throw new Error('Monitor run without a rule id.');
      return runMonitor(run.ruleId);
    }
    case 'briefing': {
      const briefing = await generateBriefing();
      return briefing.content.slice(0, 500);
    }
    default:
      return `No handler for run kind "${run.kind}".`;
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Run timed out after ${ms / 1000}s.`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/** One scheduler pass: enqueue due monitors, scan proactively, process the queue. */
export async function tick({ limit = 5 }: { limit?: number } = {}) {
  await enqueueDueMonitors();
  await scanProactive();
  // Tasks interrupted by a restart go back to "paused" for the user to resume.
  await recoverInterruptedTasks().catch(() => {});

  const now = new Date();
  const due = await prisma.scheduledRun.findMany({
    where: { status: 'pending', runAt: { lte: now } },
    orderBy: { runAt: 'asc' },
    take: limit,
  });

  const results: Array<{ id: string; kind: string; status: string; error?: string }> = [];
  for (const run of due) {
    const claimed = await prisma.scheduledRun.updateMany({
      where: { id: run.id, status: 'pending' },
      data: { status: 'running', lockedAt: new Date(), attempts: { increment: 1 } },
    });
    if (claimed.count === 0) continue;

    try {
      const result = await withTimeout(executeRun(run), RUN_TIMEOUT_MS);
      await prisma.scheduledRun.update({
        where: { id: run.id },
        data: { status: 'done', result: String(result).slice(0, 1000), lastError: null },
      });
      results.push({ id: run.id, kind: run.kind, status: 'done' });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Run failed.';
      const attempts = run.attempts + 1;
      const willRetry = attempts < MAX_ATTEMPTS;
      await prisma.scheduledRun.update({
        where: { id: run.id },
        data: {
          status: willRetry ? 'pending' : 'failed',
          lastError: message.slice(0, 500),
          runAt: willRetry ? new Date(Date.now() + attempts * 60_000) : run.runAt,
        },
      });
      if (run.ruleId) await recordMonitorFailure(run.ruleId, message);
      results.push({ id: run.id, kind: run.kind, status: willRetry ? 'retry' : 'failed', error: message.slice(0, 200) });
    }
  }

  // Abandoned "running" rows (process died mid-run) become retryable.
  const staleCutoff = new Date(Date.now() - 10 * 60_000);
  await prisma.scheduledRun.updateMany({
    where: { status: 'running', lockedAt: { lt: staleCutoff } },
    data: { status: 'pending', lockedAt: null },
  });

  return { processed: results.length, results };
}

export async function schedulerOverview() {
  const [pending, running, failed, done, monitors, recent] = await Promise.all([
    prisma.scheduledRun.count({ where: { status: 'pending' } }),
    prisma.scheduledRun.count({ where: { status: 'running' } }),
    prisma.scheduledRun.count({ where: { status: 'failed' } }),
    prisma.scheduledRun.count({ where: { status: 'done' } }),
    prisma.monitorRule.count({ where: { enabled: true } }),
    prisma.scheduledRun.findMany({ orderBy: { createdAt: 'desc' }, take: 10 }),
  ]);
  return { ...schedulerStatus(), queue: { pending, running, failed, done }, activeMonitors: monitors, recentRuns: recent };
}
