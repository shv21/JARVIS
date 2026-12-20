import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { schedulerOverview, tick } from '@/lib/proactive/scheduler';

export const dynamic = 'force-dynamic';

/** Dashboard + diagnostics for the proactive engine. */
export async function GET() {
  try {
    const [overview, tasks, reminders, notifications, monitors, briefing] = await Promise.all([
      schedulerOverview(),
      prisma.task.findMany({ orderBy: [{ status: 'asc' }, { dueAt: 'asc' }], take: 100 }),
      prisma.reminder.findMany({ where: { status: 'pending' }, orderBy: { remindAt: 'asc' }, take: 50 }),
      prisma.notification.findMany({ where: { dismissed: false }, orderBy: { createdAt: 'desc' }, take: 30 }),
      prisma.monitorRule.findMany({ orderBy: { createdAt: 'desc' }, take: 30 }),
      prisma.briefing.findFirst({ orderBy: { createdAt: 'desc' } }),
    ]);
    return NextResponse.json({ overview, tasks, reminders, notifications, monitors, briefing });
  } catch (err) {
    console.error('GET /api/proactive failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: { code: 'DB_ERROR', message: 'Could not load proactive state.' } }, { status: 500 });
  }
}

/** Force one scheduler pass (used by tests and the dashboard 'Scan now' button). */
export async function POST() {
  try {
    const result = await tick();
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json({ error: { code: 'TICK_ERROR', message: err instanceof Error ? err.message : 'Scan failed.' } }, { status: 500 });
  }
}
