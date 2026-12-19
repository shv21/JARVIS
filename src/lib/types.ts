export type JobDTO = {
  id: string;
  title: string;
  company: string;
  location: string | null;
  employmentType: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  description: string | null;
  applicationUrl: string | null;
  status: string;
  dateAdded: string;
  applicationDate: string | null;
  followUpDate: string | null;
  notes: string | null;
};

export type StatsDTO = {
  total: number;
  saved: number;
  applied: number;
  interview: number;
  offer: number;
  rejected: number;
  withdrawn: number;
  pendingFollowUps: number;
};

export type AgentStep = {
  index: number;
  tool: string;
  description: string;
  ok: boolean;
  output: string;
  durationMs: number;
};

export type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  steps?: AgentStep[];
};

export type PendingApproval = {
  type: 'approve_action';
  tool: string;
  description: string;
  index: number;
} | null;

export const STATUS_META: Record<string, { label: string; className: string }> = {
  saved: { label: 'Saved', className: 'border-slate-500/30 bg-slate-500/10 text-slate-300' },
  applied: { label: 'Applied', className: 'border-arc-500/30 bg-arc-500/10 text-arc-400' },
  interview: { label: 'Interview', className: 'border-neon-500/30 bg-neon-500/10 text-neon-400' },
  offer: { label: 'Offer', className: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' },
  rejected: { label: 'Rejected', className: 'border-red-500/30 bg-red-500/10 text-red-300' },
  withdrawn: { label: 'Withdrawn', className: 'border-amber-500/30 bg-amber-500/10 text-amber-300' },
};

export const STATUS_ORDER = ['saved', 'applied', 'interview', 'offer', 'rejected', 'withdrawn'];

export function formatSalary(job: Pick<JobDTO, 'salaryMin' | 'salaryMax' | 'salaryCurrency'>): string {
  if (!job.salaryMin && !job.salaryMax) return 'Salary not added';
  const cur = job.salaryCurrency || 'INR';
  const fmt = (n: number) => `₹${n.toLocaleString('en-IN')}`;
  if (job.salaryMin && job.salaryMax && job.salaryMin !== job.salaryMax) {
    return `${fmt(job.salaryMin)} – ${fmt(job.salaryMax)}`;
  }
  return fmt((job.salaryMin || job.salaryMax) as number);
}

export function formatDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function toDateInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}
