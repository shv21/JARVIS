import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createReminder, listReminders } from '@/lib/proactive/reminders';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const items = await listReminders({ status: searchParams.get('status') || 'pending' });
  return NextResponse.json({ items });
}

const createSchema = z.object({
  message: z.string().trim().min(1).max(500),
  when: z.string().trim().min(1).max(200),
  recurrence: z.enum(['daily', 'weekly', 'weekdays', 'monthly']).nullable().optional(),
  taskId: z.string().trim().max(40).nullable().optional(),
});

export async function POST(req: NextRequest) {
  try {
    const data = createSchema.parse(await req.json());
    const reminder = await createReminder(data);
    return NextResponse.json({ reminder }, { status: 201 });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid reminder.', details: err.issues } }, { status: 400 });
    }
    return NextResponse.json({ error: { code: 'REMINDER_ERROR', message: err instanceof Error ? err.message : 'Could not create the reminder.' } }, { status: 400 });
  }
}
