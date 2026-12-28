// The 35 day board: a tick for a finished workout, a cross for a missed one. Planned rest days count as kept.
import { addDays, isoDay } from './supabase/functions/plan/rules.js';

export const BOARD = 35;
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

export function board({ start, today, workoutDays, workouts }) {
  const status = new Map(workouts.map((w) => [w.workout_date, w.status]));
  const first = workouts.filter((w) => w.status === 'done').map((w) => w.workout_date).sort()[0];
  const state = (date) => {
    if (status.get(date) === 'done') return 'done';
    if (date > today) return 'future';
    if (!workoutDays.includes(isoDay(date)) || status.get(date) === 'rest' || !first || date < first) return date === today && workoutDays.includes(isoDay(date)) && status.get(date) !== 'rest' ? 'today' : 'rest';
    return date === today ? 'today' : 'missed';
  };
  const from = start > today ? today : start;
  const blockStart = addDays(from, Math.floor(daysBetween(from, today) / BOARD) * BOARD);
  const tiles = Array.from({ length: BOARD }, (_, i) => ({ date: addDays(blockStart, i), state: state(addDays(blockStart, i)) }));
  let inARow = 0;
  for (let d = today; first && d >= first; d = addDays(d, -1)) {
    const s = state(d);
    if (s === 'missed') break;
    if (s === 'done') inARow += 1;
  }
  return { day: daysBetween(blockStart, today) + 1, tiles, inARow };
}

// Planned workout days with nothing recorded, from the first finished workout until yesterday
export function missedDays({ today, workoutDays, workouts }) {
  const recorded = new Set(workouts.map((w) => w.workout_date));
  const first = workouts.filter((w) => w.status === 'done').map((w) => w.workout_date).sort()[0];
  const missed = [];
  for (let d = first; d && d < today; d = addDays(d, 1)) if (workoutDays.includes(isoDay(d)) && !recorded.has(d)) missed.push(d);
  return missed;
}

// The latest planned workouts, so one missed day does not hide the rest: { did: 7, of: 10 }
export function lately({ today, workoutDays, workouts }, most = 10) {
  const days = [...workouts.filter((w) => w.status === 'done').map((w) => [w.workout_date, 1]),
    ...workouts.filter((w) => ['planned', 'started'].includes(w.status) && w.workout_date < today).map((w) => [w.workout_date, 0]),
    ...missedDays({ today, workoutDays, workouts }).map((d) => [d, 0])].sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, most);
  return { did: days.filter((d) => d[1]).length, of: days.length };
}
