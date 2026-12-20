import { listMemories } from './memory/store';

/**
 * Memory facade - the public surface used across the app.
 * Layered implementation lives in ./memory/ (working, episodic, semantic, project).
 */

export {
  looksLikeSecret,
  looksLikeSensitiveAttribute,
  saveMemory,
  listMemories,
  deleteMemory,
  updateMemory,
  deleteAllMemories,
  exportMemories,
  importMemories,
  type MemoryCategory,
  type MemoryLayer,
} from './memory/store';

export { memoryContext, retrieveMemories, personalizationContext } from './memory/retrieval';
export { buildWorkingContext } from './memory/working';
export { isAutoMemoryEnabled, getSetting, setSetting, listSettings } from './memory/settings';
export {
  upsertProjectMemory,
  listProjectMemories,
  deleteProjectMemory,
  projectProgressSummary,
} from './memory/project';
export { extractMemories } from './memory/extraction';
export { processConversationInBackground, hashConversation, listMemoryJobs } from './memory/jobs';

/** Legacy helper kept for existing callers. */
export async function searchMemories(query: string) {
  return listMemories({ q: String(query || '').trim(), limit: 10 });
}
