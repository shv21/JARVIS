import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { deleteMemory, updateMemory } from '@/lib/agent/memory';

export const dynamic = 'force-dynamic';

const patchSchema = z.object({
  value: z.string().trim().min(1).max(4000).optional(),
  category: z.enum(['preference', 'project', 'decision', 'context', 'fact', 'event', 'general']).optional(),
  importance: z.coerce.number().int().min(1).max(5).optional(),
  pinned: z.boolean().optional(),
});

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const data = patchSchema.parse(await req.json());
    const memory = await updateMemory(id, data);
    return NextResponse.json({ memory });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: { code: 'VALIDATION_ERROR', message: 'Invalid update.', details: err.issues } },
        { status: 400 }
      );
    }
    const message = err instanceof Error ? err.message : 'Could not update that memory.';
    const refused = /won't store/i.test(message);
    return NextResponse.json({ error: { code: refused ? 'REFUSED' : 'DB_ERROR', message } }, { status: refused ? 422 : 500 });
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    await deleteMemory(id);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { error: { code: 'DB_ERROR', message: 'Could not delete that memory.' } },
      { status: 500 }
    );
  }
}
