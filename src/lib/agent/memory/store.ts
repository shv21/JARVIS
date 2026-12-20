import { prisma } from '../../db';

/**
 * Core memory store: validated CRUD with duplicate detection and
 * contradiction handling. Layered on the existing Memory table.
 */

const SECRET_PATTERNS = [
  /(sk|pk|ghp|glpat|xoxb|api)[-_][A-Za-z0-9]{10,}/i,
  /(password|passwd|secret|api[-_ ]?key|access[-_ ]?token|bearer)\s*[:=]/i,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /(mongodb(\+srv)?|postgres(ql)?|mysql|redis):\/\/[^\s]+@/i,
];

// Attributes JARVIS must never infer or store.
const SENSITIVE_ATTRIBUTE_RE =
  /\b(religion|caste|sexual orientation|political affiliation|health condition|disability|aadhaar|passport number|credit card)\b/i;

export function looksLikeSecret(text: string): boolean {
  return SECRET_PATTERNS.some((re) => re.test(String(text || '')));
}

export function looksLikeSensitiveAttribute(text: string): boolean {
  return SENSITIVE_ATTRIBUTE_RE.test(String(text || ''));
}

export type MemoryLayer = 'semantic' | 'episodic';
export type MemoryCategory =
  | 'preference'
  | 'project'
  | 'decision'
  | 'context'
  | 'fact'
  | 'event'
  | 'general';

export const MEMORY_CATEGORIES: MemoryCategory[] = [
  'preference',
  'project',
  'decision',
  'context',
  'fact',
  'event',
  'general',
];

export type SaveMemoryInput = {
  key: string;
  value: string;
  category?: MemoryCategory;
  layer?: MemoryLayer;
  importance?: number;
  tags?: string[];
  source?: string;
  confidence?: number;
  pinned?: boolean;
};

export type SaveMemoryResult = {
  memory: { id: string; key: string; value: string; category: string; layer: string; importance: number };
  action: 'created' | 'updated' | 'unchanged';
  conflict?: { previousValue: string; resolved: 'recency' | 'kept_existing' };
};

function clampImportance(value: number | undefined): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 2;
  return Math.min(5, Math.max(1, Math.round(n)));
}

function normalizeTags(tags: string[] | undefined): string {
  return (tags || []).map((t) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 10).join(',');
}

/**
 * Save a memory. Duplicates are merged, contradictions resolved by
 * confidence/importance (important existing facts are never silently replaced).
 */
export async function saveMemory(input: SaveMemoryInput): Promise<SaveMemoryResult> {
  const key = String(input.key || '').trim().slice(0, 120);
  const value = String(input.value || '').trim().slice(0, 4000);
  if (!key || !value) throw new Error('A memory needs both a key and a value.');
  if (looksLikeSecret(value) || looksLikeSecret(key)) {
    throw new Error("I won't store credentials or secrets in memory - keep those in .env.");
  }
  if (looksLikeSensitiveAttribute(`${key} ${value}`)) {
    throw new Error("I won't store sensitive personal attributes in memory.");
  }

  const category = input.category || 'general';
  const layer = input.layer || 'semantic';
  const importance = clampImportance(input.importance);
  const confidence = Math.min(1, Math.max(0, Number(input.confidence ?? 0.8)));
  const tags = normalizeTags(input.tags);

  const existing = await prisma.memory.findUnique({ where: { key } });

  if (!existing) {
    const memory = await prisma.memory.create({
      data: { key, value, category, layer, importance, tags, source: input.source || null, confidence, pinned: Boolean(input.pinned) },
    });
    return { memory, action: 'created' };
  }

  // Duplicate: same normalized value - keep the stronger metadata, no new row.
  if (existing.value.trim().toLowerCase() === value.trim().toLowerCase()) {
    const merged = await prisma.memory.update({
      where: { id: existing.id },
      data: {
        importance: Math.max(existing.importance, importance),
        confidence: Math.max(existing.confidence, confidence),
        pinned: existing.pinned || Boolean(input.pinned),
        tags: existing.tags ? existing.tags : tags,
      },
    });
    return { memory: merged, action: 'unchanged' };
  }

  // Contradiction: important, high-confidence existing facts are not overwritten.
  const incomingWins = confidence >= existing.confidence || importance > existing.importance;
  if (!incomingWins && existing.importance >= 4) {
    return { memory: existing, action: 'unchanged', conflict: { previousValue: existing.value, resolved: 'kept_existing' } };
  }

  const memory = await prisma.memory.update({
    where: { id: existing.id },
    data: {
      value,
      category,
      layer,
      importance: Math.max(existing.importance, importance),
      tags: tags || existing.tags,
      source: input.source || existing.source,
      confidence: Math.max(existing.confidence, confidence),
    },
  });
  return { memory, action: 'updated', conflict: { previousValue: existing.value, resolved: 'recency' } };
}

export type MemoryFilters = {
  layer?: MemoryLayer;
  category?: string;
  q?: string;
  includeSuperseded?: boolean;
  limit?: number;
};

export async function listMemories(filter: MemoryFilters = {}) {
  const { layer, category, q, includeSuperseded = false, limit = 100 } = filter;
  return prisma.memory.findMany({
    where: {
      ...(includeSuperseded ? {} : { superseded: false }),
      ...(layer ? { layer } : {}),
      ...(category && category !== 'all' ? { category } : {}),
      ...(q ? { OR: [{ key: { contains: q } }, { value: { contains: q } }, { tags: { contains: q.toLowerCase() } }] } : {}),
    },
    orderBy: [{ pinned: 'desc' }, { importance: 'desc' }, { updatedAt: 'desc' }],
    take: Math.min(500, Math.max(1, limit)),
  });
}

export async function deleteMemory(id: string) {
  return prisma.memory.delete({ where: { id } });
}

export async function updateMemory(id: string, patch: { value?: string; category?: string; importance?: number; pinned?: boolean }) {
  const data: Record<string, unknown> = {};
  if (patch.value !== undefined) {
    if (looksLikeSecret(patch.value)) throw new Error("I won't store credentials or secrets in memory.");
    data.value = String(patch.value).slice(0, 4000);
  }
  if (patch.category !== undefined) data.category = patch.category;
  if (patch.importance !== undefined) data.importance = clampImportance(patch.importance);
  if (patch.pinned !== undefined) data.pinned = Boolean(patch.pinned);
  if (Object.keys(data).length === 0) throw new Error('Nothing to update.');
  return prisma.memory.update({ where: { id }, data });
}

export async function deleteAllMemories() {
  return prisma.memory.deleteMany({});
}

export async function exportMemories() {
  const [memories, projectMemories] = await Promise.all([
    prisma.memory.findMany({ orderBy: { createdAt: 'asc' } }),
    prisma.projectMemory.findMany({ orderBy: { createdAt: 'asc' } }),
  ]);
  return { version: 1, exportedAt: new Date().toISOString(), memories, projectMemories };
}

export async function importMemories(payload: {
  memories?: Array<Record<string, unknown>>;
  projectMemories?: Array<Record<string, unknown>>;
}) {
  let importedMemories = 0;
  let importedProjects = 0;

  for (const raw of (payload.memories || []).slice(0, 1000)) {
    try {
      await saveMemory({
        key: String(raw.key || ''),
        value: String(raw.value || ''),
        category: (raw.category as MemoryCategory) || 'general',
        layer: raw.layer === 'episodic' ? 'episodic' : 'semantic',
        importance: Number(raw.importance) || 2,
        tags: String(raw.tags || '').split(',').filter(Boolean),
        pinned: Boolean(raw.pinned),
      });
      importedMemories += 1;
    } catch {
      // Skip invalid or sensitive entries silently; count only successes.
    }
  }

  for (const raw of (payload.projectMemories || []).slice(0, 1000)) {
    try {
      const project = String(raw.project || '').trim().slice(0, 120);
      const note = String(raw.note || '').trim().slice(0, 4000);
      if (!project || !note) continue;
      await prisma.projectMemory.create({
        data: { project, note, category: String(raw.category || 'general').slice(0, 40) },
      });
      importedProjects += 1;
    } catch {
      // ignore duplicates/invalid rows
    }
  }

  return { importedMemories, importedProjects };
}
