/**
 * Working memory: the current conversation context.
 * Keeps the recent, most relevant messages and summarizes the active task so
 * the model never receives more history than it needs.
 */

export type WorkingMessage = { role: 'user' | 'assistant'; content: string };

export type WorkingContext = {
  messages: WorkingMessage[];
  taskSummary: string | null;
  trimmedCount: number;
};

const PENDING_LABELS: Record<string, string> = {
  add_job: 'Adding a job (waiting for details/confirmation)',
  delete_job: 'Waiting for confirmation to delete a job',
  approve_action: 'Waiting for approval to run a tool',
};

export function buildWorkingContext(
  messages: WorkingMessage[],
  pending: unknown,
  { maxMessages = 8, maxChars = 4000 }: { maxMessages?: number; maxChars?: number } = {}
): WorkingContext {
  const recent = messages.slice(-maxMessages);
  const kept: WorkingMessage[] = [];
  let totalChars = 0;

  for (let i = recent.length - 1; i >= 0; i -= 1) {
    const message = recent[i];
    const cost = message.content.length;
    if (kept.length > 0 && totalChars + cost > maxChars) break;
    kept.unshift({ role: message.role, content: message.content.slice(0, maxChars) });
    totalChars += cost;
  }

  const pendingType =
    pending && typeof pending === 'object' && 'type' in pending
      ? String((pending as { type?: unknown }).type || '')
      : '';
  const taskSummary = pendingType ? PENDING_LABELS[pendingType] || `Pending action: ${pendingType}` : null;

  return { messages: kept, taskSummary, trimmedCount: messages.length - kept.length };
}
