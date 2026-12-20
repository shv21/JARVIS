import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { processConversationInBackground } from '@/lib/agent/memory';

export const dynamic = 'force-dynamic';

const processSchema = z.object({
  messages: z
    .array(z.object({ role: z.string().max(20), content: z.string().max(12000) }))
    .min(1)
    .max(60),
});

/** Triggered by the client when a conversation goes idle (fire-and-forget). */
export async function POST(req: NextRequest) {
  try {
    const { messages } = processSchema.parse(await req.json());
    const result = await processConversationInBackground(messages);
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid payload.' } }, { status: 400 });
    }
    return NextResponse.json({ error: { code: 'PROCESS_ERROR', message: 'Memory processing failed.' } }, { status: 500 });
  }
}
