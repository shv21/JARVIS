import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { isAutoMemoryEnabled, listSettings, setSetting } from '@/lib/agent/memory';

export const dynamic = 'force-dynamic';

export async function GET() {
  const [settings, autoMemoryEnabled] = await Promise.all([listSettings(), isAutoMemoryEnabled()]);
  return NextResponse.json({ settings, autoMemoryEnabled });
}

const patchSchema = z.object({ autoMemoryEnabled: z.boolean() });

export async function PATCH(req: NextRequest) {
  try {
    const { autoMemoryEnabled } = patchSchema.parse(await req.json());
    await setSetting('autoMemoryEnabled', String(autoMemoryEnabled));
    return NextResponse.json({ autoMemoryEnabled });
  } catch {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid settings.' } }, { status: 400 });
  }
}
