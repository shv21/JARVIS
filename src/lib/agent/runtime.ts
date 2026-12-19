import { executeAgentTool } from './tools';
import type { Plan } from './planner';

export type StepResult = {
  index: number;
  tool: string;
  description: string;
  ok: boolean;
  output: string;
  durationMs: number;
};

export type PlanRun = {
  goal: string;
  status: 'completed' | 'failed' | 'awaiting_approval';
  results: StepResult[];
  pendingApproval?: {
    index: number;
    tool: string;
    args: Record<string, unknown>;
    description: string;
  };
  report: string;
};

function buildReport(plan: Plan, results: StepResult[]): string {
  if (results.length === 0) return '';
  const lines = results.map(
    (r) => `${r.ok ? '✓' : '✗'} ${r.description}${r.ok ? '' : ` - ${r.output.slice(0, 180)}`}`
  );
  const last = results[results.length - 1];
  const detail = last?.ok && last.output ? `\n\n${last.output.slice(0, 600)}${last.output.length > 600 ? '…' : ''}` : '';
  const heading = results.every((r) => r.ok) ? `Done - ${plan.goal || 'task complete'}.` : 'I hit a problem partway through.';
  return `${heading}\n${lines.join('\n')}${detail}`;
}

/**
 * Executes a plan step by step with one retry per step, stopping for approval
 * when a tool requires it. Confirmation resumes from the approved step.
 */
export async function runPlan(
  plan: Plan,
  { approvedIndex = -1, existingResults = [] }: { approvedIndex?: number; existingResults?: StepResult[] } = {}
): Promise<PlanRun> {
  const results: StepResult[] = [...existingResults];

  for (let i = results.length; i < plan.steps.length; i += 1) {
    const step = plan.steps[i];
    const startedAt = Date.now();
    let outcome = await executeAgentTool(step.tool, step.args, { approved: i === approvedIndex });

    if (outcome.ok === false && outcome.needsApproval) {
      return {
        goal: plan.goal,
        status: 'awaiting_approval',
        results,
        pendingApproval: { index: i, tool: step.tool, args: step.args, description: step.description },
        report: '',
      };
    }

    if (!outcome.ok) {
      // One retry, then give up.
      outcome = await executeAgentTool(step.tool, step.args, { approved: i === approvedIndex });
    }

    results.push({
      index: i,
      tool: step.tool,
      description: step.description,
      ok: outcome.ok,
      output: String(outcome.output || '').slice(0, 4000),
      durationMs: Date.now() - startedAt,
    });

    if (!outcome.ok) break;
  }

  const failed = results.find((r) => !r.ok);
  return {
    goal: plan.goal,
    status: failed ? 'failed' : 'completed',
    results,
    report: buildReport(plan, results),
  };
}
