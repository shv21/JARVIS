/**
 * Natural-language scheduling for reminders and tasks.
 * Times are interpreted in the server's local time zone (your computer clock).
 */

export type ParsedSchedule = { at: Date; recurrence: string | null };

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

export function parseNaturalTime(input: string, now: Date = new Date()): ParsedSchedule | null {
  const text = String(input || '').toLowerCase();
  if (!text.trim()) return null;

  let recurrence: string | null = null;
  if (/\bevery\s+day\b|\bdaily\b/.test(text)) recurrence = 'daily';
  else if (/\bevery\s+week\b|\bweekly\b/.test(text)) recurrence = 'weekly';
  else if (/\bevery\s+weekday\b/.test(text)) recurrence = 'weekdays';
  else if (/\bevery\s+month\b|\bmonthly\b/.test(text)) recurrence = 'monthly';
  else if (/\bevery\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/.test(text)) recurrence = 'weekly';

  const at = new Date(now);
  let matched = false;

  // Relative durations: "in 30 minutes", "in 2 hours", "in 3 days"
  const relative = text.match(/\bin\s+(\d{1,3})\s*(minutes?|mins?|hours?|hrs?|days?|weeks?)\b/);
  if (relative) {
    const n = Number(relative[1]);
    const unit = relative[2];
    if (/^min/.test(unit)) at.setMinutes(at.getMinutes() + n);
    else if (/^h/.test(unit)) at.setHours(at.getHours() + n);
    else if (/^d/.test(unit)) at.setDate(at.getDate() + n);
    else at.setDate(at.getDate() + n * 7);
    matched = true;
  } else if (/\btomorrow\b/.test(text)) {
    at.setDate(at.getDate() + 1);
    at.setHours(9, 0, 0, 0);
    matched = true;
  } else if (/\btonight\b/.test(text)) {
    at.setHours(20, 0, 0, 0);
    matched = true;
  } else if (/\btoday\b/.test(text)) {
    matched = true;
  } else if (/\bnext\s+week\b/.test(text)) {
    at.setDate(at.getDate() + 7);
    at.setHours(9, 0, 0, 0);
    matched = true;
  } else {
    const weekday = text.match(/\b(?:every\s+|next\s+|on\s+|this\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/);
    if (weekday) {
      const target = WEEKDAYS.indexOf(weekday[1]);
      let delta = (target - at.getDay() + 7) % 7;
      if (delta === 0) delta = 7;
      at.setDate(at.getDate() + delta);
      at.setHours(9, 0, 0, 0);
      matched = true;
    }
  }

  // Explicit clock time: "at 9", "at 9:30 pm", "6pm"
  const clock = text.match(/\bat\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/) || text.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/);
  if (clock) {
    let hours = Number(clock[1]);
    const minutes = Number(clock[2] || 0);
    const meridiem = clock[3];
    if (meridiem === 'pm' && hours < 12) hours += 12;
    if (meridiem === 'am' && hours === 12) hours = 0;
    if (hours <= 23 && minutes <= 59) {
      at.setHours(hours, minutes, 0, 0);
      matched = true;
    }
  }

  if (!matched && recurrence) {
    at.setHours(9, 0, 0, 0);
    if (at.getTime() <= now.getTime()) at.setDate(at.getDate() + 1);
    return { at, recurrence };
  }
  if (!matched) return null;
  return { at, recurrence };
}

/** Next occurrence of a recurring schedule. */
export function nextOccurrence(from: Date, recurrence: string): Date {
  const next = new Date(from);
  switch (recurrence) {
    case 'weekdays':
      do {
        next.setDate(next.getDate() + 1);
      } while (next.getDay() === 0 || next.getDay() === 6);
      return next;
    case 'weekly':
      next.setDate(next.getDate() + 7);
      return next;
    case 'monthly':
      next.setMonth(next.getMonth() + 1);
      return next;
    case 'daily':
    default:
      next.setDate(next.getDate() + 1);
      return next;
  }
}
