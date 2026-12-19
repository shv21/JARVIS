import { z } from 'zod';
import { prisma } from './db';
import { createJobSchema, jobStatusSchema, updateJobSchema } from './schemas';

/**
 * Tool registry: the assistant may only run these named tools with validated
 * arguments - never arbitrary database queries.
 */

export const toolArgsSchemas = {
  add_job: createJobSchema,
  list_jobs: z.object({
    status: jobStatusSchema.optional(),
    search: z.string().trim().max(120).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(10),
  }),
  update_job: z.object({ id: z.string().min(1) }).merge(updateJobSchema),
  delete_job: z.object({ id: z.string().min(1) }),
  get_job_statistics: z.object({}),
  get_pending_followups: z.object({ limit: z.coerce.number().int().min(1).max(50).default(10) }),
};

export type ToolName = keyof typeof toolArgsSchemas;

export const TOOL_DEFINITIONS: Array<{ name: ToolName; description: string; args: string }> = [
  { name: 'add_job', description: 'Create a job entry', args: 'title*, company*, location, employmentType, salaryMin, salaryMax, salaryCurrency, applicationUrl, status, default status saved' },
  { name: 'list_jobs', description: 'List stored jobs', args: 'status?, search?, limit?' },
  { name: 'update_job', description: 'Update one job by id', args: 'id*, any job fields, status' },
  { name: 'delete_job', description: 'Delete one job by id', args: 'id*' },
  { name: 'get_job_statistics', description: 'Counts by status plus follow-ups', args: 'none' },
  { name: 'get_pending_followups', description: 'Jobs whose follow-up date is due', args: 'limit?' },
];

export type JobSummary = {
  id: string;
  title: string;
  company: string;
  location: string | null;
  status: string;
  applicationUrl: string | null;
  followUpDate: string | null;
  dateAdded: string;
};

export function toJobSummary(job: {
  id: string;
  title: string;
  company: string;
  location: string | null;
  status: string;
  applicationUrl: string | null;
  followUpDate: Date | null;
  dateAdded: Date;
}): JobSummary {
  return {
    id: job.id,
    title: job.title,
    company: job.company,
    location: job.location,
    status: job.status,
    applicationUrl: job.applicationUrl,
    followUpDate: job.followUpDate ? job.followUpDate.toISOString() : null,
    dateAdded: job.dateAdded.toISOString(),
  };
}

export async function getStatistics() {
  const now = new Date();
  const [total, grouped, dueFollowUps] = await Promise.all([
    prisma.job.count(),
    prisma.job.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.job.count({
      where: { followUpDate: { lte: now }, status: { notIn: ['rejected', 'withdrawn'] } },
    }),
  ]);

  const counts: Record<string, number> = {};
  for (const g of grouped) counts[g.status] = g._count._all;

  const applied =
    (counts.applied || 0) + (counts.interview || 0) + (counts.offer || 0) + (counts.rejected || 0);

  return {
    total,
    saved: counts.saved || 0,
    applied,
    interview: counts.interview || 0,
    offer: counts.offer || 0,
    rejected: counts.rejected || 0,
    withdrawn: counts.withdrawn || 0,
    pendingFollowUps: dueFollowUps,
  };
}

/** Fuzzy match a company/title hint against stored jobs (used by voice commands). */
export async function findJobsByHint(hint: string) {
  const cleaned = String(hint || '').trim();
  if (!cleaned) return [];
  return prisma.job.findMany({
    where: {
      OR: [
        { company: { contains: cleaned } },
        { title: { contains: cleaned } },
        { company: { contains: cleaned.split(' ')[0] } },
      ],
    },
    orderBy: { dateAdded: 'desc' },
    take: 5,
  });
}

export type ToolResult = {
  ok: boolean;
  tool: string;
  data?: unknown;
  error?: string;
};

export async function executeTool(name: string, rawArgs: unknown): Promise<ToolResult> {
  if (!(name in toolArgsSchemas)) {
    return { ok: false, tool: name, error: `Unknown tool "${name}".` };
  }
  const toolName = name as ToolName;
  const parsed = toolArgsSchemas[toolName].safeParse(rawArgs ?? {});
  if (!parsed.success) {
    return {
      ok: false,
      tool: toolName,
      error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
    };
  }
  const args = parsed.data as Record<string, unknown>;

  try {
    switch (toolName) {
      case 'add_job': {
        const job = await prisma.job.create({ data: args as never });
        return { ok: true, tool: toolName, data: toJobSummary(job) };
      }
      case 'list_jobs': {
        const { status, search, limit } = args as { status?: string; search?: string; limit: number };
        const jobs = await prisma.job.findMany({
          where: {
            ...(status ? { status } : {}),
            ...(search
              ? { OR: [{ title: { contains: search } }, { company: { contains: search } }] }
              : {}),
          },
          orderBy: { dateAdded: 'desc' },
          take: limit,
        });
        return { ok: true, tool: toolName, data: jobs.map(toJobSummary) };
      }
      case 'update_job': {
        const { id, ...rest } = args as { id: string } & Record<string, unknown>;
        const job = await prisma.job.update({ where: { id }, data: rest as never });
        return { ok: true, tool: toolName, data: toJobSummary(job) };
      }
      case 'delete_job': {
        const { id } = args as { id: string };
        const job = await prisma.job.delete({ where: { id } });
        return { ok: true, tool: toolName, data: toJobSummary(job) };
      }
      case 'get_job_statistics': {
        return { ok: true, tool: toolName, data: await getStatistics() };
      }
      case 'get_pending_followups': {
        const { limit } = args as { limit: number };
        const jobs = await prisma.job.findMany({
          where: { followUpDate: { lte: new Date() }, status: { notIn: ['rejected', 'withdrawn'] } },
          orderBy: { followUpDate: 'asc' },
          take: limit,
        });
        return { ok: true, tool: toolName, data: jobs.map(toJobSummary) };
      }
      default:
        return { ok: false, tool: toolName, error: 'Unhandled tool.' };
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Database operation failed.';
    return { ok: false, tool: toolName, error: message };
  }
}
