'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { Sidebar } from '@/components/Sidebar';
import { StatCards } from '@/components/StatCards';
import { JobList } from '@/components/JobList';
import { JobDialog } from '@/components/JobDialog';
import { AssistantPanel } from '@/components/AssistantPanel';
import { MemoryPanel } from '@/components/MemoryPanel';
import { AgentPanel } from '@/components/AgentPanel';
import { ProactivePanel } from '@/components/ProactivePanel';
import { IntegrationsPanel } from '@/components/IntegrationsPanel';
import { AgentTaskPanel } from '@/components/AgentTaskPanel';
import type { JobDTO, StatsDTO } from '@/lib/types';

type Section = 'dashboard' | 'assistant' | 'jobs';

export default function Page() {
  const [jobs, setJobs] = useState<JobDTO[]>([]);
  const [stats, setStats] = useState<StatsDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<JobDTO | null>(null);
  const [aiStatus, setAiStatus] = useState<{ available: boolean; model: string } | null>(null);
  const [activeSection, setActiveSection] = useState<Section>('dashboard');

  const refresh = useCallback(async () => {
    try {
      const [jobsRes, statsRes] = await Promise.all([
        fetch('/api/jobs?limit=200', { cache: 'no-store' }),
        fetch('/api/stats', { cache: 'no-store' }),
      ]);
      const jobsData = await jobsRes.json().catch(() => null);
      const statsData = await statsRes.json().catch(() => null);
      if (!jobsRes.ok) {
        throw new Error(jobsData?.error?.message || `Could not load jobs (HTTP ${jobsRes.status}).`);
      }
      setJobs(Array.isArray(jobsData?.items) ? jobsData.items : []);
      if (statsRes.ok) setStats(statsData);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your workspace.');
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((d) => setAiStatus(d?.ollama ?? { available: false, model: 'offline' }))
      .catch(() => setAiStatus({ available: false, model: 'offline' }));
  }, []);

  const filteredJobs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return jobs.filter((job) => {
      if (statusFilter !== 'all' && job.status !== statusFilter) return false;
      if (!q) return true;
      return [job.title, job.company, job.location, job.notes]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(q));
    });
  }, [jobs, query, statusFilter]);

  const navigateTo = (section: Section) => {
    setActiveSection(section);
    document.getElementById(section)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="jarvis-grid flex min-h-screen">
      <Sidebar aiStatus={aiStatus} activeSection={activeSection} onNavigate={navigateTo} />

      <div className="min-w-0 flex-1">
        <header id="dashboard" className="flex flex-wrap items-center justify-between gap-3 px-4 pb-2 pt-5 sm:px-6">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-neon-500">
              Personal AI Job Assistant
            </p>
            <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
              Good to see you again.
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Speak or type - JARVIS can add jobs, update statuses and answer questions about your search.
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-medium text-slate-300">
            <span className={`status-dot ${aiStatus?.available ? 'bg-emerald-400' : 'bg-amber-400'}`} aria-hidden="true" />
            {aiStatus == null ? 'Checking AI…' : aiStatus.available ? 'Local AI online' : 'Fallback mode'}
          </div>
        </header>

        <div className="grid gap-4 px-4 pb-8 pt-3 sm:px-6 xl:grid-cols-[minmax(0,1fr)_420px]">
          <div className="order-2 min-w-0 space-y-4 xl:order-1">
            <StatCards stats={stats} />

            {error && (
              <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <JobList
              jobs={filteredJobs}
              query={query}
              onQueryChange={setQuery}
              statusFilter={statusFilter}
              onStatusFilterChange={setStatusFilter}
              onAdd={() => {
                setEditingJob(null);
                setDialogOpen(true);
              }}
              onEdit={(job) => {
                setEditingJob(job);
                setDialogOpen(true);
              }}
            />

            <MemoryPanel />
            <AgentPanel />
            <ProactivePanel />
            <IntegrationsPanel />
            <AgentTaskPanel />
          </div>

          <div className="order-1 xl:order-2">
            <AssistantPanel onJobsChanged={refresh} aiStatus={aiStatus} />
          </div>
        </div>
      </div>

      <JobDialog
        open={dialogOpen}
        job={editingJob}
        onClose={() => setDialogOpen(false)}
        onSaved={refresh}
      />
    </div>
  );
}
