import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { listMemories, saveMemory } from '@/lib/agent/memory';

export const dynamic = 'force-dynamic';

const saveSchema = z.object({
  key: z.string().trim().min(1).max(100),
  value: z.string().trim().min(1).max(2000),
  category: z.enum(['preference', 'project', 'decision', 'context', 'general']).optional(),
  pinned: z.boolean().optional(),
});

export async function GET() {
  try {
    const items = await listMemories();
    return NextResponse.json({ items });
  } catch (err) {
    console.error('GET /api/memory failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: { code: 'DB_ERROR', message: 'Could not load memory.' } }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const data = saveSchema.parse(body);
    const memory = await saveMemory({ ...data, category: data.category });
    return NextResponse.json({ memory }, { status: 201 });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: { code: 'VALIDATION_ERROR', message: 'Invalid memory.', details: err.issues } },
        { status: 400 }
      );
    }
    const message = err instanceof Error ? err.message : 'Could not save memory.';
    const isRefusal = /won't store credentials/i.test(message);
    return NextResponse.json(
      { error: { code: isRefusal ? 'REFUSED_SECRET' : 'DB_ERROR', message } },
      { status: isRefusal ? 422 : 500 }
    );
  }
}
