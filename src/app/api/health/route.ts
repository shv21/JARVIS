import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { isOllamaAvailable, ollamaConfig } from '@/lib/ollama';

export const dynamic = 'force-dynamic';

export async function GET() {
  let db = false;
  try {
    await prisma.job.count();
    db = true;
  } catch {
    db = false;
  }
  const ollama = await isOllamaAvailable();
  return NextResponse.json({
    ok: db,
    db,
    ollama: { available: ollama, ...ollamaConfig() },
    time: new Date().toISOString(),
  });
}
