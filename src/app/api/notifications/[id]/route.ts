import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  deleteNotification,
  dismissNotification,
  markNotificationRead,
  snoozeNotification,
} from '@/lib/proactive/notifications';

export const dynamic = 'force-dynamic';

const patchSchema = z.object({
  read: z.boolean().optional(),
  dismiss: z.boolean().optional(),
  snoozeMinutes: z.coerce.number().int().min(1).max(10080).optional(),
});

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const data = patchSchema.parse(await req.json());
    if (data.dismiss) return NextResponse.json({ notification: await dismissNotification(id) });
    if (data.snoozeMinutes) return NextResponse.json({ notification: await snoozeNotification(id, data.snoozeMinutes) });
    if (data.read) return NextResponse.json({ notification: await markNotificationRead(id) });
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Nothing to do.' } }, { status: 400 });
  } catch {
    return NextResponse.json({ error: { code: 'DB_ERROR', message: 'Could not update the notification.' } }, { status: 500 });
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await deleteNotification(id).catch(() => {});
  return NextResponse.json({ ok: true });
}
