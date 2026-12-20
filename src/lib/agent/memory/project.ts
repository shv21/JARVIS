import { prisma } from '../../db';

/**
 * Project memory: per-project structured context (purpose, stack, location,
 * commands, decisions, issues, progress) kept separate from personal memory.
 */

export async function upsertProjectMemory({
  project,
  field,
  note,
  category = 'general',
}: {
  project: string;
  field?: string | null;
  note: string;
  category?: string;
}) {
  const projectName = String(project || '').trim().slice(0, 120);
  const noteText = String(note || '').trim().slice(0, 4000);
  if (!projectName || !noteText) throw new Error('A project memory needs a project and a note.');
  const fieldName = field ? String(field).trim().slice(0, 60) : null;

  if (fieldName) {
    // Structured entry: one row per (project, field) - upsert keeps it current.
    return prisma.projectMemory.upsert({
      where: { project_field: { project: projectName, field: fieldName } },
      update: { note: noteText, category },
      create: { project: projectName, field: fieldName, note: noteText, category },
    });
  }
  return prisma.projectMemory.create({ data: { project: projectName, note: noteText, category } });
}

export async function listProjectMemories(project?: string) {
  return prisma.projectMemory.findMany({
    where: project ? { project: { contains: String(project) } } : {},
    orderBy: [{ project: 'asc' }, { createdAt: 'desc' }],
    take: 200,
  });
}

export async function deleteProjectMemory(id: string) {
  return prisma.projectMemory.delete({ where: { id } });
}

export async function projectProgressSummary(project: string): Promise<string> {
  const notes = await prisma.projectMemory.findMany({
    where: { project: { contains: project } },
    orderBy: { createdAt: 'desc' },
    take: 10,
  });
  if (notes.length === 0) return '';
  return notes.map((n) => `- ${n.field ? `${n.field}: ` : ''}${n.note.slice(0, 200)}`).join('\n');
}
