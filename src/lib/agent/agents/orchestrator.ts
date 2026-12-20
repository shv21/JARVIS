import crypto from 'node:crypto';
import { prisma } from '../../db';
import { getSetting, setSetting } from '../memory';
import { AGENT_DEFINITIONS } from './registry';
import { runSpecialist } from './specialists';
import { agentResponseSchema, type AgentId, type AgentResponse } from './types';

/**
 * JARVIS orchestrator: decides which specialist agents a request needs,
 * coordinates them (memory first, the rest in parallel), aggregates the
 * results and persists the run history.
 */

const MAX_AGENTS = 3;
const AGENT_TIMEOUT_MS = 60_000;
const DISABLED_SETTING = 'agents:disabled';

const AGENT_LABELS: Record<AgentId, string> = {
  research: '🔎 Research Agent',
  coding: '🧑‍💻 Coding Agent',
  computer: '🖥️ Computer Agent',
  job: '💼 Job Agent',
  writing: '✍️ Writing Agent',
  memory: '🧠 Memory Agent',
};

const EXPLICIT_RE = (id: AgentId) => new RegExp(`\\b${id}\\s+agent\\b`, 'i');

export async function getDisabledAgents(): Promise<AgentId[]> {
  const raw = await getSetting(DISABLED_SETTING, '[]');
  try {
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list.filter((id): id is AgentId => AGENT_DEFINITIONS.some((d) => d.id === id)) : [];
  } catch {
    return [];
  }
}

export async function setAgentEnabled(agent: AgentId, enabled: boolean): Promise<AgentId[]> {
  const disabled = new Set(await getDisabledAgents());
  if (enabled) disabled.delete(agent);
  else disabled.add(agent);
  const next = [...disabled];
  await setSetting(DISABLED_SETTING, JSON.stringify(next));
  return next;
}

/** Which agents are relevant to this request (explicit mentions win). */
export function selectAgents(text: string): AgentId[] {
  const explicit = AGENT_DEFINITIONS.filter((d) => EXPLICIT_RE(d.id).test(text)).map((d) => d.id);
  if (explicit.length > 0) return [...new Set(explicit)].slice(0, MAX_AGENTS);
  const matched = AGENT_DEFINITIONS.filter((d) => d.triggers.some((re) => re.test(text))).map((d) => d.id);
  return [...new Set(matched)].slice(0, MAX_AGENTS);
}

function withTimeout(promise: Promise<AgentResponse>, ms: number, agent: AgentId): Promise<AgentResponse> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(agentResponseSchema.parse({ agent, status: 'error', errors: [`Agent timed out after ${ms / 1000}s.`] }));
    }, ms);
    promise
      .then((value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      })
      .catch((err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(agentResponseSchema.parse({ agent, status: 'error', errors: [String(err).slice(0, 300)] }));
      });
  });
}

function synthesizeReply(responses: AgentResponse[]): string {
  const sections = responses
    .map((r) => {
      const label = AGENT_LABELS[r.agent] || r.agent;
      const body = r.result || (r.errors.length ? `Could not complete: ${r.errors.join('; ')}` : 'No result.');
      const sources = r.sources?.length
        ? `\n\nSources: ${r.sources.map((s) => `${s.title} (${s.url})`).join(' · ')}`
        : '';
      return `**${label}**\n${body}${sources}`;
    })
    .join('\n\n');
  const okCount = responses.filter((r) => r.status === 'ok').length;
  const failed = responses.length - okCount;
  const intro =
    responses.length > 1
      ? `I coordinated ${responses.length} agents for this (${okCount} succeeded).`
      : 'Here is what I found.';
  return `${intro}\n\n${sections}${failed > 0 ? `\n\n_${failed} agent(s) reported issues - details above._` : ''}`.slice(0, 9000);
}

export type OrchestrationResult = {
  reply: string;
  agents: AgentResponse[];
  ranAgents: AgentId[];
  durationMs: number;
};

/**
 * Runs a multi-agent orchestration when the request spans ≥2 specialists
 * (or explicitly names one). Returns null when the normal single-agent
 * planner should handle the request instead.
 */
export async function orchestrate(text: string): Promise<OrchestrationResult | null> {
  const selected = selectAgents(text);
  const disabled = await getDisabledAgents();
  const active = selected.filter((id) => !disabled.includes(id));

  const explicitNamed = AGENT_DEFINITIONS.some((d) => EXPLICIT_RE(d.id).test(text));
  if (active.length === 0) return null;
  if (active.length === 1 && !explicitNamed) return null;

  const orchestrationId = crypto.randomUUID().slice(0, 12);
  const startedAt = Date.now();

  // Memory first: its context informs the other agents.
  let memoryResponse: AgentResponse | null = null;
  if (active.includes('memory')) {
    memoryResponse = await withTimeout(runSpecialist('memory', { task: text }), AGENT_TIMEOUT_MS, 'memory');
  }

  const others = active.filter((id) => id !== 'memory');
  const parallel = await Promise.all(
    others.map((id) =>
      withTimeout(runSpecialist(id, { task: text, context: memoryResponse?.result || '' }), AGENT_TIMEOUT_MS, id)
    )
  );

  const responses = [...(memoryResponse ? [memoryResponse] : []), ...parallel];
  const durationMs = Date.now() - startedAt;

  await prisma.agentRun
    .createMany({
      data: responses.map((r) => ({
        orchestrationId,
        agent: r.agent,
        task: text.slice(0, 300),
        status: r.status,
        resultSummary: r.result.replace(/\s+/g, ' ').slice(0, 300),
        error: r.errors.join('; ').slice(0, 300),
        durationMs,
      })),
    })
    .catch(() => {});

  return { reply: synthesizeReply(responses), agents: responses, ranAgents: active, durationMs };
}

export async function listAgentStatus() {
  const [disabled, recent] = await Promise.all([
    getDisabledAgents(),
    prisma.agentRun.findMany({ orderBy: { createdAt: 'desc' }, take: 60 }),
  ]);
  return AGENT_DEFINITIONS.map((definition) => ({
    id: definition.id,
    name: definition.name,
    description: definition.description,
    enabled: !disabled.includes(definition.id),
    recentRuns: recent.filter((r) => r.agent === definition.id).slice(0, 5),
  }));
}
