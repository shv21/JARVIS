import { z } from 'zod';

/** Typed protocol for the V10 persistent task engine. */

export const planStepSchema = z.object({
  tool: z.string().trim().min(1).max(60),
  args: z.record(z.unknown()).optional().default({}),
  description: z.string().trim().max(200).optional(),
  dependsOn: z.array(z.coerce.number().int().min(0).max(50)).max(10).optional(),
});
export type PlanStepInput = z.infer<typeof planStepSchema>;

export const taskPlanSchema = z.object({
  goal: z.string().trim().min(1).max(500),
  steps: z.array(planStepSchema).min(1).max(12),
});
export type TaskPlanInput = z.infer<typeof taskPlanSchema>;

export const createTaskSchema = z
  .object({
    goal: z.string().trim().min(1).max(500).optional(),
    plan: taskPlanSchema.optional(),
    source: z.enum(['manual', 'assistant', 'voice']).optional().default('manual'),
  })
  .refine((value) => value.goal || value.plan, { message: 'Provide a goal or a plan.' });

export const taskActionSchema = z.object({
  action: z.enum(['run', 'pause', 'cancel', 'retry', 'approve']),
  stepIndex: z.coerce.number().int().min(0).max(50).optional(),
});

export type TaskReport = {
  taskId: string;
  status: string;
  progress: number;
  executed: number;
  failed: number;
  pendingApproval?: { stepIndex: number; tool: string; description: string };
};
