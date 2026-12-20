import { z } from 'zod';

/**
 * Typed protocol between the JARVIS orchestrator and specialist agents.
 * Every request and response crossing this boundary is validated.
 */

export const AGENT_IDS = ['research', 'coding', 'computer', 'job', 'writing', 'memory'] as const;
export type AgentId = (typeof AGENT_IDS)[number];

export const agentRequestSchema = z.object({
  task: z.string().trim().min(1).max(2000),
  context: z.string().max(6000).optional().default(''),
  outputFormat: z.enum(['text', 'markdown', 'json']).optional().default('markdown'),
  constraints: z.array(z.string().max(200)).max(10).optional().default([]),
  permissions: z.array(z.string().max(60)).max(20).optional().default([]),
});
export type AgentRequest = z.infer<typeof agentRequestSchema>;
export type AgentRequestInput = z.input<typeof agentRequestSchema>;

export const agentSourceSchema = z.object({
  title: z.string().max(200),
  url: z.string().max(2000),
});

export const agentResponseSchema = z.object({
  agent: z.enum(AGENT_IDS),
  status: z.enum(['ok', 'error', 'skipped']),
  result: z.string().max(8000).default(''),
  sources: z.array(agentSourceSchema).max(10).optional().default([]),
  errors: z.array(z.string().max(500)).max(10).optional().default([]),
  actionsPerformed: z.array(z.string().max(200)).max(20).optional().default([]),
  remaining: z.string().max(500).optional().default(''),
});
export type AgentResponse = z.infer<typeof agentResponseSchema>;
