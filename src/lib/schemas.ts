import { z } from 'zod';

export const JOB_STATUSES = ['saved', 'applied', 'interview', 'offer', 'rejected', 'withdrawn'] as const;

export const jobStatusSchema = z.enum(JOB_STATUSES);
export type JobStatus = z.infer<typeof jobStatusSchema>;

const optionalText = (max: number) =>
  z.preprocess((v) => (v == null ? '' : String(v)).trim().slice(0, max), z.string().optional().default(''));

const optionalDate = z.preprocess(
  (v) => (v == null || v === '' ? null : v),
  z.coerce.date().nullable().optional()
);

const optionalMoney = z.preprocess(
  (v) => {
    if (v == null || v === '') return null;
    const n = Number(String(v).replace(/[^\d.]/g, ''));
    return Number.isFinite(n) ? Math.round(n) : null;
  },
  z.number().int().min(0).max(1_000_000_000).nullable().optional()
);

export const createJobSchema = z.object({
  title: z.string().trim().min(1, 'Job title is required').max(200),
  company: z.string().trim().min(1, 'Company is required').max(200),
  location: optionalText(200),
  employmentType: optionalText(80),
  salaryMin: optionalMoney,
  salaryMax: optionalMoney,
  salaryCurrency: optionalText(10),
  description: optionalText(20000),
  applicationUrl: optionalText(2000),
  status: jobStatusSchema.optional().default('saved'),
  applicationDate: optionalDate,
  followUpDate: optionalDate,
  notes: optionalText(5000),
});

export const updateJobSchema = createJobSchema.partial();

export type CreateJobInput = z.infer<typeof createJobSchema>;
export type UpdateJobInput = z.infer<typeof updateJobSchema>;

export const assistantRequestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().trim().min(1).max(4000),
      })
    )
    .min(1)
    .max(40),
  pending: z.any().optional().nullable(),
});
