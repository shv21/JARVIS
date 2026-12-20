import { prisma } from '../../db';
import { listMemories } from './store';

/**
 * Memory retrieval: lexical relevance (token overlap) + importance + recency.
 * Vector search is an extension point - see EmbeddingProvider below.
 */

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'you', 'your', 'what', 'which', 'how',
  'are', 'was', 'were', 'have', 'has', 'had', 'from', 'about', 'into', 'can', 'could',
  'should', 'would', 'please', 'tell', 'give', 'show', 'there', 'their', 'them', 'they',
  'will', 'just', 'like', 'want', 'need', 'know', 'remember', 'memory',
]);

export function tokenize(text: string): string[] {
  return String(text || '')
    .toLowerCase()
    .split(/[^a-z0-9+.#_-]+/)
    .filter((t) => t.length > 2 && !STOPWORDS.has(t));
}

/**
 * Extension point for vector search. Set OLLAMA_EMBED_MODEL to a local
 * embedding model to populate Memory.embedding; scoring falls back to lexical
 * matching when embeddings are absent.
 */
export type EmbeddingProvider = { embed: (text: string) => Promise<number[]> };
export const embeddingProvider: EmbeddingProvider | null = process.env.OLLAMA_EMBED_MODEL
  ? {
      embed: async (text: string) => {
        const res = await fetch(`${process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434'}/api/embeddings`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: process.env.OLLAMA_EMBED_MODEL, prompt: text }),
          signal: AbortSignal.timeout(8000),
        });
        const data = await res.json();
        return Array.isArray(data?.embedding) ? data.embedding : [];
      },
    }
  : null;

export async function retrieveMemories(query: string, { limit = 8 }: { limit?: number } = {}) {
  const rows = await prisma.memory.findMany({
    where: { superseded: false },
    orderBy: { updatedAt: 'desc' },
    take: 400,
  });

  const queryTokens = new Set(tokenize(query));
  const now = Date.now();

  const scored = rows.map((memory) => {
    const memoryTokens = new Set(tokenize(`${memory.key} ${memory.value} ${memory.tags}`));
    let overlap = 0;
    for (const token of queryTokens) {
      if (memoryTokens.has(token)) overlap += 1;
    }
    const ageDays = (now - memory.updatedAt.getTime()) / 86_400_000;
    const recency = Math.max(0, 3 - ageDays / 14);
    const score = overlap * 4 + memory.importance + (memory.pinned ? 5 : 0) + recency;
    return { memory, overlap, score };
  });

  const relevant = queryTokens.size > 0 ? scored.filter((s) => s.overlap > 0) : scored;
  relevant.sort((a, b) => b.score - a.score);
  return relevant.slice(0, limit).map((s) => s.memory);
}

/** Compact memory block injected into assistant prompts. */
export async function memoryContext(query?: string, limit = 8): Promise<string> {
  try {
    const memories = query
      ? await retrieveMemories(query, { limit })
      : (await listMemories({ limit })).slice(0, limit);
    if (memories.length === 0) return '';
    return memories.map((m) => `- [${m.category}/${m.layer}] ${m.key}: ${m.value.slice(0, 180)}`).join('\n');
  } catch {
    return '';
  }
}

/** Stable preferences used for personalization (evidence-based, user-correctable). */
export async function personalizationContext(limit = 6): Promise<string> {
  try {
    const prefs = await prisma.memory.findMany({
      where: { superseded: false, category: 'preference' },
      orderBy: [{ pinned: 'desc' }, { importance: 'desc' }, { updatedAt: 'desc' }],
      take: limit,
    });
    if (prefs.length === 0) return '';
    return prefs.map((p) => `- ${p.value}`).join('\n');
  } catch {
    return '';
  }
}
