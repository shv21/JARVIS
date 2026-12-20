import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { listAgentStatus, setAgentEnabled } from '@/lib/agent/agents/orchestrator';
import { AGENT_IDS } from '@/lib/agent/agents/types';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const agents = await listAgentStatus();
    return NextResponse.json({ agents });
  } catch (err) {
    console.error('GET /api/agents failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: { code: 'DB_ERROR', message: 'Could not load agents.' } }, { status: 500 });
  }
}

const patchSchema = z.object({ agent: z.enum(AGENT_IDS), enabled: z.boolean() });

export async function PATCH(req: NextRequest) {
  try {
    const { agent, enabled } = patchSchema.parse(await req.json());
    const disabled = await setAgentEnabled(agent, enabled);
    return NextResponse.json({ agent, enabled, disabled });
  } catch {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid agent setting.' } }, { status: 400 });
  }
}
