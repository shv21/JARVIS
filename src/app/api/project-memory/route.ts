import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { listProjectMemories, upsertProjectMemory } from '@/lib/agent/memory';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const items = await listProjectMemories(searchParams.get('project') || undefined);
  return NextResponse.json({ items });
}

const saveSchema = z.object({
  project: z.string().trim().min(1).max(120),
  field: z.string().trim().max(60).optional().nullable(),
  note: z.string().trim().min(1).max(4000),
  category: z.string().trim().max(40).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const data = saveSchema.parse(await req.json());
    const memory = await upsertProjectMemory(data);
    return NextResponse.json({ memory }, { status: 201 });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid project memory.', details: err.issues } }, { status: 400 });
    }
    return NextResponse.json({ error: { code: 'DB_ERROR', message: 'Could not save project memory.' } }, { status: 500 });
  }
}
