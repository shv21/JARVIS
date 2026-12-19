/**
 * Deterministic fallback used when the local model is unavailable.
 * Not a full NLU - it covers the essential commands and job-slot extraction.
 */

export type ExtractedSlots = {
  title?: string;
  company?: string;
  location?: string;
  applicationUrl?: string;
  salaryMin?: number;
  salaryMax?: number;
  salaryCurrency?: string;
  employmentType?: string;
};

const AFFIRMATIVE = /^(yes|yeah|yep|yup|sure|ok|okay|save|save it|confirm|do it|please do|go ahead)\b/i;
const NEGATIVE = /^(no|nope|nah|cancel|don'?t|do not|discard|stop)\b/i;
export const SKIP_RE = /^(skip|don'?t know|dont know|unknown|n\/a|na|not sure|no idea|none|nothing|no link|no salary)\b/i;

export function isAffirmative(text: string): boolean {
  return AFFIRMATIVE.test(text.trim());
}

export function isNegative(text: string): boolean {
  return NEGATIVE.test(text.trim());
}

export function isSkip(text: string): boolean {
  return SKIP_RE.test(text.trim());
}

const CITY_RE =
  /\b(remote|hybrid|on-?site|work from home|wfh|bengaluru|bangalore|mumbai|pune|hyderabad|delhi|noida|gurugram|gurgaon|chennai|kolkata|ahmedabad|jaipur|indore|kochi|chandigarh)\b/i;

/** Extract whatever job details are present in a free-text reply. */
export function extractJobSlotsFromText(text: string): ExtractedSlots {
  const slots: ExtractedSlots = {};
  const raw = String(text || '').trim();
  if (!raw || isSkip(raw)) return slots;

  const atMatch = raw.match(/\b(?:for|as)\s+(?:an?\s+)?(.+?)\s+(?:role\s+)?at\s+([A-Z][\w&.'’\- ]{1,60})/i)
    || raw.match(/^\s*(?:it'?s\s+)?(.+?)\s+at\s+([A-Z][\w&.'’\- ]{1,60})\s*[.!]?\s*$/i);
  if (atMatch) {
    slots.title = atMatch[1].trim().replace(/^(a|an|the)\s+/i, '');
    slots.company = atMatch[2].trim().replace(/[.,!]+$/, '');
  }

  const urlMatch = raw.match(/https?:\/\/[^\s)>\]]+/i);
  if (urlMatch) slots.applicationUrl = urlMatch[0];

  const cityMatch = raw.match(CITY_RE);
  if (cityMatch) {
    const found = cityMatch[1].toLowerCase();
    slots.location = found === 'bangalore' ? 'Bengaluru' : found === 'gurgaon' ? 'Gurugram' : found === 'wfh' ? 'Remote' : cityMatch[1].replace(/\b\w/g, (c) => c.toUpperCase());
  }

  const salaryMatch = raw.match(/(?:₹|rs\.?|inr|\$)\s*([\d,.]+)\s*(lpa|lakh|lakhs|k|per annum|pa)?/i);
  if (salaryMatch) {
    let n = Number(salaryMatch[1].replace(/,/g, ''));
    const unit = (salaryMatch[2] || '').toLowerCase();
    if (Number.isFinite(n)) {
      if (unit === 'lpa' || unit.startsWith('lakh')) n = n * 100000;
      else if (unit === 'k') n = n * 1000;
      slots.salaryMin = Math.round(n);
      slots.salaryMax = Math.round(n);
      slots.salaryCurrency = /^₹|rs|inr/.test((salaryMatch[0].match(/₹|rs|inr|\$/i) || [''])[0]) ? 'INR' : 'USD';
    }
  }

  if (/\bintern(ship)?\b/i.test(raw)) slots.employmentType = 'internship';
  else if (/\bpart[- ]?time\b/i.test(raw)) slots.employmentType = 'part-time';
  else if (/\bcontract(or)?\b/i.test(raw)) slots.employmentType = 'contract';
  else if (/\bfull[- ]?time\b/i.test(raw)) slots.employmentType = 'full-time';

  return slots;
}

export type FallbackIntent = {
  intent:
    | 'add_job'
    | 'list_jobs'
    | 'pending_followups'
    | 'statistics'
    | 'applied_count'
    | 'update_status'
    | 'delete_job'
    | 'find_pending'
    | 'smalltalk';
  args: Record<string, unknown>;
};

const STATUS_WORDS: Array<[RegExp, string]> = [
  [/\binterview(s|ing)?\b/i, 'interview'],
  [/\boffer\b/i, 'offer'],
  [/\breject(ed|ion)?\b/i, 'rejected'],
  [/\bwithdraw(n)?\b/i, 'withdrawn'],
  [/\bapplied\b/i, 'applied'],
  [/\bsaved?\b/i, 'saved'],
];

export function fallbackClassify(text: string): FallbackIntent {
  const raw = String(text || '').trim();

  if (/\b(add|create|save|new)\b.*\bjob\b/i.test(raw) || /^add job$/i.test(raw)) {
    return { intent: 'add_job', args: extractJobSlotsFromText(raw) };
  }
  if (/\b(delete|remove)\b/i.test(raw)) {
    return { intent: 'delete_job', args: { company: extractCompanyHint(raw) } };
  }
  if (/\b(update|change|set|mark)\b/i.test(raw)) {
    const status = STATUS_WORDS.find(([re]) => re.test(raw))?.[1];
    return { intent: 'update_status', args: { company: extractCompanyHint(raw), status } };
  }
  if (/\bfollow[- ]?ups?\b/i.test(raw)) return { intent: 'pending_followups', args: {} };
  if (/\b(how many|count).*(applied|applications)\b/i.test(raw)) return { intent: 'applied_count', args: {} };
  if (/\b(statistics|stats|summary|overview)\b/i.test(raw)) return { intent: 'statistics', args: {} };
  if (/\bpending\b/i.test(raw)) return { intent: 'find_pending', args: {} };
  if (/\b(show|list|see|view)\b.*\bjobs?\b/i.test(raw) || /\bmy jobs\b/i.test(raw)) {
    return { intent: 'list_jobs', args: {} };
  }
  return { intent: 'smalltalk', args: {} };
}

function extractCompanyHint(text: string): string {
  const cleaned = text
    .replace(/\b(update|change|set|mark|my|the|application|applied|to|as|for|delete|remove|job|please|status)\b/gi, ' ')
    .replace(/\b(saved|applied|interview|offer|rejected|withdrawn)\b/gi, ' ')
    .replace(/[^\w&.'’\- ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.split(' ').slice(0, 3).join(' ');
}
