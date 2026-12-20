'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlarmClock,
  Bell,
  CalendarClock,
  Check,
  CheckCheck,
  Clock,
  FileText,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  Zap,
} from 'lucide-react';

type TaskRow = { id: string; title: string; priority: string; status: string; dueAt: string | null; recurrence: string | null };
type ReminderRow = { id: string; message: string; remindAt: string; recurrence: string | null };
type NotificationRow = { id: string; title: string; body: string; kind: string; priority: string; read: boolean; createdAt: string };
type MonitorRow = { id: string; type: string; name: string; schedule: string; enabled: boolean; lastResult: string | null; lastRunAt: string | null };
type Overview = {
  running: boolean;
  lastTickAt: string | null;
  queue: { pending: number; running: number; failed: number; done: number };
  activeMonitors: number;
  recentRuns: Array<{ id: string; kind: string; status: string; lastError: string | null; runAt: string }>;
};

type ProactiveData = {
  overview: Overview;
  tasks: TaskRow[];
  reminders: ReminderRow[];
  notifications: NotificationRow[];
  monitors: MonitorRow[];
  briefing: { content: string; createdAt: string } | null;
};

const TABS = ['Briefing', 'Tasks', 'Alerts', 'Monitors'] as const;
type Tab = (typeof TABS)[number];

export function ProactivePanel() {
  const [data, setData] = useState<ProactiveData | null>(null);
  const [tab, setTab] = useState<Tab>('Briefing');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskPriority, setTaskPriority] = useState('medium');
  const [taskDue, setTaskDue] = useState('');
  const [monitorType, setMonitorType] = useState('research');
  const [monitorName, setMonitorName] = useState('');
  const [monitorQuery, setMonitorQuery] = useState('');
  const [monitorSchedule, setMonitorSchedule] = useState('daily@9');

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/proactive', { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error?.message || 'Could not load proactive state.');
      setData(json);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load proactive state.');
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 30000);
    return () => clearInterval(timer);
  }, [load]);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  const api = async (url: string, init?: RequestInit) => {
    const res = await fetch(url, init);
    const json = await res.json().catch(() => null);
    if (!res.ok) throw new Error(json?.error?.message || `HTTP ${res.status}`);
    return json;
  };

  const unread = data?.notifications.filter((n) => !n.read).length || 0;
  const pendingTasks = data?.tasks.filter((t) => t.status !== 'completed').length || 0;

  return (
    <section aria-label="Proactive assistant" className="rounded-2xl border border-white/10 bg-ink-850/80 shadow-panel backdrop-blur-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 px-4 py-3">
        <div className="flex items-center gap-2">
          <Zap className="h-4 w-4 text-amber-400" aria-hidden="true" />
          <h2 className="font-display text-sm font-semibold text-white">Proactive Assistant</h2>
          <span className={`status-dot ${data?.overview.running ? 'bg-emerald-400' : 'bg-slate-500'}`} aria-hidden="true" />
          <span className="text-[10px] text-slate-500">
            {data?.overview.running ? 'scheduler running' : 'scheduler stopped'}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => act(() => api('/api/proactive', { method: 'POST' }))}
            className="btn-ghost !px-2 !py-1 !text-[11px]"
            title="Run one scheduler pass now"
          >
            {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />} Scan now
          </button>
        </div>
      </div>

      <div className="flex gap-1 border-b border-white/5 px-3 py-2">
        {TABS.map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setTab(item)}
            aria-pressed={tab === item}
            className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
              tab === item ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {item}
            {item === 'Tasks' && pendingTasks > 0 && <span className="ml-1 text-[9px] text-neon-400">{pendingTasks}</span>}
            {item === 'Alerts' && unread > 0 && <span className="ml-1 text-[9px] text-amber-400">{unread}</span>}
          </button>
        ))}
      </div>

      {error && <p role="alert" className="mx-4 mt-3 rounded-lg border border-amber-500/20 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">{error}</p>}

      <div className="max-h-[26rem] overflow-y-auto p-4">
        {tab === 'Briefing' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-[11px] text-slate-500">
                {data?.briefing ? `Latest: ${new Date(data.briefing.createdAt).toLocaleString()}` : 'No briefing yet.'}
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => act(() => api('/api/briefing', { method: 'POST' }))}
                className="btn-primary !px-2.5 !py-1 !text-[11px]"
              >
                <FileText className="h-3 w-3" /> Generate
              </button>
            </div>
            <pre className="whitespace-pre-wrap rounded-xl border border-white/5 bg-white/[0.03] p-3 font-sans text-[12px] leading-relaxed text-slate-300">
              {data?.briefing?.content || 'Ask me for a briefing any time - it summarizes tasks, deadlines, follow-ups and alerts.'}
            </pre>
            <div className="grid grid-cols-3 gap-2 text-center">
              {[
                { label: 'Queued', value: data?.overview.queue.pending ?? 0 },
                { label: 'Done', value: data?.overview.queue.done ?? 0 },
                { label: 'Failed', value: data?.overview.queue.failed ?? 0 },
              ].map((item) => (
                <div key={item.label} className="rounded-lg border border-white/5 bg-white/[0.02] py-1.5">
                  <p className="text-base font-bold tabular-nums text-white">{item.value}</p>
                  <p className="text-[10px] uppercase tracking-wider text-slate-500">{item.label}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'Tasks' && (
          <div className="space-y-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!taskTitle.trim()) return;
                act(() =>
                  api('/api/tasks', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ title: taskTitle.trim(), priority: taskPriority, dueAt: taskDue || null }),
                  })
                ).then(() => {
                  setTaskTitle('');
                  setTaskDue('');
                });
              }}
              className="flex flex-wrap gap-1.5"
            >
              <input value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} placeholder="New task..." aria-label="Task title" className="field-input min-w-[120px] flex-1 !py-1.5 !text-[11px]" />
              <select value={taskPriority} onChange={(e) => setTaskPriority(e.target.value)} aria-label="Task priority" className="field-input !w-20 !py-1.5 !text-[11px]">
                <option value="low">low</option>
                <option value="medium">medium</option>
                <option value="high">high</option>
              </select>
              <input type="datetime-local" value={taskDue} onChange={(e) => setTaskDue(e.target.value)} aria-label="Task due date" className="field-input !w-40 !py-1.5 !text-[11px]" />
              <button type="submit" aria-label="Add task" className="btn-primary !px-2">
                <Plus className="h-3.5 w-3.5" />
              </button>
            </form>
            <ul className="space-y-1.5">
              {(data?.tasks || []).length === 0 && <li className="text-center text-[11px] text-slate-500">No tasks yet.</li>}
              {(data?.tasks || []).map((task) => (
                <li key={task.id} className={`flex items-center justify-between gap-2 rounded-lg border border-white/5 bg-white/[0.03] px-2.5 py-1.5 ${task.status === 'completed' ? 'opacity-50' : ''}`}>
                  <div className="min-w-0">
                    <p className={`truncate text-[12px] ${task.status === 'completed' ? 'line-through' : ''} text-slate-200`}>{task.title}</p>
                    <p className="text-[10px] text-slate-500">
                      {task.priority} · {task.status}{task.dueAt ? ` · due ${new Date(task.dueAt).toLocaleString()}` : ''}{task.recurrence ? ` · repeats ${task.recurrence}` : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-0.5">
                    {task.status !== 'completed' && (
                      <button type="button" aria-label={`Complete ${task.title}`} onClick={() => act(() => api(`/api/tasks/${task.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ complete: true }) }))} className="rounded p-1 text-slate-500 hover:bg-white/5 hover:text-emerald-300">
                        <Check className="h-3 w-3" />
                      </button>
                    )}
                    <button type="button" aria-label={`Delete ${task.title}`} onClick={() => act(() => api(`/api/tasks/${task.id}`, { method: 'DELETE' }))} className="rounded p-1 text-slate-500 hover:bg-white/5 hover:text-red-300">
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {tab === 'Alerts' && (
          <div className="space-y-4">
            <div>
              <p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                <Bell className="h-3 w-3" /> Notifications
              </p>
              <ul className="space-y-1.5">
                {(data?.notifications || []).length === 0 && <li className="text-[11px] text-slate-500">Nothing here.</li>}
                {(data?.notifications || []).slice(0, 8).map((n) => (
                  <li key={n.id} className={`rounded-lg border px-2.5 py-1.5 ${n.read ? 'border-white/5 bg-white/[0.02]' : 'border-neon-500/20 bg-neon-500/5'}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold text-slate-200">{n.title}</p>
                        <p className="truncate text-[10px] text-slate-500" title={n.body}>{n.body}</p>
                      </div>
                      <div className="flex shrink-0 gap-0.5">
                        {!n.read && (
                          <button type="button" aria-label={`Mark ${n.title} read`} onClick={() => act(() => api(`/api/notifications/${n.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ read: true }) }))} className="rounded p-1 text-slate-500 hover:text-neon-400">
                            <CheckCheck className="h-3 w-3" />
                          </button>
                        )}
                        <button type="button" aria-label={`Dismiss ${n.title}`} onClick={() => act(() => api(`/api/notifications/${n.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dismiss: true }) }))} className="rounded p-1 text-slate-500 hover:text-red-300">
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                <AlarmClock className="h-3 w-3" /> Upcoming reminders
              </p>
              <ul className="space-y-1.5">
                {(data?.reminders || []).length === 0 && <li className="text-[11px] text-slate-500">No pending reminders.</li>}
                {(data?.reminders || []).slice(0, 8).map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-2 rounded-lg border border-white/5 bg-white/[0.03] px-2.5 py-1.5">
                    <div className="min-w-0">
                      <p className="truncate text-[11px] text-slate-200">{r.message}</p>
                      <p className="text-[10px] text-slate-500">{new Date(r.remindAt).toLocaleString()}{r.recurrence ? ` · repeats ${r.recurrence}` : ''}</p>
                    </div>
                    <div className="flex shrink-0 gap-0.5">
                      <button type="button" aria-label={`Snooze ${r.message}`} onClick={() => act(() => api(`/api/reminders/${r.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ snoozeMinutes: 30 }) }))} className="rounded p-1 text-slate-500 hover:text-amber-300" title="Snooze 30 minutes">
                        <Clock className="h-3 w-3" />
                      </button>
                      <button type="button" aria-label={`Dismiss reminder ${r.message}`} onClick={() => act(() => api(`/api/reminders/${r.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dismiss: true }) }))} className="rounded p-1 text-slate-500 hover:text-red-300">
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Background runs</p>
              <ul className="space-y-1">
                {(data?.overview.recentRuns || []).slice(0, 5).map((run) => (
                  <li key={run.id} className="flex items-center justify-between text-[10px] text-slate-500">
                    <span className="truncate">{run.kind}</span>
                    <span className={run.status === 'failed' ? 'text-red-400' : run.status === 'done' ? 'text-emerald-400' : 'text-amber-400'}>
                      {run.status}{run.lastError ? `: ${run.lastError.slice(0, 40)}` : ''}
                    </span>
                  </li>
                ))}
                {(data?.overview.recentRuns || []).length === 0 && <li className="text-[11px] text-slate-500">No runs yet.</li>}
              </ul>
              <p className="mt-2 text-[10px] leading-relaxed text-slate-600">
                Background work runs in the JARVIS server, not in this tab. If the server is stopped, nothing runs - queued jobs execute after it restarts.
              </p>
            </div>
          </div>
        )}

        {tab === 'Monitors' && (
          <div className="space-y-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!monitorName.trim()) return;
                act(() =>
                  api('/api/monitors', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      type: monitorType,
                      name: monitorName.trim(),
                      config: monitorType === 'research' ? { query: monitorQuery || monitorName } : { projectPath: monitorQuery || '.' },
                      schedule: monitorSchedule,
                    }),
                  })
                ).then(() => {
                  setMonitorName('');
                  setMonitorQuery('');
                });
              }}
              className="grid grid-cols-1 gap-1.5 sm:grid-cols-2"
            >
              <select value={monitorType} onChange={(e) => setMonitorType(e.target.value)} aria-label="Monitor type" className="field-input !py-1.5 !text-[11px]">
                <option value="research">Research topic</option>
                <option value="project">Project health</option>
                <option value="job_followups">Job follow-ups</option>
              </select>
              <select value={monitorSchedule} onChange={(e) => setMonitorSchedule(e.target.value)} aria-label="Monitor schedule" className="field-input !py-1.5 !text-[11px]">
                <option value="hourly">Hourly</option>
                <option value="daily@9">Daily 9:00</option>
                <option value="daily@18">Daily 18:00</option>
                <option value="weekly@mon@9">Weekly Monday 9:00</option>
              </select>
              <input value={monitorName} onChange={(e) => setMonitorName(e.target.value)} placeholder="Name (e.g. AI tools)" aria-label="Monitor name" className="field-input !py-1.5 !text-[11px]" />
              <div className="flex gap-1.5">
                <input value={monitorQuery} onChange={(e) => setMonitorQuery(e.target.value)} placeholder={monitorType === 'research' ? 'Search query' : 'Project folder'} aria-label="Monitor target" className="field-input flex-1 !py-1.5 !text-[11px]" />
                <button type="submit" aria-label="Add monitor" className="btn-primary !px-2"><Plus className="h-3.5 w-3.5" /></button>
              </div>
            </form>

            <ul className="space-y-1.5">
              {(data?.monitors || []).length === 0 && <li className="text-center text-[11px] text-slate-500">No monitoring rules.</li>}
              {(data?.monitors || []).map((monitor) => (
                <li key={monitor.id} className="rounded-lg border border-white/5 bg-white/[0.03] px-2.5 py-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[11px] font-semibold text-slate-200">
                        {monitor.enabled ? '🟢' : '⚪'} {monitor.name}
                      </p>
                      <p className="text-[10px] text-slate-500">
                        {monitor.type} · {monitor.schedule}{monitor.lastRunAt ? ` · last ${new Date(monitor.lastRunAt).toLocaleString()}` : ''}
                      </p>
                      {monitor.lastResult && <p className="truncate text-[10px] text-slate-600" title={monitor.lastResult}>{monitor.lastResult}</p>}
                    </div>
                    <div className="flex shrink-0 gap-0.5">
                      <button type="button" aria-label={`${monitor.enabled ? 'Pause' : 'Resume'} ${monitor.name}`} onClick={() => act(() => api(`/api/monitors/${monitor.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: !monitor.enabled }) }))} className="rounded p-1 text-slate-500 hover:text-neon-400">
                        {monitor.enabled ? <CalendarClock className="h-3 w-3" /> : <RefreshCw className="h-3 w-3" />}
                      </button>
                      <button type="button" aria-label={`Delete monitor ${monitor.name}`} onClick={() => act(() => api(`/api/monitors/${monitor.id}`, { method: 'DELETE' }))} className="rounded p-1 text-slate-500 hover:text-red-300">
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
