'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Ban,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CircleDashed,
  CircleX,
  Loader2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  ShieldQuestion,
  Workflow,
} from 'lucide-react';

type TaskRow = {
  id: string;
  goal: string;
  status: string;
  progress: number;
  error: string | null;
  createdAt: string;
  counts: { total: number; done: number; failed: number; pending: number };
};

type StepRow = {
  index: number;
  tool: string;
  description: string;
  status: string;
  result: string | null;
  error: string | null;
  attempts: number;
  approved: boolean;
  dependsOn: number[];
};

type Detail = { task: TaskRow; steps: StepRow[] };

const STATUS_STYLE: Record<string, string> = {
  pending: 'border-slate-500/30 bg-slate-500/10 text-slate-300',
  running: 'border-neon-500/40 bg-neon-500/10 text-neon-400',
  awaiting_approval: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  paused: 'border-arc-500/40 bg-arc-500/10 text-arc-400',
  completed: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  failed: 'border-red-500/30 bg-red-500/10 text-red-300',
  cancelled: 'border-slate-500/30 bg-slate-500/10 text-slate-400',
};

const TABS = ['all', 'running', 'awaiting_approval', 'paused', 'completed', 'failed', 'cancelled'];

function StepIcon({ status }: { status: string }) {
  if (status === 'done') return <CircleCheck className="h-3 w-3 text-emerald-400" aria-hidden="true" />;
  if (status === 'failed') return <CircleX className="h-3 w-3 text-red-400" aria-hidden="true" />;
  if (status === 'running') return <Loader2 className="h-3 w-3 animate-spin text-neon-400" aria-hidden="true" />;
  return <CircleDashed className="h-3 w-3 text-slate-500" aria-hidden="true" />;
}

export function AgentTaskPanel() {
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [tab, setTab] = useState('all');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, Detail>>({});
  const [goal, setGoal] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/agent-tasks', { cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error?.message || 'Could not load tasks.');
      setTasks(Array.isArray(data?.items) ? data.items : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load tasks.');
    }
  }, []);

  const loadDetail = useCallback(async (id: string) => {
    const res = await fetch(`/api/agent-tasks/${id}`, { cache: 'no-store' });
    const data = await res.json().catch(() => null);
    if (res.ok && data?.task) setDetails((prev) => ({ ...prev, [id]: data }));
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(() => {
      if (tasks.some((t) => t.status === 'running')) load();
    }, 8000);
    return () => clearInterval(timer);
  }, [load, tasks]);

  const act = async (id: string, action: string, stepIndex?: number) => {
    setBusy(`${id}:${action}`);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/agent-tasks/${id}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, stepIndex }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error?.message || 'Action failed.');
      if (data?.report) {
        setNotice(`Task ${action}: ${data.report.status} (${data.report.executed} steps done${data.report.failed ? `, ${data.report.failed} failed` : ''}).`);
      }
      await load();
      await loadDetail(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(null);
    }
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goal.trim()) return;
    setBusy('create');
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/agent-tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal: goal.trim() }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error?.message || 'Could not create the task.');
      if (!data?.task) throw new Error('I could not turn that into executable steps - try phrasing it as an action.');
      setGoal('');
      setNotice(`Created "${data.task.goal}" (${data.task.status}) with ${data.task.counts.total} steps.`);
      await load();
      setExpanded(data.task.id);
      await loadDetail(data.task.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the task.');
    } finally {
      setBusy(null);
    }
  };

  const toggleExpand = async (id: string) => {
    if (expanded === id) {
      setExpanded(null);
      return;
    }
    setExpanded(id);
    await loadDetail(id);
  };

  const filtered = useMemo(() => (tab === 'all' ? tasks : tasks.filter((t) => t.status === tab)), [tasks, tab]);

  return (
    <section aria-label="Task engine" className="rounded-2xl border border-white/10 bg-ink-850/80 shadow-panel backdrop-blur-sm">
      <div className="flex items-center justify-between border-b border-white/5 px-4 py-3">
        <div className="flex items-center gap-2">
          <Workflow className="h-4 w-4 text-neon-400" aria-hidden="true" />
          <h2 className="font-display text-sm font-semibold text-white">Task Engine</h2>
        </div>
        <span className="text-[10px] text-slate-500 tabular-nums">
          {tasks.filter((t) => ['running', 'awaiting_approval', 'paused'].includes(t.status)).length} active / {tasks.length}
        </span>
      </div>

      <div className="space-y-3 p-4">
        <form onSubmit={create} className="flex gap-1.5">
          <input
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            placeholder='Describe a task, e.g. "create a notes folder and write a summary file"'
            aria-label="Task goal"
            className="field-input flex-1 !py-1.5 !text-[11px]"
          />
          <button type="submit" disabled={busy === 'create' || !goal.trim()} aria-label="Create task" className="btn-primary !px-2">
            {busy === 'create' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
          </button>
        </form>

        {error && (
          <p role="alert" className="rounded-lg border border-amber-500/20 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
            {error}
          </p>
        )}
        {notice && !error && (
          <p role="status" className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-200">
            {notice}
          </p>
        )}

        <div className="flex flex-wrap gap-1">
          {TABS.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setTab(item)}
              aria-pressed={tab === item}
              className={`rounded-full border px-2 py-0.5 text-[10px] font-medium capitalize transition ${
                tab === item
                  ? 'border-neon-500/40 bg-neon-500/10 text-neon-400'
                  : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-slate-200'
              }`}
            >
              {item.replace('_', ' ')}
            </button>
          ))}
        </div>

        <ul className="space-y-1.5">
          {filtered.length === 0 && (
            <li className="rounded-lg border border-dashed border-white/10 px-3 py-3 text-center text-[11px] text-slate-500">
              No tasks in this state.
            </li>
          )}
          {filtered.map((task) => {
            const detail = details[task.id];
            const open = expanded === task.id;
            return (
              <li key={task.id} className="rounded-lg border border-white/5 bg-white/[0.03]">
                <button
                  type="button"
                  onClick={() => toggleExpand(task.id)}
                  aria-expanded={open}
                  className="flex w-full items-start justify-between gap-2 px-2.5 py-2 text-left"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      {open ? <ChevronDown className="h-3 w-3 shrink-0 text-slate-500" /> : <ChevronRight className="h-3 w-3 shrink-0 text-slate-500" />}
                      <p className="truncate text-[11px] font-semibold text-slate-200">{task.goal}</p>
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                      <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/10">
                        <div className="h-full rounded-full bg-gradient-to-r from-neon-500 to-arc-500 transition-all" style={{ width: `${task.progress}%` }} />
                      </div>
                      <span className="text-[9px] text-slate-500 tabular-nums">{task.progress}%</span>
                    </div>
                  </div>
                  <span className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold capitalize ${STATUS_STYLE[task.status] || STATUS_STYLE.pending}`}>
                    {task.status.replace('_', ' ')}
                  </span>
                </button>

                {open && (
                  <div className="border-t border-white/5 px-2.5 py-2">
                    {task.error && <p className="mb-1.5 text-[10px] text-red-300/80">{task.error}</p>}
                    <ol className="space-y-1">
                      {(detail?.steps || []).map((step) => (
                        <li key={step.index} className="rounded-md bg-black/20 px-2 py-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex min-w-0 items-center gap-1.5 text-[10px] text-slate-300">
                              <StepIcon status={step.status} />
                              <span className="truncate">
                                <span className="font-mono text-[9px] uppercase text-slate-500">{step.tool}</span> {step.description}
                              </span>
                            </span>
                            {step.status === 'pending' && !step.approved && detail?.task.status === 'awaiting_approval' && (
                              <button
                                type="button"
                                onClick={() => act(task.id, 'approve', step.index)}
                                disabled={busy !== null}
                                className="btn !bg-amber-400 !px-1.5 !py-0.5 !text-[9px] text-ink-950 hover:!bg-amber-300"
                              >
                                <ShieldQuestion className="h-2.5 w-2.5" /> Approve
                              </button>
                            )}
                          </div>
                          {step.result && <p className="mt-0.5 line-clamp-2 text-[9px] text-slate-500" title={step.result}>{step.result}</p>}
                          {step.error && step.status !== 'done' && <p className="mt-0.5 text-[9px] text-amber-300/80">{step.error}</p>}
                        </li>
                      ))}
                      {!detail && <li className="text-[10px] text-slate-500">Loading steps…</li>}
                    </ol>

                    <div className="mt-2 flex flex-wrap gap-1">
                      {['pending', 'paused', 'awaiting_approval'].includes(task.status) && (
                        <button type="button" onClick={() => act(task.id, 'run')} disabled={busy !== null} className="btn-ghost !px-1.5 !py-0.5 !text-[9px]">
                          <Play className="h-2.5 w-2.5" /> Run
                        </button>
                      )}
                      {task.status === 'running' && (
                        <button type="button" onClick={() => act(task.id, 'pause')} disabled={busy !== null} className="btn-ghost !px-1.5 !py-0.5 !text-[9px]">
                          <Pause className="h-2.5 w-2.5" /> Pause
                        </button>
                      )}
                      {['failed', 'cancelled'].includes(task.status) && (
                        <button type="button" onClick={() => act(task.id, 'retry')} disabled={busy !== null} className="btn-ghost !px-1.5 !py-0.5 !text-[9px]">
                          <RotateCcw className="h-2.5 w-2.5" /> Retry
                        </button>
                      )}
                      {['pending', 'running', 'paused', 'awaiting_approval'].includes(task.status) && (
                        <button type="button" onClick={() => act(task.id, 'cancel')} disabled={busy !== null} className="btn-danger !px-1.5 !py-0.5 !text-[9px]">
                          <Ban className="h-2.5 w-2.5" /> Cancel
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
