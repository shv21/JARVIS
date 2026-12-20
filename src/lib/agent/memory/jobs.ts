import crypto from 'node:crypto';
import { prisma } from '../../db';
import { extractMemories } from './extraction';
import { isAutoMemoryEnabled } from './settings';

/**
 * Background memory processing.
 * The client triggers this after a conversation goes idle; a unique
 * conversation hash makes it idempotent, the DB row tracks status/attempts,
 * and SQLite serializes writes so concurrent triggers can't corrupt memory.
 */

const MAX_ATTEMPTS = 3;

export function hashConversation(messages: Array<{ role: string; content: string }>): string {
  const canonical = messages
    .slice(-12)
    .map((m) => `${m.role}:${m.content.trim()}`)
    .join('\n');
  return crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 40);
}

export type BackgroundResult = {
  processed: boolean;
  skipped?: string;
  saved?: number;
  error?: string;
};

export async function processConversationInBackground(
  messages: Array<{ role: string; content: string }>
): Promise<BackgroundResult> {
  if (!(await isAutoMemoryEnabled())) {
    return { processed: false, skipped: 'Automatic memory extraction is disabled.' };
  }
  const conversational = messages.filter((m) => m.role === 'user' || m.role === 'assistant');
  if (conversational.length < 2) {
    return { processed: false, skipped: 'Not enough conversation to process.' };
  }

  const hash = hashConversation(conversational);

  // Claim the job - the unique hash prevents duplicate/concurrent processing.
  let jobId: string;
  try {
    const job = await prisma.memoryJob.create({ data: { conversationHash: hash } });
    jobId = job.id;
  } catch {
    const existing = await prisma.memoryJob.findUnique({ where: { conversationHash: hash } });
    if (!existing) return { processed: false, skipped: 'Could not claim the memory job.' };
    if (existing.status === 'done') return { processed: false, skipped: 'This conversation was already processed.' };
    if (existing.attempts >= MAX_ATTEMPTS) return { processed: false, skipped: 'Too many failed attempts for this conversation.' };
    await prisma.memoryJob.update({ where: { id: existing.id }, data: { attempts: { increment: 1 } } });
    jobId = existing.id;
  }

  try {
    const result = await extractMemories(conversational, { source: hash });
    await prisma.memoryJob.update({ where: { id: jobId }, data: { status: 'done', error: null } });
    return { processed: true, saved: result.saved.length };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Memory processing failed.';
    await prisma.memoryJob
      .update({ where: { id: jobId }, data: { status: 'failed', error: message.slice(0, 300) } })
      .catch(() => {});
    return { processed: false, error: message };
  }
}

export async function listMemoryJobs(limit = 20) {
  return prisma.memoryJob.findMany({ orderBy: { createdAt: 'desc' }, take: limit });
}
