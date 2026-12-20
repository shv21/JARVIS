import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getSetting, isAutoMemoryEnabled, listSettings, setSetting } from '@/lib/agent/memory';

export const dynamic = 'force-dynamic';

const PROACTIVE_SETTING_KEYS = [
  'proactive:enabled',
  'quietHours:enabled',
  'quietHours:start',
  'quietHours:end',
  'notifications:dailyLimit',
  'briefing:hour',
] as const;

export async function GET() {
  const [settings, autoMemoryEnabled] = await Promise.all([listSettings(), isAutoMemoryEnabled()]);
  const proactive: Record<string, string> = {};
  for (const key of PROACTIVE_SETTING_KEYS) {
    proactive[key] = await getSetting(
      key,
      key === 'quietHours:start'
        ? '22:00'
        : key === 'quietHours:end'
          ? '07:00'
          : key === 'notifications:dailyLimit'
            ? '25'
            : key === 'briefing:hour'
              ? '9'
              : 'true'
    );
  }
  return NextResponse.json({ settings, autoMemoryEnabled, proactive });
}

const patchSchema = z.object({
  autoMemoryEnabled: z.boolean().optional(),
  proactive: z
    .object({
      'proactive:enabled': z.enum(['true', 'false']).optional(),
      'quietHours:enabled': z.enum(['true', 'false']).optional(),
      'quietHours:start': z.string().regex(/^\d{1,2}:\d{2}$/).optional(),
      'quietHours:end': z.string().regex(/^\d{1,2}:\d{2}$/).optional(),
      'notifications:dailyLimit': z.string().regex(/^\d{1,4}$/).optional(),
      'briefing:hour': z.string().regex(/^\d{1,2}$/).optional(),
    })
    .optional(),
});

export async function PATCH(req: NextRequest) {
  try {
    const data = patchSchema.parse(await req.json());
    if (data.autoMemoryEnabled !== undefined) {
      await setSetting('autoMemoryEnabled', String(data.autoMemoryEnabled));
    }
    for (const [key, value] of Object.entries(data.proactive || {})) {
      if (value !== undefined) await setSetting(key, String(value));
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid settings.' } }, { status: 400 });
  }
}
