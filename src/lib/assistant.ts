import { chatJson, isOllamaAvailable, type ChatMessage } from './ollama';
import {
  extractJobSlotsFromText,
  fallbackClassify,
  isAffirmative,
  isNegative,
  isSkip,
} from './fallbackParser';
import { executeTool, findJobsByHint, getStatistics, toJobSummary } from './tools';
import { JOB_STATUSES, type JobStatus } from './schemas';
import { chatAnswer, createPlan, type Plan } from './agent/planner';
import { runPlan, type PlanRun, type StepResult } from './agent/runtime';
import { workspaceRoot } from './agent/workspace';
import { buildWorkingContext, saveMemory } from './agent/memory';
import { orchestrate } from './agent/agents/orchestrator';

/**
 * Conversation orchestrator for JARVIS.
 *
 * The add-job conversation is a slot-filling state machine owned by the server;
 * the local model only extracts fields / classifies intent as strict JSON.
 * Everything it returns is validated, and tools are executed by the registry -
 * the model never touches the database directly.
 */

export type AddJobSlots = {
  title?: string;
  company?: string;
  location?: string;
  applicationUrl?: string;
  salaryMin?: number;
  salaryMax?: number;
  salaryCurrency?: string;
  employmentType?: string;
};

export type PendingState =
  | {
      type: 'add_job';
      stage: 'collect' | 'confirm';
      slots: AddJobSlots;
      asked: string[];
    }
  | { type: 'delete_job'; jobId: string; title: string; company: string }
  | {
      type: 'approve_action';
      plan: Plan;
      results: StepResult[];
      index: number;
      tool: string;
      description: string;
    }
  | null;

export type AssistantReply = {
  reply: string;
  pending: PendingState;
  refreshJobs?: boolean;
  jobs?: ReturnType<typeof toJobSummary>[];
  steps?: StepResult[];
  aiUsed: boolean;
};

const OPTIONAL_SLOTS = ['location', 'applicationUrl', 'salary'] as const;

/**
 * Instant, natural small-talk replies - no model round trip.
 * Deterministic rotation keeps them from being repetitive.
 */
function handleSmallTalk(text: string): AssistantReply | null {
  const raw = text.trim().toLowerCase();
  const pick = (options: string[]) => options[Math.abs(hashString(raw)) % options.length];

  if (/^(hi+|hello+|hey|yo|hola|namaste)\b/.test(raw)) {
    return {
      reply: pick(['Hey! Good to see you. What can I help you with?', 'Hello! Ready when you are.', 'Hi there! What are we working on?']),
      pending: null,
      aiUsed: false,
    };
  }
  if (/good (morning|afternoon|evening)/.test(raw)) {
    const part = raw.includes('morning') ? 'morning' : raw.includes('afternoon') ? 'afternoon' : 'evening';
    return {
      reply: pick([`Good ${part}! Want to add a job or pick up a project?`, `Good ${part} - what's on your mind?`]),
      pending: null,
      aiUsed: false,
    };
  }
  if (/how are you|how's it going/.test(raw)) {
    return { reply: 'Running smoothly, thanks for asking. What can I do for you?', pending: null, aiUsed: false };
  }
  if (/^(thanks|thank you|thx)\b/.test(raw)) {
    return { reply: 'Anytime. Anything else?', pending: null, aiUsed: false };
  }
  if (/^(bye|goodbye|good night|see you)/.test(raw)) {
    return { reply: 'See you soon - I\u2019ll keep everything saved.', pending: null, aiUsed: false };
  }
  if (/\bwho are you\b|\bwhat can you do\b|\byour name\b/.test(raw)) {
    return {
      reply: `I'm JARVIS, your personal AI assistant. I can manage job applications, remember things for you, search the web, browse sites, run code, control your desktop and work with files in ${workspaceRoot()}.`,
      pending: null,
      aiUsed: false,
    };
  }
  return null;
}

function hashString(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) hash = (hash * 31 + value.charCodeAt(i)) | 0;
  return hash;
}

/** Introductions are acknowledged and stored in memory immediately. */
async function handleIntroduction(text: string): Promise<AssistantReply | null> {
  const match = text.match(/\bmy name is\s+([A-Za-z][A-Za-z .'’-]{1,40}?)(?:\s+got\s+it|\s*[,.!?]|$)/i);
  if (!match) return null;
  const name = match[1].trim().replace(/\s+/g, ' ').slice(0, 60);
  if (!name) return null;
  try {
    await saveMemory({ key: 'user-name', value: name, category: 'fact', importance: 5, pinned: true, source: 'conversation' });
  } catch {
    // Never block the reply on memory storage.
  }
  return { reply: `Nice to meet you, ${name}! I\u2019ll remember your name.`, pending: null, aiUsed: false };
}

const EXTRACT_SYSTEM = `You extract job details from a conversation for a job-tracking assistant.
Return JSON only, no prose, with exactly these keys:
{"title":"","company":"","location":"","applicationUrl":"","salaryMin":null,"salaryMax":null,"salaryCurrency":"","employmentType":"","skipped":[]}
Rules:
- Only fill a field if the user stated it. Never invent values.
- "skipped" lists field names the user explicitly skipped or said they do not know (e.g. "location","applicationUrl","salary").
- applicationUrl must be a real URL the user gave; otherwise "".
- salaryMin/Max are yearly numbers in the currency the user mentioned (convert "12 LPA" to 1200000); null when unknown.
- employmentType: one of "full-time","part-time","internship","contract","" .
- Keep title/company exactly as the user said them.`;

const INTENT_SYSTEM = `You are the intent classifier for JARVIS, a personal job assistant.
Available actions and args:
- add_job: {} (user wants to add/create a job)
- list_jobs: {"status": optional one of saved|applied|interview|offer|rejected|withdrawn, "search": optional string}
- pending_followups: {}
- statistics: {}
- applied_count: {}
- update_status: {"companyOrTitle": string from the user, "status": one of saved|applied|interview|offer|rejected|withdrawn}
- delete_job: {"companyOrTitle": string}
- find_pending: {}
- smalltalk: {"topic": string} (anything else, including greetings, questions and general/coding tasks)
Use update_status or delete_job ONLY when the message is about a tracked job application. Coding or general tasks are smalltalk.
Return JSON only: {"intent":"...", "args":{...}}`;

function mergeSlots(current: AddJobSlots, incoming: AddJobSlots): AddJobSlots {
  const next: AddJobSlots = { ...current };
  for (const [key, value] of Object.entries(incoming)) {
    if (value === undefined || value === null || value === '') continue;
    (next as Record<string, unknown>)[key] = value;
  }
  return next;
}

function cleanSlots(raw: Record<string, unknown> | null): { slots: AddJobSlots; skipped: string[] } {
  if (!raw) return { slots: {}, skipped: [] };
  const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const num = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : undefined;
  };
  const skipped = Array.isArray(raw.skipped) ? raw.skipped.map((s) => String(s).toLowerCase()) : [];
  const employment = str(raw.employmentType, 40).toLowerCase();
  return {
    slots: {
      title: str(raw.title) || undefined,
      company: str(raw.company) || undefined,
      location: str(raw.location) || undefined,
      applicationUrl: str(raw.applicationUrl, 2000) || undefined,
      salaryMin: num(raw.salaryMin),
      salaryMax: num(raw.salaryMax),
      salaryCurrency: str(raw.salaryCurrency, 10) || undefined,
      employmentType: ['full-time', 'part-time', 'internship', 'contract'].includes(employment)
        ? employment
        : undefined,
    },
    skipped,
  };
}

async function extractSlots(
  text: string,
  history: ChatMessage[],
  aiUp: boolean
): Promise<{ slots: AddJobSlots; skipped: string[] }> {
  // Deterministic extraction always runs; the model can add richer fields.
  const regexSlots = extractJobSlotsFromText(text);
  let llm: { slots: AddJobSlots; skipped: string[] } = { slots: {}, skipped: [] };

  if (aiUp) {
    const raw = await chatJson(EXTRACT_SYSTEM, [...history.slice(-6), { role: 'user', content: text }]);
    llm = cleanSlots(raw);
  }

  return {
    slots: mergeSlots(llm.slots, regexSlots),
    skipped: llm.skipped,
  };
}

function salaryLabel(slots: AddJobSlots): string {
  if (!slots.salaryMin && !slots.salaryMax) return '';
  const cur = slots.salaryCurrency || 'INR';
  const fmt = (n: number) => `${cur} ${n.toLocaleString('en-IN')}`;
  if (slots.salaryMin && slots.salaryMax && slots.salaryMin !== slots.salaryMax) {
    return `, ${fmt(slots.salaryMin)}–${fmt(slots.salaryMax)}`;
  }
  return `, ${fmt((slots.salaryMin || slots.salaryMax) as number)}`;
}

function summarySentence(slots: AddJobSlots): string {
  const loc = slots.location ? `, ${slots.location}` : '';
  return `I have a ${slots.title} position at ${slots.company}${loc}${salaryLabel(slots)}`;
}

function describeJobList(jobs: Array<{ title: string; company: string; status: string }>): string {
  if (jobs.length === 1) return `${jobs[0].title} at ${jobs[0].company} (${jobs[0].status})`;
  return jobs.map((j) => `${j.title} at ${j.company} (${j.status})`).join('; ');
}

async function continueAddJob(
  pending: Extract<PendingState, { type: 'add_job' }>,
  text: string,
  history: ChatMessage[],
  aiUp: boolean
): Promise<AssistantReply> {
  // Confirmation stage: save / cancel / correct details.
  if (pending.stage === 'confirm') {
    if (isAffirmative(text)) {
      const result = await executeTool('add_job', {
        ...pending.slots,
        status: 'saved',
      });
      if (!result.ok) {
        return {
          reply: `I couldn't save it: ${result.error}. Want to try again?`,
          pending,
          aiUsed: aiUp,
        };
      }
      return {
        reply: `Saved. ${pending.slots.title} at ${pending.slots.company} is now in your dashboard.`,
        pending: null,
        refreshJobs: true,
        aiUsed: aiUp,
      };
    }
    if (isNegative(text)) {
      return { reply: 'No problem - I won\u2019t save it.', pending: null, aiUsed: aiUp };
    }
    // Otherwise treat it as a correction and re-confirm.
    const { slots, skipped } = await extractSlots(text, history, aiUp);
    const merged = mergeSlots(pending.slots, slots);
    if (Object.keys(slots).length === 0 && skipped.length === 0) {
      return {
        reply: `${summarySentence(pending.slots)}. Should I save this job?`,
        pending,
        aiUsed: aiUp,
      };
    }
    return {
      reply: `${summarySentence(merged)}. Should I save this job?`,
      pending: { ...pending, slots: merged },
      aiUsed: aiUp,
    };
  }

  // Collect stage: merge new information, then ask the next missing field.
  const { slots, skipped } = await extractSlots(text, history, aiUp);
  const merged = mergeSlots(pending.slots, slots);
  const asked = [...pending.asked];
  for (const field of skipped) {
    const normalized = field === 'salary' ? 'salary' : field;
    if (!asked.includes(normalized)) asked.push(normalized);
  }

  if (!merged.title || !merged.company) {
    return {
      reply:
        merged.title && !merged.company
          ? 'Which company is this role at?'
          : !merged.title && merged.company
            ? `What is the job title at ${merged.company}?`
            : 'Sure. What is the job title and company name?',
      pending: { ...pending, slots: merged, asked },
      aiUsed: aiUp,
    };
  }

  const nextSlot = OPTIONAL_SLOTS.find((slot) => !asked.includes(slot));
  if (nextSlot) {
    asked.push(nextSlot);
    const question =
      nextSlot === 'location'
        ? 'What is the job location?'
        : nextSlot === 'applicationUrl'
          ? 'Do you have a job application link?'
          : 'What is the salary, if known?';
    return {
      reply: question,
      pending: { ...pending, slots: merged, asked },
      aiUsed: aiUp,
    };
  }

  return {
    reply: `${summarySentence(merged)}. Should I save this job?`,
    pending: { type: 'add_job', stage: 'confirm', slots: merged, asked },
    aiUsed: aiUp,
  };
}

async function resolveJobForCommand(hint: string) {
  const jobs = await findJobsByHint(hint);
  return jobs;
}

async function startIntent(text: string, history: ChatMessage[], aiUp: boolean): Promise<AssistantReply> {
  let intent = 'smalltalk';
  let args: Record<string, unknown> = {};

  // Fast path: the "add job" phrasing is unambiguous - skip the model round
  // trip so the conversation starts instantly even on slow CPU inference.
  const quick = fallbackClassify(text);
  const quickAddJob = quick.intent === 'add_job' && /\b(add|create|save|new)\b/i.test(text);

  if (quickAddJob) {
    intent = 'add_job';
    args = quick.args;
  } else if (aiUp) {
    const raw = await chatJson(INTENT_SYSTEM, [...history.slice(-6), { role: 'user', content: text }]);
    if (raw && typeof raw.intent === 'string') {
      intent = raw.intent;
      args = (raw.args && typeof raw.args === 'object' ? raw.args : {}) as Record<string, unknown>;
    } else {
      intent = quick.intent;
      args = quick.args;
    }
  } else {
    intent = quick.intent;
    args = quick.args;
  }

  switch (intent) {
    case 'add_job': {
      const initial = extractJobSlotsFromText(text);
      const pending: Extract<PendingState, { type: 'add_job' }> = {
        type: 'add_job',
        stage: 'collect',
        slots: initial,
        asked: [],
      };
      return continueAddJob(pending, text, history, aiUp);
    }
    case 'list_jobs': {
      const status = typeof args.status === 'string' && (JOB_STATUSES as readonly string[]).includes(args.status) ? (args.status as JobStatus) : undefined;
      const search = typeof args.search === 'string' ? args.search : undefined;
      const result = await executeTool('list_jobs', { status, search, limit: 10 });
      const jobs = (result.data as ReturnType<typeof toJobSummary>[]) || [];
      if (jobs.length === 0) {
        return { reply: 'You have no matching jobs yet. Say "add job" and I\u2019ll create one.', pending: null, aiUsed: aiUp };
      }
      return {
        reply: `Here ${jobs.length === 1 ? 'is' : 'are'} your ${jobs.length === 1 ? 'job' : 'jobs'}: ${describeJobList(jobs)}.`,
        pending: null,
        jobs,
        aiUsed: aiUp,
      };
    }
    case 'pending_followups': {
      const result = await executeTool('get_pending_followups', { limit: 10 });
      const jobs = (result.data as ReturnType<typeof toJobSummary>[]) || [];
      return {
        reply:
          jobs.length === 0
            ? 'No follow-ups are due right now.'
            : `You have ${jobs.length} follow-up${jobs.length === 1 ? '' : 's'} due: ${describeJobList(jobs)}.`,
        pending: null,
        jobs,
        aiUsed: aiUp,
      };
    }
    case 'statistics': {
      const s = await getStatistics();
      return {
        reply: `You have ${s.total} jobs: ${s.saved} saved, ${s.applied} applied, ${s.interview} interview${s.interview === 1 ? '' : 's'}, ${s.offer} offer${s.offer === 1 ? '' : 's'}, ${s.rejected} rejected, and ${s.pendingFollowUps} follow-up${s.pendingFollowUps === 1 ? '' : 's'} due.`,
        pending: null,
        aiUsed: aiUp,
      };
    }
    case 'applied_count': {
      const s = await getStatistics();
      return {
        reply: `You have applied to ${s.applied} job${s.applied === 1 ? '' : 's'} so far${s.interview ? `, with ${s.interview} interview invitation${s.interview === 1 ? '' : 's'}` : ''}.`,
        pending: null,
        aiUsed: aiUp,
      };
    }
    case 'find_pending': {
      const result = await executeTool('list_jobs', { status: 'applied', limit: 10 });
      const jobs = (result.data as ReturnType<typeof toJobSummary>[]) || [];
      return {
        reply:
          jobs.length === 0
            ? 'No applications are pending right now.'
            : `${jobs.length} application${jobs.length === 1 ? ' is' : 's are'} pending: ${describeJobList(jobs)}.`,
        pending: null,
        jobs,
        aiUsed: aiUp,
      };
    }
    case 'update_status': {
      const hint = String(args.companyOrTitle || args.company || args.title || '').trim();
      const statusRaw = String(args.status || '').toLowerCase();
      if (!(JOB_STATUSES as readonly string[]).includes(statusRaw)) {
        return { reply: 'Which status should I set - saved, applied, interview, offer, rejected or withdrawn?', pending: null, aiUsed: aiUp };
      }
      const matches = await resolveJobForCommand(hint);
      if (matches.length === 0) {
        return runUniversalAgent(text, history, aiUp);
      }
      if (matches.length > 1) {
        return {
          reply: `I found ${matches.length} matches: ${matches.map((m) => `${m.title} at ${m.company}`).join('; ')}. Which company did you mean?`,
          pending: null,
          aiUsed: aiUp,
        };
      }
      const job = matches[0];
      const result = await executeTool('update_job', { id: job.id, status: statusRaw });
      return {
        reply: result.ok
          ? `Updated ${job.title} at ${job.company} to ${statusRaw}.`
          : `I couldn't update it: ${result.error}.`,
        pending: null,
        refreshJobs: result.ok,
        aiUsed: aiUp,
      };
    }
    case 'delete_job': {
      const hint = String(args.companyOrTitle || args.company || args.title || '').trim();
      const matches = await resolveJobForCommand(hint);
      if (matches.length === 0) {
        return runUniversalAgent(text, history, aiUp);
      }
      if (matches.length > 1) {
        return {
          reply: `I found ${matches.length} matches: ${matches.map((m) => `${m.title} at ${m.company}`).join('; ')}. Which one should I delete?`,
          pending: null,
          aiUsed: aiUp,
        };
      }
      const job = matches[0];
      return {
        reply: `You want me to delete ${job.title} at ${job.company}. This can't be undone - confirm?`,
        pending: { type: 'delete_job', jobId: job.id, title: job.title, company: job.company },
        aiUsed: aiUp,
      };
    }
    default: {
      return runUniversalAgent(text, history, aiUp);
    }
  }
}

async function runUniversalAgent(text: string, history: ChatMessage[], aiUp: boolean): Promise<AssistantReply> {
  // Multi-agent orchestration when the request spans several specialists
  // (or explicitly names one). Falls through to the single-agent planner.
  const orchestration = await orchestrate(text).catch(() => null);
  if (orchestration) {
    return {
      reply: orchestration.reply,
      pending: null,
      steps: orchestration.agents.map((agent, index) => ({
        index,
        tool: `agent:${agent.agent}`,
        description: `${agent.agent} agent${agent.status !== 'ok' ? ` (${agent.status})` : ''}`,
        ok: agent.status === 'ok',
        output: (agent.result || agent.errors.join('; ')).slice(0, 600),
        durationMs: orchestration.durationMs,
      })),
      aiUsed: aiUp,
    };
  }

  // Universal agent: plan and execute with tools when the request isn't job-specific.
  const plan = await createPlan(text, history, aiUp);
  if (plan.steps.length > 0) {
    const run = await runPlan(plan);
    return planRunToReply(plan, run, aiUp);
  }
  const answer = await chatAnswer(text, history, aiUp);
  return {
    reply:
      answer ||
      `I can manage jobs, search the web, browse sites, run code and work with files. My workspace is ${workspaceRoot()}. Try "search for backend jobs in Pune" or "create a folder called notes".`,
    pending: null,
    aiUsed: aiUp,
  };
}

function planRunToReply(plan: Plan, run: PlanRun, aiUp: boolean): AssistantReply {
  const refreshJobs = run.results.some((r) => r.tool === 'job_management' && r.ok);
  if (run.status === 'awaiting_approval' && run.pendingApproval) {
    return {
      reply: `Before I run ${run.pendingApproval.tool}: ${run.pendingApproval.description}. Approve?`,
      pending: {
        type: 'approve_action',
        plan,
        results: run.results,
        index: run.pendingApproval.index,
        tool: run.pendingApproval.tool,
        description: run.pendingApproval.description,
      },
      steps: run.results,
      aiUsed: aiUp,
    };
  }
  return { reply: run.report || 'Done.', pending: null, refreshJobs, steps: run.results, aiUsed: aiUp };
}

export async function handleAssistantMessage({
  messages,
  pending,
}: {
  messages: ChatMessage[];
  pending: PendingState;
}): Promise<AssistantReply> {
  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
  const text = lastUser?.content?.trim() || '';
  // Working memory: only the recent messages that fit the context budget.
  const working = buildWorkingContext(messages, pending);
  const history: ChatMessage[] = working.messages;
  const aiUp = await isOllamaAvailable();

  if (pending?.type === 'approve_action') {
    if (isAffirmative(text)) {
      const run = await runPlan(pending.plan, {
        approvedIndex: pending.index,
        existingResults: pending.results,
      });
      return planRunToReply(pending.plan, run, aiUp);
    }
    if (isNegative(text)) {
      return {
        reply: 'Okay, I stopped there. Nothing else was executed.',
        pending: null,
        steps: pending.results,
        aiUsed: aiUp,
      };
    }
    return { reply: `Should I go ahead with: ${pending.description}?`, pending, aiUsed: aiUp };
  }

  if (pending?.type === 'add_job') {
    return continueAddJob(pending, text, history, aiUp);
  }

  if (pending?.type === 'delete_job') {
    if (isAffirmative(text)) {
      const result = await executeTool('delete_job', { id: pending.jobId });
      return {
        reply: result.ok ? `Deleted ${pending.title} at ${pending.company}.` : `I couldn't delete it: ${result.error}.`,
        pending: null,
        refreshJobs: result.ok,
        aiUsed: aiUp,
      };
    }
    if (isNegative(text)) {
      return { reply: 'Okay, I left it untouched.', pending: null, aiUsed: aiUp };
    }
    return { reply: 'Should I delete it? Please confirm with yes or no.', pending, aiUsed: aiUp };
  }

  const introduction = await handleIntroduction(text);
  if (introduction) return introduction;

  const smallTalk = handleSmallTalk(text);
  if (smallTalk) return smallTalk;

  return startIntent(text, history, aiUp);
}
