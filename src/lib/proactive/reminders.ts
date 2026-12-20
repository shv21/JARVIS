import { prisma } from '../db';
import { parseNaturalTime } from './naturalTime';

/** Reminder engine: one-time and recurring reminders with snooze. */

export async function createReminder({
  message,
  when,
  recurrence,
  taskId,
}: {
  message: string;
  when: string;
  recurrence?: string | null;
  taskId?: string | null;
}) {
  const text = String(message || '').trim().slice(0, 500);
  if (!text) throw new Error('A reminder needs a message.');
  const parsed = parseNaturalTime(String(when || ''));
  if (!parsed) {
    throw new Error('I could not understand that time. Try "tomorrow 9am", "in 2 hours" or "every Monday".');
  }
  return prisma.reminder.create({
    data: {
      message: text,
      remindAt: parsed.at,
      recurrence: recurrence || parsed.recurrence,
      taskId: taskId || null,
    },
  });
}

export async function listReminders({ status = 'pending', limit = 30 }: { status?: string; limit?: number } = {}) {
  return prisma.reminder.findMany({
    where: status === 'all' ? {} : { status },
    orderBy: { remindAt: 'asc' },
    take: Math.min(100, limit),
  });
}

export async function snoozeReminder(id: string, minutes = 30) {
  const until = new Date(Date.now() + Math.max(1, minutes) * 60_000);
  return prisma.reminder.update({
    where: { id },
    data: { status: 'pending', remindAt: until, snoozedTo: until },
  });
}

export async function dismissReminder(id: string) {
  return prisma.reminder.update({ where: { id }, data: { status: 'dismissed' } });
}

export async function deleteReminder(id: string) {
  return prisma.reminder.delete({ where: { id } });
}

export async function reminderHistory(limit = 20) {
  return prisma.reminder.findMany({ where: { status: { not: 'pending' } }, orderBy: { firedAt: 'desc' }, take: limit });
}
