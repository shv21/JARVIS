import { prisma } from '../db';
import { getSetting } from '../agent/memory';

/**
 * Central notification system.
 * In-app notifications are always stored; quiet hours and the daily limit
 * only suppress *interruptions* (spoken/desktop), which the client derives
 * from the returned `interrupt` flag.
 */

export type NotifyInput = {
  title: string;
  body: string;
  priority?: 'low' | 'normal' | 'high';
  kind?: 'reminder' | 'task' | 'research' | 'monitor' | 'system' | 'briefing' | 'general';
  dedupeKey?: string;
};

export type NotifyResult = {
  created: boolean;
  reason?: string;
  notification?: { id: string; title: string; body: string; priority: string };
  interrupt?: boolean;
};

function minutesOfDay(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

function parseHm(value: string, fallback: number): number {
  const match = String(value || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return fallback;
  return Math.min(1439, Number(match[1]) * 60 + Number(match[2]));
}

export async function inQuietHours(now = new Date()): Promise<boolean> {
  const enabled = (await getSetting('quietHours:enabled', 'true')) === 'true';
  if (!enabled) return false;
  const start = parseHm(await getSetting('quietHours:start', '22:00'), 22 * 60);
  const end = parseHm(await getSetting('quietHours:end', '07:00'), 7 * 60);
  const current = minutesOfDay(now);
  return start <= end ? current >= start && current < end : current >= start || current < end;
}

export async function notify(input: NotifyInput): Promise<NotifyResult> {
  const proactiveEnabled = (await getSetting('proactive:enabled', 'true')) === 'true';
  if (!proactiveEnabled) return { created: false, reason: 'Proactive assistance is disabled.' };

  const priority = input.priority || 'normal';

  // Daily limit (high priority always passes).
  const limit = Number(await getSetting('notifications:dailyLimit', '25')) || 25;
  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);
  const todayCount = await prisma.notification.count({ where: { createdAt: { gte: dayStart } } });
  if (todayCount >= limit && priority !== 'high') {
    return { created: false, reason: 'Daily notification limit reached.' };
  }

  const interrupt = priority === 'high' || !(await inQuietHours());

  try {
    const notification = await prisma.notification.create({
      data: {
        title: input.title.slice(0, 200),
        body: input.body.slice(0, 2000),
        priority,
        kind: input.kind || 'general',
        dedupeKey: input.dedupeKey || null,
      },
    });
    return {
      created: true,
      interrupt,
      notification: { id: notification.id, title: notification.title, body: notification.body, priority: notification.priority },
    };
  } catch {
    // Unique dedupe key hit - already notified.
    return { created: false, reason: 'Already notified.' };
  }
}

export async function listNotifications({ unreadOnly = false, limit = 30 }: { unreadOnly?: boolean; limit?: number } = {}) {
  return prisma.notification.findMany({
    where: { dismissed: false, ...(unreadOnly ? { read: false } : {}) },
    orderBy: { createdAt: 'desc' },
    take: Math.min(100, limit),
  });
}

export async function markNotificationRead(id: string) {
  return prisma.notification.update({ where: { id }, data: { read: true } });
}

export async function markAllRead() {
  return prisma.notification.updateMany({ where: { read: false }, data: { read: true } });
}

export async function dismissNotification(id: string) {
  return prisma.notification.update({ where: { id }, data: { dismissed: true, read: true } });
}

export async function snoozeNotification(id: string, minutes = 30) {
  return prisma.notification.update({
    where: { id },
    data: { snoozedTo: new Date(Date.now() + Math.max(1, minutes) * 60_000), read: true },
  });
}

export async function deleteNotification(id: string) {
  return prisma.notification.delete({ where: { id } });
}
