import { prisma } from '../db';
import { notify } from './notifications';
import { focusToday } from './tasks';

/** Builds a concise, actionable daily briefing from real stored state. */

export async function generateBriefing(): Promise<{ content: string; id: string }> {
  const now = new Date();
  const dayStart = new Date(now);
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(dayStart);
  dayEnd.setDate(dayEnd.getDate() + 1);
  const in24h = new Date(now.getTime() + 24 * 3600 * 1000);

  const [overdue, dueToday, focus, reminders, followUps, monitors, failedRuns, unread] = await Promise.all([
    prisma.task.findMany({
      where: { status: { in: ['pending', 'in_progress'] }, dueAt: { lt: now } },
      orderBy: { dueAt: 'asc' },
      take: 5,
    }),
    prisma.task.findMany({
      where: { status: { in: ['pending', 'in_progress'] }, dueAt: { gte: dayStart, lt: dayEnd } },
      orderBy: { dueAt: 'asc' },
      take: 5,
    }),
    focusToday(3),
    prisma.reminder.findMany({
      where: { status: 'pending', remindAt: { lt: in24h } },
      orderBy: { remindAt: 'asc' },
      take: 5,
    }),
    prisma.job.findMany({
      where: { followUpDate: { lte: now }, status: { notIn: ['rejected', 'withdrawn'] } },
      take: 5,
    }),
    prisma.monitorRule.findMany({ where: { enabled: true }, take: 6 }),
    prisma.scheduledRun.findMany({ where: { status: 'failed' }, orderBy: { runAt: 'desc' }, take: 3 }),
    prisma.notification.count({ where: { read: false, dismissed: false } }),
  ]);

  const lines: string[] = [];
  const greeting = now.getHours() < 12 ? 'Good morning' : now.getHours() < 17 ? 'Good afternoon' : 'Good evening';
  lines.push(`${greeting} - briefing for ${now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })}.`);
  lines.push('');

  if (focus.length > 0) {
    lines.push('Focus first:');
    for (const task of focus) {
      const marker = task.priority === 'high' ? '🔴' : task.priority === 'medium' ? '🟡' : '⚪';
      lines.push(`  ${marker} ${task.title}${task.dueAt ? ` (due ${task.dueAt.toLocaleDateString()})` : ''}`);
    }
    lines.push('');
  }
  if (overdue.length > 0) {
    lines.push(`Overdue (${overdue.length}):`);
    overdue.forEach((t) => lines.push(`  - ${t.title}`));
    lines.push('');
  }
  if (dueToday.length > 0) {
    lines.push(`Due today (${dueToday.length}):`);
    dueToday.forEach((t) => lines.push(`  - ${t.title}`));
    lines.push('');
  }
  if (reminders.length > 0) {
    lines.push('Reminders in the next 24h:');
    reminders.forEach((r) => lines.push(`  - ${r.remindAt.toLocaleString()}: ${r.message}`));
    lines.push('');
  }
  if (followUps.length > 0) {
    lines.push('Job follow-ups due:');
    followUps.forEach((j) => lines.push(`  - ${j.title} at ${j.company}`));
    lines.push('');
  }
  if (monitors.length > 0) {
    lines.push(`Monitoring ${monitors.length} rule(s): ${monitors.map((m) => m.name).join(', ')}.`);
    lines.push('');
  }
  if (failedRuns.length > 0) {
    lines.push(`⚠ ${failedRuns.length} scheduled task(s) failed recently.`);
    lines.push('');
  }
  if (unread > 0) lines.push(`${unread} unread notification(s).`);

  if (lines.filter((l) => l.trim()).length <= 1) {
    lines.push('Nothing urgent today - a good day to make progress on your projects.');
  }

  const content = lines.join('\n').trim().slice(0, 4000);
  const briefing = await prisma.briefing.create({ data: { content } });
  await notify({
    title: 'Daily briefing',
    body: lines.slice(1, 7).join(' ').replace(/\s+/g, ' ').slice(0, 300),
    kind: 'briefing',
    priority: 'low',
    dedupeKey: `briefing:${now.toISOString().slice(0, 10)}:${now.getHours()}`,
  });
  return { content, id: briefing.id };
}

export async function latestBriefing() {
  return prisma.briefing.findFirst({ orderBy: { createdAt: 'desc' } });
}
