'use client';

import { Briefcase, ExternalLink, MapPin, Pencil, Plus, Search } from 'lucide-react';
import { STATUS_META, STATUS_ORDER, formatDate, formatSalary, type JobDTO } from '@/lib/types';

type Props = {
  jobs: JobDTO[];
  query: string;
  onQueryChange: (value: string) => void;
  statusFilter: string;
  onStatusFilterChange: (value: string) => void;
  onAdd: () => void;
  onEdit: (job: JobDTO) => void;
};

export function JobList({ jobs, query, onQueryChange, statusFilter, onStatusFilterChange, onAdd, onEdit }: Props) {
  return (
    <section id="jobs" aria-label="Job applications" className="rounded-2xl border border-white/10 bg-ink-850/80 shadow-panel backdrop-blur-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 px-4 py-3">
        <div>
          <h2 className="font-display text-sm font-semibold text-white">Job Applications</h2>
          <p className="text-[11px] text-slate-500">
            {jobs.length} {jobs.length === 1 ? 'listing' : 'listings'} shown
          </p>
        </div>
        <button type="button" onClick={onAdd} className="btn-primary" data-testid="add-job-button">
          <Plus className="h-3.5 w-3.5" /> Add Job
        </button>
      </div>

      <div className="flex flex-col gap-2 px-4 py-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" aria-hidden="true" />
          <input
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="Search title, company, location or notes..."
            aria-label="Search jobs"
            className="field-input pl-9"
            data-testid="job-search"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {['all', ...STATUS_ORDER].map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => onStatusFilterChange(status)}
              aria-pressed={statusFilter === status}
              className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                statusFilter === status
                  ? 'border-neon-500/40 bg-neon-500/10 text-neon-400'
                  : 'border-white/10 bg-white/[0.03] text-slate-400 hover:bg-white/[0.06] hover:text-slate-200'
              }`}
            >
              {status === 'all' ? 'All' : STATUS_META[status]?.label || status}
            </button>
          ))}
        </div>
      </div>

      {jobs.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/5 text-slate-500">
            <Briefcase className="h-6 w-6" aria-hidden="true" />
          </span>
          <p className="text-sm font-medium text-slate-300">No jobs here yet</p>
          <p className="max-w-sm text-xs text-slate-500">
            Say &quot;add job&quot; to JARVIS or use the Add Job button - saved roles appear here instantly.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-white/5" data-testid="job-list">
          {jobs.map((job) => {
            const meta = STATUS_META[job.status] || STATUS_META.saved;
            return (
              <li key={job.id} className="group flex flex-wrap items-center gap-3 px-4 py-3 transition hover:bg-white/[0.03]">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-white/10 to-white/[0.02] font-display text-xs font-bold text-slate-300 ring-1 ring-white/10">
                  {job.company.slice(0, 2).toUpperCase()}
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-sm font-semibold text-white">{job.title}</p>
                    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.className}`}>
                      {meta.label}
                    </span>
                  </div>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                    <span className="font-medium text-slate-400">{job.company}</span>
                    {job.location && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3 w-3" aria-hidden="true" /> {job.location}
                      </span>
                    )}
                    <span>{formatSalary(job)}</span>
                    <span>Added {formatDate(job.dateAdded)}</span>
                    {job.followUpDate && <span className="text-amber-400/80">Follow-up {formatDate(job.followUpDate)}</span>}
                  </p>
                </div>

                <div className="flex items-center gap-1">
                  {job.applicationUrl && (
                    <a
                      href={job.applicationUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Open application link for ${job.title}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-white/5 hover:text-neon-400"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => onEdit(job)}
                    aria-label={`Edit ${job.title}`}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-white/5 hover:text-white"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
