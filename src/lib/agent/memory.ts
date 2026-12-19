import { prisma } from '../db';

/**
 * Long-term memory: small facts the user wants JARVIS to remember.
 * Credentials and secrets are refused - they belong in .env, never here.
 */

const SECRET_PATTERNS = [
  /(sk|pk|ghp|glpat|xoxb|api)[-_][A-Za-z0-9]{10,}/i,
  /(password|passwd|secret|api[-_ ]?key|access[-_ ]?token|bearer)\s*[:=]/i,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /(mongodb(\+srv)?|postgres(ql)?|mysql|redis):\/\/[^\s]+@/i,
];

export function looksLikeSecret(text: string): boolean {
  return SECRET_PATTERNS.some((re) => re.test(String(text || '')));
}

export type MemoryCategory = 'preference' | 'project' | 'decision' | 'context' | 'general';

export async function saveMemory({
  key,
  value,
  category = 'general',
  pinned = false,
}: {
  key: string;
  value: string;
  category?: MemoryCategory;
  pinned?: boolean;
}) {
  if (looksLikeSecret(value) || looksLikeSecret(key)) {
    throw new Error("I won't store credentials or secrets in memory - keep those in .env.");
  }
  return prisma.memory.upsert({
    where: { key },
    update: { value, category, pinned },
    create: { key, value, category, pinned },
  });
}

export async function listMemories(limit = 50) {
  return prisma.memory.findMany({
    orderBy: [{ pinned: 'desc' }, { updatedAt: 'desc' }],
    take: limit,
  });
}

export async function deleteMemory(id: string) {
  return prisma.memory.delete({ where: { id } });
}

export async function searchMemories(query: string) {
  const q = String(query || '').trim();
  if (!q) return listMemories(10);
  return prisma.memory.findMany({
    where: { OR: [{ key: { contains: q } }, { value: { contains: q } }] },
    orderBy: { updatedAt: 'desc' },
    take: 10,
  });
}

/** Compact context injected into planning prompts. */
export async function memoryContext(limit = 12): Promise<string> {
  try {
    const list = await listMemories(limit);
    if (list.length === 0) return '';
    return list.map((m) => `- ${m.key}: ${m.value.slice(0, 160)}`).join('\n');
  } catch {
    return '';
  }
}
