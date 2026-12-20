import { prisma } from '../db';
import { webSearch } from '../agent/webSearch';
import { inspectProject } from '../agent/coding/inspector';
import { notify } from './notifications';

/**
 * Monitored activities: research, project health and job follow-ups.
 * Only explicitly configured rules are ever checked.
 */

export const SCHEDULE_RE = /^(hourly|daily@\d{1,2}(:\d{2})?|weekly@(sun|mon|tue|wed|thu|fri|sat)@\d{1,2}(:\d{2})?)$/;

export function computeNextRun(schedule: string, from: Date): Date | null {
  const at = new Date(from);
  if (schedule === 'hourly') {
    at.setHours(at.getHours() + 1, 0, 0, 0);
    return at;
  }
  const daily = schedule.match(/^daily@(\d{1,2})(?::(\d{2}))?$/);
  if (daily) {
    const next = new Date(from);
    next.setHours(Number(daily[1]), Number(daily[2] || 0), 0, 0);
    if (next <= from) next.setDate(next.getDate() + 1);
    return next;
  }
  const weekly = schedule.match(/^weekly@(sun|mon|tue|wed|thu|fri|sat)@(\d{1,2})(?::(\d{2}))?$/);
  if (weekly) {
    const days = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
    const target = days.indexOf(weekly[1]);
    const next = new Date(from);
    next.setHours(Number(weekly[2]), Number(weekly[3] || 0), 0, 0);
    let delta = (target - next.getDay() + 7) % 7;
    if (delta === 0 && next <= from) delta = 7;
    next.setDate(next.getDate() + delta);
    return next;
  }
  return null;
}

export async function createMonitor({
  type,
  name,
  config,
  schedule,
}: {
  type: 'research' | 'project' | 'job_followups';
  name: string;
  config?: Record<string, unknown>;
  schedule?: string;
}) {
  if (!['research', 'project', 'job_followups'].includes(type)) throw new Error('Unknown monitor type.');
  const scheduleValue = schedule || 'daily@9';
  if (!SCHEDULE_RE.test(scheduleValue)) {
    throw new Error('Schedule must be "hourly", "daily@9" or "weekly@mon@9".');
  }
  return prisma.monitorRule.create({
    data: { type, name: String(name).slice(0, 120), config: JSON.stringify(config || {}), schedule: scheduleValue },
  });
}

export async function listMonitors() {
  return prisma.monitorRule.findMany({ orderBy: { createdAt: 'desc' } });
}

export async function setMonitorEnabled(id: string, enabled: boolean) {
  return prisma.monitorRule.update({ where: { id }, data: { enabled } });
}

export async function deleteMonitor(id: string) {
  return prisma.monitorRule.delete({ where: { id } });
}

/** Execute one monitor rule and record the outcome. */
export async function runMonitor(ruleId: string): Promise<string> {
  const rule = await prisma.monitorRule.findUnique({ where: { id: ruleId } });
  if (!rule) throw new Error('Monitor rule not found.');
  const config = JSON.parse(rule.config || '{}') as Record<string, unknown>;
  const now = new Date();
  let summary = '';

  if (rule.type === 'research') {
    const query = String(config.query || rule.name);
    const res = await webSearch(query, 5);
    if (res.results.length === 0) throw new Error(res.error || 'No research results.');
    summary = `Research "${query}" (${res.results.length} results):\n${res.results
      .slice(0, 3)
      .map((r, i) => `${i + 1}. ${r.title} - ${r.url}`)
      .join('\n')}`;
    await notify({
      title: `Research: ${rule.name}`,
      body: summary.slice(0, 400),
      kind: 'research',
      priority: 'low',
      dedupeKey: `research:${rule.id}:${now.toISOString().slice(0, 13)}`,
    });
  } else if (rule.type === 'project') {
    const projectPath = String(config.projectPath || '.');
    const inspection = await inspectProject(projectPath);
    const issues: string[] = [];
    if (inspection.configFiles.length === 0) issues.push('no config files found');
    if (inspection.gitStatus && inspection.gitStatus !== 'clean') {
      issues.push(`uncommitted changes (${inspection.gitStatus.split('\n').length} files)`);
    }
    summary = `Project ${inspection.path}: ${inspection.stack.join(', ') || 'unknown stack'}, ${inspection.fileCount} files. ${
      issues.length ? `Issues: ${issues.join('; ')}.` : 'Looks healthy.'
    }`;
    if (issues.length > 0) {
      await notify({
        title: `Project check: ${rule.name}`,
        body: summary.slice(0, 400),
        kind: 'monitor',
        dedupeKey: `project:${rule.id}:${now.toISOString().slice(0, 10)}`,
      });
    }
  } else {
    const due = await prisma.job.count({
      where: { followUpDate: { lte: now }, status: { notIn: ['rejected', 'withdrawn'] } },
    });
    summary = `${due} job follow-up(s) due.`;
    if (due > 0) {
      await notify({
        title: 'Job follow-ups',
        body: summary,
        kind: 'monitor',
        dedupeKey: `jobfollow:${rule.id}:${now.toISOString().slice(0, 10)}`,
      });
    }
  }

  await prisma.monitorRule.update({
    where: { id: ruleId },
    data: { lastRunAt: now, lastStatus: 'ok', lastResult: summary.slice(0, 1000) },
  });
  return summary;
}

export async function recordMonitorFailure(ruleId: string, error: string) {
  await prisma.monitorRule
    .update({ where: { id: ruleId }, data: { lastRunAt: new Date(), lastStatus: 'error', lastResult: error.slice(0, 1000) } })
    .catch(() => {});
}
