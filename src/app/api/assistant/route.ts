import { NextRequest, NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { handleAssistantMessage, type PendingState } from '@/lib/assistant';
import { assistantRequestSchema } from '@/lib/schemas';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { messages, pending } = assistantRequestSchema.parse(body);

    const result = await handleAssistantMessage({
      messages,
      pending: (pending as PendingState) ?? null,
    });

    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof ZodError) {
      return NextResponse.json(
        { error: { code: 'VALIDATION_ERROR', message: 'Invalid assistant request.', details: err.issues } },
        { status: 400 }
      );
    }
    console.error('POST /api/assistant failed:', err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: { code: 'ASSISTANT_ERROR', message: 'JARVIS could not process that request.' } },
      { status: 500 }
    );
  }
}
