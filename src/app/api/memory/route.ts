import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { deleteAllMemories, listMemories, saveMemory } from '@/lib/agent/memory';

export const dynamic = 'force-dynamic';

const saveSchema = z.object({
  key: z.string().trim().min(1).max(120),
  value: z.string().trim().min(1).max(4000),
  category: z.enum(['preference', 'project', 'decision', 'context', 'fact', 'event', 'general']).optional(),
  layer: z.enum(['semantic', 'episodic']).optional(),
  importance: z.coerce.number().int().min(1).max(5).optional(),
  tags: z.array(z.string().trim().max(30)).max(10).optional(),
  pinned: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const layerParam = searchParams.get('layer');
    const items = await listMemories({
      layer: layerParam === 'semantic' || layerParam === 'episodic' ? layerParam : undefined,
      category: searchParams.get('category') || undefined,
      q: searchParams.get('q') || undefined,
      limit: Number(searchParams.get('limit')) || 100,
    });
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
    const result = await saveMemory(data);
    return NextResponse.json(
      { memory: result.memory, action: result.action, conflict: result.conflict ?? null },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: { code: 'VALIDATION_ERROR', message: 'Invalid memory.', details: err.issues } },
        { status: 400 }
      );
    }
    const message = err instanceof Error ? err.message : 'Could not save memory.';
    const refused = /won't store/i.test(message);
    return NextResponse.json(
      { error: { code: refused ? 'REFUSED' : 'DB_ERROR', message } },
      { status: refused ? 422 : 500 }
    );
  }
}

/** Delete every memory (requires ?confirm=true). */
export async function DELETE(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  if (searchParams.get('confirm') !== 'true') {
    return NextResponse.json(
      { error: { code: 'CONFIRM_REQUIRED', message: 'Pass confirm=true to delete all memories.' } },
      { status: 400 }
    );
  }
  const result = await deleteAllMemories();
  return NextResponse.json({ deleted: result.count });
}
