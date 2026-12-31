// When the next reminder comes. The database decides what is really sent (due_reminders in schema.sql), this only tells the person.
import { addDays, isoDay } from './supabase/functions/plan/rules.js';

// `time` is now, as HH:MM. `finished` means today is already done, started or a rest day.
export function nextReminder(s, today, time, finished = false) {
  const at = s.remind_at.slice(0, 5), again = s.remind_again?.slice(0, 5);
  for (let i = finished ? 1 : 0; i <= 30; i++) {
    const date = addDays(today, i);
    if (s.remind_from && date < s.remind_from) continue;
    const times = s.workout_days.includes(isoDay(date)) ? [at, again] : s.remind_rest ? [at] : [];
    const next = times.find((t) => t && (i > 0 || t > time));
    if (next) return { date, time: next };
  }
  return null;
}
// The second reminder starts three hours after the first, or as late as the day allows
export const secondTime = (at) => { const h = Number(at.slice(0, 2)) + 3; return h < 24 ? `${String(h).padStart(2, '0')}${at.slice(2, 5)}` : '23:30'; };
