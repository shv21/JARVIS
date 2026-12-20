import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { deleteReminder, dismissReminder, snoozeReminder } from '@/lib/proactive/reminders';

export const dynamic = 'force-dynamic';

const patchSchema = z.object({
  snoozeMinutes: z.coerce.number().int().min(1).max(10080).optional(),
  dismiss: z.boolean().optional(),
});

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const data = patchSchema.parse(await req.json());
    if (data.dismiss) return NextResponse.json({ reminder: await dismissReminder(id) });
    if (data.snoozeMinutes) return NextResponse.json({ reminder: await snoozeReminder(id, data.snoozeMinutes) });
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Nothing to do.' } }, { status: 400 });
  } catch {
    return NextResponse.json({ error: { code: 'DB_ERROR', message: 'Could not update the reminder.' } }, { status: 500 });
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await deleteReminder(id).catch(() => {});
  return NextResponse.json({ ok: true });
}
