import { chatJson, isOllamaAvailable } from '../../ollama';
import { executeAgentTool } from '../tools';
import { webSearch } from '../webSearch';
import { retrieveMemories } from '../memory';
import { fallbackPlan } from '../planner';
import { getStatistics } from '../../tools';
import {
  agentRequestSchema,
  agentResponseSchema,
  type AgentId,
  type AgentRequest,
  type AgentRequestInput,
  type AgentResponse,
} from './types';
import { getAgentDefinition } from './registry';

/**
 * Specialist agent implementations. Each agent:
 *  - receives a validated AgentRequest,
 *  - may only use the tools listed for it in the registry,
 *  - returns a validated AgentResponse (status, result, sources, errors, actions).
 */

async function draftWriting(task: string, context: string): Promise<string> {
  if (await isOllamaAvailable()) {
    const raw = await chatJson(
      'You are the Writing Agent of JARVIS. Produce a polished, ready-to-use piece of writing for the request. Return JSON {"draft":"..."}. Match the requested tone and length; do not invent facts about the user beyond the context.',
      [{ role: 'user', content: `Request: ${task}\n\nContext:\n${context || '(none)'}` }]
    );
    if (raw && typeof raw.draft === 'string' && raw.draft.trim()) return raw.draft.trim();
  }
  const recipient = task.match(/(?:email|message|letter)\s+(?:to|for)\s+([\w .@-]+)/i)?.[1]?.trim();
  const topic = task.replace(/^(write|draft|compose|create)\s+(an?\s+)?/i, '').slice(0, 120);
  return [
    'Draft (offline template - the local model is unavailable):',
    recipient ? `To: ${recipient}` : null,
    `Subject: ${topic}`,
    '',
    'Hi [name],',
    '',
    `I'm reaching out regarding ${topic}. [One or two sentences of context.]`,
    '',
    '[What you offer / the ask.]',
    '',
    'Thanks for your time,',
    '[Your name]',
  ]
    .filter((line) => line !== null)
    .join('\n');
}

async function explainCode(task: string, code: string): Promise<string> {
  if (await isOllamaAvailable()) {
    const raw = await chatJson(
      'You are the Coding Agent of JARVIS. Explain, review or fix concisely with concrete reasoning. Return JSON {"answer":"..."}.',
      [{ role: 'user', content: `${task}\n\n${code ? `Relevant code:\n${code}` : ''}` }]
    );
    if (raw && typeof raw.answer === 'string' && raw.answer.trim()) return raw.answer.trim();
  }
  return code
    ? `The local model is offline, so I can only share the referenced code:\n${code.slice(0, 2000)}`
    : 'The local model is offline, so I cannot generate a detailed code explanation right now.';
}

async function runComputerAgent(task: string, allowedTools: Set<string>): Promise<AgentResponse> {
  const plan = fallbackPlan(task);
  const steps = plan.steps.filter((step) => allowedTools.has(step.tool)).slice(0, 3);
  if (steps.length === 0) {
    return agentResponseSchema.parse({
      agent: 'computer',
      status: 'skipped',
      result: 'I could not recognize an executable computer action in that request.',
    });
  }
  const outputs: string[] = [];
  const actions: string[] = [];
  for (const step of steps) {
    const outcome = await executeAgentTool(step.tool, step.args, {});
    if (!outcome.ok && outcome.needsApproval) {
      return agentResponseSchema.parse({
        agent: 'computer',
        status: 'error',
        result: outputs.join('\n'),
        errors: [`Approval required for ${step.tool} - approve it in the main conversation and retry.`],
        actionsPerformed: actions,
        remaining: step.description,
      });
    }
    outputs.push(`${outcome.ok ? '✓' : '✗'} ${step.description}: ${outcome.output.slice(0, 300)}`);
    actions.push(step.tool);
    if (!outcome.ok) break;
  }
  return agentResponseSchema.parse({
    agent: 'computer',
    status: outputs.every((o) => o.startsWith('✓')) ? 'ok' : 'error',
    result: outputs.join('\n'),
    actionsPerformed: actions,
  });
}

export async function runSpecialist(agentId: AgentId, rawRequest: AgentRequestInput): Promise<AgentResponse> {
  const request: AgentRequest = agentRequestSchema.parse(rawRequest);
  const definition = getAgentDefinition(agentId);

  try {
    switch (agentId) {
      case 'memory': {
        const memories = await retrieveMemories(request.task, { limit: 6 });
        const saved: string[] = [];
        const explicit = request.task.match(/\bremember (?:that )?(.{4,200})/i);
        if (explicit) {
          const key = explicit[1].toLowerCase().split(/\s+/).slice(0, 3).join('-').replace(/[^a-z0-9-]/g, '');
          const outcome = await executeAgentTool('memory_save', { key, value: explicit[1].slice(0, 500) });
          if (outcome.ok) saved.push(explicit[1].slice(0, 100));
        }
        return agentResponseSchema.parse({
          agent: 'memory',
          status: 'ok',
          result: [
            memories.length
              ? `Relevant memories:\n${memories.map((m) => `- ${m.key}: ${m.value}`).join('\n')}`
              : 'No relevant memories stored yet.',
            saved.length ? `Saved: ${saved.join('; ')}` : '',
          ]
            .filter(Boolean)
            .join('\n'),
          actionsPerformed: saved.map((s) => `Saved memory: ${s}`),
        });
      }

      case 'research': {
        const query = request.task.replace(/^(research|find|look up|compare|summari[sz]e)\s+/i, '').slice(0, 200);
        const search = await webSearch(query, 5);
        if (search.results.length === 0) {
          return agentResponseSchema.parse({
            agent: 'research',
            status: 'error',
            result: '',
            errors: [search.error || 'No search results.'],
          });
        }
        let summary = search.results
          .map((r, i) => `${i + 1}. ${r.title} - ${r.url}\n   ${r.snippet}`)
          .join('\n');
        if (await isOllamaAvailable()) {
          const raw = await chatJson(
            'Summarize these search results for the task in 3-5 sentences, then keep the source list. Return JSON {"summary":"..."}.',
            [{ role: 'user', content: `Task: ${request.task}\n\nResults:\n${summary.slice(0, 5000)}` }]
          );
          if (raw && typeof raw.summary === 'string' && raw.summary.trim()) {
            summary = `${raw.summary.trim()}\n\nSources:\n${summary}`;
          }
        }
        return agentResponseSchema.parse({
          agent: 'research',
          status: 'ok',
          result: summary.slice(0, 8000),
          sources: search.results.map((r) => ({ title: r.title.slice(0, 200), url: r.url.slice(0, 2000) })),
        });
      }

      case 'job': {
        const stats = await getStatistics();
        const list = await executeAgentTool('job_management', { action: 'list', args: { limit: 8 } });
        return agentResponseSchema.parse({
          agent: 'job',
          status: 'ok',
          result: [
            `Job pipeline: ${stats.total} total, ${stats.saved} saved, ${stats.applied} applied, ${stats.interview} interview(s), ${stats.offer} offer(s), ${stats.rejected} rejected, ${stats.pendingFollowUps} follow-up(s) due.`,
            list.ok ? `\nRecent jobs:\n${list.output}` : '',
          ]
            .join('')
            .slice(0, 8000),
          actionsPerformed: ['Read job statistics', 'Listed recent jobs'],
        });
      }

      case 'writing': {
        const draft = await draftWriting(request.task, request.context);
        return agentResponseSchema.parse({ agent: 'writing', status: 'ok', result: draft.slice(0, 8000) });
      }

      case 'coding': {
        const fileMatches = request.task.match(/[\w./-]+\.(js|jsx|ts|tsx|mjs|cjs|py|go|rs|json|md)/g) || [];
        const snippets: string[] = [];
        for (const file of [...new Set(fileMatches)].slice(0, 2)) {
          const outcome = await executeAgentTool('file_read', { path: file });
          if (outcome.ok) snippets.push(`--- ${file} ---\n${outcome.output.slice(0, 2500)}`);
        }
        const answer = await explainCode(request.task, snippets.join('\n\n'));
        return agentResponseSchema.parse({
          agent: 'coding',
          status: 'ok',
          result: `${answer}${snippets.length ? `\n\nFiles read:\n${snippets.join('\n\n')}` : ''}`.slice(0, 8000),
          actionsPerformed: snippets.length ? [`Read ${snippets.length} file(s)`] : [],
        });
      }

      case 'computer': {
        const allowed = new Set(definition?.tools || []);
        return runComputerAgent(request.task, allowed);
      }

      default:
        return agentResponseSchema.parse({ agent: agentId, status: 'skipped', result: 'Unknown agent.' });
    }
  } catch (err) {
    return agentResponseSchema.parse({
      agent: agentId,
      status: 'error',
      result: '',
      errors: [err instanceof Error ? err.message.slice(0, 300) : 'Agent failed.'],
    });
  }
}
