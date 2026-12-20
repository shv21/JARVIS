import { chatJson, isOllamaAvailable } from '../../ollama';
import { looksLikeSecret, looksLikeSensitiveAttribute, saveMemory, type MemoryCategory, type MemoryLayer } from './store';

/**
 * Intelligent memory extraction: pull durable facts out of a conversation,
 * score their importance, filter secrets/sensitive attributes, and store them
 * with duplicate/contradiction handling.
 */

export type ExtractedMemory = {
  key: string;
  value: string;
  category: MemoryCategory;
  layer: MemoryLayer;
  importance: number;
  tags: string[];
  confidence: number;
};

const EXTRACT_SYSTEM = `You extract durable memories from a conversation for a personal assistant.
Return JSON only:
{"memories":[{"key":"short-stable-key","value":"the fact","category":"preference|project|decision|context|fact|event|general","layer":"semantic|episodic","importance":1-5,"tags":["..."],"confidence":0-1}]}

Rules:
- Only durable info: preferences, stable facts, decisions, project details, important events, corrections.
- Skip temporary chatter, questions, one-off numbers and anything already obvious.
- Never store passwords, API keys, tokens, bank/government IDs.
- Never infer sensitive attributes (religion, caste, health, politics, sexuality).
- Max 4 memories. Keys are lowercase-with-dashes, e.g. "preferred-language".
- If nothing is worth remembering return {"memories":[]}.`;

const VALID_CATEGORIES = new Set(['preference', 'project', 'decision', 'context', 'fact', 'event', 'general']);

function validateCandidates(raw: Record<string, unknown> | null): ExtractedMemory[] {
  const list = raw && Array.isArray(raw.memories) ? raw.memories : [];
  const out: ExtractedMemory[] = [];
  for (const item of list.slice(0, 4)) {
    const m = item as Record<string, unknown>;
    const key = String(m.key || '').trim().slice(0, 120);
    const value = String(m.value || '').trim().slice(0, 2000);
    if (!key || !value) continue;
    const category = VALID_CATEGORIES.has(String(m.category)) ? (String(m.category) as MemoryCategory) : 'general';
    const layer: MemoryLayer = m.layer === 'episodic' ? 'episodic' : 'semantic';
    const importance = Math.min(5, Math.max(1, Math.round(Number(m.importance) || 2)));
    const confidence = Math.min(1, Math.max(0, Number(m.confidence ?? 0.8)));
    const tags = Array.isArray(m.tags) ? m.tags.map((t) => String(t).slice(0, 30)).slice(0, 8) : [];
    out.push({ key, value, category, layer, importance, tags, confidence });
  }
  return out;
}

/** Deterministic extraction for explicit statements (used when the model is offline). */
export function deterministicExtract(text: string): ExtractedMemory[] {
  const out: ExtractedMemory[] = [];
  const push = (m: Partial<ExtractedMemory> & { key: string; value: string }) =>
    out.push({ category: 'general', layer: 'semantic', importance: 3, tags: [], confidence: 0.75, ...m });

  const remember = text.match(/\bremember (?:that )?(.{6,200})/i);
  if (remember) push({ key: `note-${remember[1].toLowerCase().split(/\s+/).slice(0, 3).join('-').replace(/[^a-z0-9-]/g, '')}`, value: remember[1].trim(), category: 'context', importance: 5 });

  const prefer = text.match(/\bi (?:really )?prefer (.{2,120})/i);
  if (prefer) push({ key: `preference-${prefer[1].toLowerCase().split(/\s+/)[0].replace(/[^a-z0-9]/g, '')}`, value: `Prefers ${prefer[1].trim()}`, category: 'preference', importance: 4 });

  const decided = text.match(/\bwe (?:decided|chose) (.{4,160})/i);
  if (decided) push({ key: `decision-${decided[1].toLowerCase().split(/\s+/).slice(0, 3).join('-').replace(/[^a-z0-9-]/g, '')}`, value: decided[1].trim(), category: 'decision', layer: 'episodic', importance: 4 });

  const myFact = text.match(/\bmy ([\w ]{2,40}) is ([\w .+#/-]{2,80})/i);
  if (myFact) push({ key: `my-${myFact[1].trim().toLowerCase().replace(/\s+/g, '-')}`, value: myFact[2].trim(), category: 'fact', importance: 3 });

  const project = text.match(/\bproject ([\w-]+) (?:uses|is built with) ([\w .+#/-]{2,80})/i);
  if (project) push({ key: `project-${project[1]}-stack`, value: `${project[1]} uses ${project[2].trim()}`, category: 'project', importance: 3 });

  return out;
}

export type ExtractionResult = {
  saved: Array<{ key: string; value: string; action: string }>;
  skipped: number;
  aiUsed: boolean;
};

export async function extractMemories(
  messages: Array<{ role: string; content: string }>,
  { source }: { source?: string } = {}
): Promise<ExtractionResult> {
  const conversationText = messages
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .map((m) => `${m.role}: ${m.content}`)
    .join('\n')
    .slice(-6000);
  if (!conversationText.trim()) return { saved: [], skipped: 0, aiUsed: false };

  const aiUp = await isOllamaAvailable();
  let candidates: ExtractedMemory[] = [];
  if (aiUp) {
    const raw = await chatJson(EXTRACT_SYSTEM, [{ role: 'user', content: conversationText }]);
    candidates = validateCandidates(raw);
  }
  if (candidates.length === 0) {
    candidates = deterministicExtract(conversationText);
  }

  const saved: ExtractionResult['saved'] = [];
  let skipped = 0;
  for (const candidate of candidates.slice(0, 4)) {
    if (looksLikeSecret(candidate.value) || looksLikeSensitiveAttribute(`${candidate.key} ${candidate.value}`)) {
      skipped += 1;
      continue;
    }
    try {
      const result = await saveMemory({ ...candidate, source });
      saved.push({ key: result.memory.key, value: result.memory.value, action: result.action });
    } catch {
      skipped += 1;
    }
  }
  return { saved, skipped, aiUsed: aiUp };
}
