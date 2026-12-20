import { prisma } from '../../db';

/**
 * Development memory: durable notes about projects (purpose, stack, commands,
 * decisions, issues) kept separate from personal memory.
 */

export type ProjectNoteCategory = 'purpose' | 'stack' | 'decision' | 'issue' | 'change' | 'command' | 'general';

export async function saveProjectNote({
  project,
  note,
  category = 'general',
}: {
  project: string;
  note: string;
  category?: ProjectNoteCategory;
}) {
  return prisma.projectMemory.create({
    data: { project: String(project).slice(0, 120), note: String(note).slice(0, 4000), category },
  });
}

export async function searchProjectNotes({ project, query, limit = 20 }: { project?: string; query?: string; limit?: number }) {
  const projectFilter = project ? { project: { contains: String(project) } } : {};
  const queryFilter = query ? { note: { contains: String(query) } } : {};
  return prisma.projectMemory.findMany({
    where: { ...projectFilter, ...queryFilter },
    orderBy: { createdAt: 'desc' },
    take: limit,
  });
}

/** Compact context for planning prompts on a given project. */
export async function projectMemoryContext(project: string, limit = 8): Promise<string> {
  try {
    const notes = await prisma.projectMemory.findMany({
      where: { project: { contains: project } },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    if (notes.length === 0) return '';
    return notes.map((n) => `- [${n.category}] ${n.note.slice(0, 200)}`).join('\n');
  } catch {
    return '';
  }
}
