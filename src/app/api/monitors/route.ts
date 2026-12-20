import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createMonitor, listMonitors } from '@/lib/proactive/monitors';

export const dynamic = 'force-dynamic';

export async function GET() {
  const items = await listMonitors();
  return NextResponse.json({ items });
}

const createSchema = z.object({
  type: z.enum(['research', 'project', 'job_followups']),
  name: z.string().trim().min(1).max(120),
  config: z.record(z.unknown()).optional(),
  schedule: z.string().trim().max(40).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const data = createSchema.parse(await req.json());
    const monitor = await createMonitor(data);
    return NextResponse.json({ monitor }, { status: 201 });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid monitor.', details: err.issues } }, { status: 400 });
    }
    return NextResponse.json({ error: { code: 'MONITOR_ERROR', message: err instanceof Error ? err.message : 'Could not create the monitor.' } }, { status: 400 });
  }
}
