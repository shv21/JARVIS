'use client';

import { useEffect, useState } from 'react';
import { Loader2, Save, Trash2, X } from 'lucide-react';
import { STATUS_META, STATUS_ORDER, toDateInput, type JobDTO } from '@/lib/types';

type Props = {
  open: boolean;
  job: JobDTO | null;
  onClose: () => void;
  onSaved: () => void;
};

type FormState = {
  title: string;
  company: string;
  location: string;
  employmentType: string;
  salaryMin: string;
  salaryMax: string;
  salaryCurrency: string;
  description: string;
  applicationUrl: string;
  status: string;
  applicationDate: string;
  followUpDate: string;
  notes: string;
};

const EMPTY: FormState = {
  title: '',
  company: '',
  location: '',
  employmentType: '',
  salaryMin: '',
  salaryMax: '',
  salaryCurrency: 'INR',
  description: '',
  applicationUrl: '',
  status: 'saved',
  applicationDate: '',
  followUpDate: '',
  notes: '',
};

function fromJob(job: JobDTO | null): FormState {
  if (!job) return { ...EMPTY };
  return {
    title: job.title,
    company: job.company,
    location: job.location || '',
    employmentType: job.employmentType || '',
    salaryMin: job.salaryMin != null ? String(job.salaryMin) : '',
    salaryMax: job.salaryMax != null ? String(job.salaryMax) : '',
    salaryCurrency: job.salaryCurrency || 'INR',
    description: job.description || '',
    applicationUrl: job.applicationUrl || '',
    status: job.status,
    applicationDate: toDateInput(job.applicationDate),
    followUpDate: toDateInput(job.followUpDate),
    notes: job.notes || '',
  };
}

export function JobDialog({ open, job, onClose, onSaved }: Props) {
  const [form, setForm] = useState<FormState>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setForm(fromJob(job));
      setError(null);
    }
  }, [open, job]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const set = (key: keyof FormState) => (value: string) => setForm((prev) => ({ ...prev, [key]: value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const payload = {
        ...form,
        salaryMin: form.salaryMin ? Number(form.salaryMin) : null,
        salaryMax: form.salaryMax ? Number(form.salaryMax) : null,
        applicationDate: form.applicationDate || null,
        followUpDate: form.followUpDate || null,
      };
      const res = await fetch(job ? `/api/jobs/${job.id}` : '/api/jobs', {
        method: job ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const details = Array.isArray(data?.error?.details)
          ? data.error.details.map((d: { path: string[]; message: string }) => `${d.path.join('.')}: ${d.message}`).join('; ')
          : '';
        throw new Error(`${data?.error?.message || `HTTP ${res.status}`}${details ? ` (${details})` : ''}`);
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the job.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!job) return;
    if (!window.confirm(`Delete "${job.title}" at ${job.company}? This cannot be undone.`)) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/jobs/${job.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Could not delete the job.');
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the job.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="job-dialog-title"
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-white/10 bg-ink-850 p-5 shadow-panel"
      >
        <div className="flex items-center justify-between">
          <h2 id="job-dialog-title" className="font-display text-base font-semibold text-white">
            {job ? 'Edit job' : 'Add a job'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-white/5 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <p role="alert" className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
            {error}
          </p>
        )}

        <form onSubmit={submit} className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="jf-title" className="field-label">Job title *</label>
              <input id="jf-title" required value={form.title} onChange={(e) => set('title')(e.target.value)} className="field-input" placeholder="Junior Backend Developer" />
            </div>
            <div>
              <label htmlFor="jf-company" className="field-label">Company *</label>
              <input id="jf-company" required value={form.company} onChange={(e) => set('company')(e.target.value)} className="field-input" placeholder="Google" />
            </div>
            <div>
              <label htmlFor="jf-location" className="field-label">Location</label>
              <input id="jf-location" value={form.location} onChange={(e) => set('location')(e.target.value)} className="field-input" placeholder="Remote / Pune" />
            </div>
            <div>
              <label htmlFor="jf-employment" className="field-label">Employment type</label>
              <select id="jf-employment" value={form.employmentType} onChange={(e) => set('employmentType')(e.target.value)} className="field-input">
                <option value="">Not specified</option>
                <option value="full-time">Full-time</option>
                <option value="part-time">Part-time</option>
                <option value="internship">Internship</option>
                <option value="contract">Contract</option>
              </select>
            </div>
            <div>
              <label htmlFor="jf-status" className="field-label">Application status</label>
              <select id="jf-status" value={form.status} onChange={(e) => set('status')(e.target.value)} className="field-input">
                {STATUS_ORDER.map((s) => (
                  <option key={s} value={s}>{STATUS_META[s]?.label || s}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="jf-url" className="field-label">Application URL</label>
              <input id="jf-url" value={form.applicationUrl} onChange={(e) => set('applicationUrl')(e.target.value)} className="field-input" placeholder="https://..." />
            </div>
            <div>
              <label htmlFor="jf-applied" className="field-label">Application date</label>
              <input id="jf-applied" type="date" value={form.applicationDate} onChange={(e) => set('applicationDate')(e.target.value)} className="field-input" />
            </div>
            <div>
              <label htmlFor="jf-followup" className="field-label">Follow-up date</label>
              <input id="jf-followup" type="date" value={form.followUpDate} onChange={(e) => set('followUpDate')(e.target.value)} className="field-input" />
            </div>
            <div className="grid grid-cols-3 gap-2 sm:col-span-2">
              <div>
                <label htmlFor="jf-sal-min" className="field-label">Salary min</label>
                <input id="jf-sal-min" inputMode="numeric" value={form.salaryMin} onChange={(e) => set('salaryMin')(e.target.value.replace(/[^\d]/g, ''))} className="field-input" />
              </div>
              <div>
                <label htmlFor="jf-sal-max" className="field-label">Salary max</label>
                <input id="jf-sal-max" inputMode="numeric" value={form.salaryMax} onChange={(e) => set('salaryMax')(e.target.value.replace(/[^\d]/g, ''))} className="field-input" />
              </div>
              <div>
                <label htmlFor="jf-sal-cur" className="field-label">Currency</label>
                <input id="jf-sal-cur" value={form.salaryCurrency} onChange={(e) => set('salaryCurrency')(e.target.value)} className="field-input" />
              </div>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="jf-description" className="field-label">Job description</label>
              <textarea id="jf-description" rows={3} value={form.description} onChange={(e) => set('description')(e.target.value)} className="field-input resize-y" placeholder="Paste the job description..." />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="jf-notes" className="field-label">Personal notes</label>
              <textarea id="jf-notes" rows={2} value={form.notes} onChange={(e) => set('notes')(e.target.value)} className="field-input resize-y" placeholder="Recruiter name, referral, questions asked..." />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/5 pt-4">
            {job ? (
              <button type="button" onClick={remove} disabled={saving} className="btn-danger">
                <Trash2 className="h-3.5 w-3.5" /> Delete
              </button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <button type="button" onClick={onClose} className="btn-ghost">Cancel</button>
              <button type="submit" disabled={saving} className="btn-primary">
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                {job ? 'Save changes' : 'Add job'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
