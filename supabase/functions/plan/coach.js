// The six month goal and the advice on settings. Used by the Edge Function and by the page.
// The AI estimates, this code sets the limits: never faster than +1 rep a week for one exercise.
import { addDays, todayIn } from './rules.js';

const DAY = 86400000;
const MONTH = 30.44;
export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
export const sum = (list) => list.reduce((a, b) => a + b, 0);

const average = (list) => (list.length ? Math.round(sum(list) / list.length) : null);

export function addMonths(date, n) {
  const d = new Date(date + 'T00:00:00Z');
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString().slice(0, 10);
}

// Extra reps go to the lowest set first, the same way the app adds them
export function withExtra(targets, extra) {
  const sets = [...targets];
  for (let i = 0; i < extra; i++) sets[sets.indexOf(Math.min(...sets))] += 1;
  return sets;
}

export const mostExtra = (month) => Math.floor((month * MONTH) / 7);

// Six growing totals inside the limit, whatever the AI said
export function limitMonths(months) {
  if (!Array.isArray(months) || months.length !== 6 || !months.every(Number.isInteger)) throw new Error('bad months');
  let before = 0;
  return months.map((n, i) => (before = Math.min(mostExtra(i + 1), Math.max(before, n))));
}

export const ownGoal = (targets, reps) => targets.map(() => reps);

// The day a goal is reached at the estimated pace. null when that is years away or there is no pace.
export function goalDate({ now, estimate, goal, today, end }) {
  const left = Math.max(1, daysBetween(today, end));
  const missing = sum(goal.map((g, i) => Math.max(0, g - now[i])));
  const perDay = (sum(estimate) - sum(now)) / left;
  if (!missing) return today;
  const days = Math.ceil(missing / perDay);
  return perDay > 0 && days <= 1100 ? addDays(today, days) : null;
}

const ROUGH = [2, 3, 5, 6, 8, 9]; // used until the AI has answered

// Extra reps by the end date, read off a six month estimate that starts today
export function extraByEnd(months, today, end) {
  const left = Math.min(6, Math.max(0, daysBetween(today, end) / MONTH));
  const whole = Math.floor(left);
  const from = whole ? months[whole - 1] : 0;
  return Math.round(from + ((months[Math.min(5, whole)] ?? from) - from) * (left - whole));
}

// `estimates` maps an exercise id to six monthly totals. The goal itself stays fixed, only the estimate moves.
export function buildGoal(old, exercises, today, estimates = new Map(), note = '') {
  const fresh = !old || old.end_date <= today;
  const start_date = fresh ? today : old.start_date;
  const end_date = fresh ? addMonths(today, 6) : old.end_date;
  const items = exercises.map((e) => {
    const months = estimates.get(e.id) ?? ROUGH;
    const before = old?.items.find((i) => i.exercise_id === e.id);
    const same = !fresh && before?.start.length === e.targets.length;
    // A goal the person set stays until they change it, also in the next six months or with another number of sets
    const item = same ? before : before?.own ? { exercise_id: e.id, since: today, start: e.targets, goal: ownGoal(e.targets, before.goal[0]), own: true } : { exercise_id: e.id, since: today, start: e.targets, goal: withExtra(e.targets, extraByEnd(months, today, end_date)) };
    return { ...item, estimate: withExtra(e.targets, extraByEnd(months, today, end_date)) };
  });
  return { start_date, end_date, items, note };
}

export function goalNeedsUpdate(goal, exercises, today) {
  return !goal || goal.end_date <= today || daysBetween(goal.updated_at.slice(0, 10), today) >= 7
    || exercises.length !== goal.items.length
    || exercises.some((e) => !goal.items.some((i) => i.exercise_id === e.id && i.start.length === e.targets.length));
}

async function ok(query) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}

export async function makeGoal(db, askAI) {
  const [settings, exercises, workouts, old, events] = await Promise.all([
    ok(db.from('settings').select('workout_days, timezone').single()),
    ok(db.from('exercises').select('id, name, unit, targets, position').eq('active', true).order('position')),
    ok(db.from('workouts').select('workout_date, energy, status, effort, workout_sets(exercise_id, planned, actual)').order('workout_date', { ascending: false }).limit(40)),
    ok(db.from('goals').select('*').maybeSingle()),
    ok(db.from('progress_events').select('exercise_id, event_date')),
  ]);
  if (!exercises.length) throw new Error('Add an exercise in Settings first');
  const today = todayIn(settings.timezone);
  if (!goalNeedsUpdate(old, exercises, today)) return;
  const done = workouts.filter((w) => w.status === 'done' && w.workout_date >= addDays(today, -56));
  const answer = await askAI({
    today, workout_days_per_week: settings.workout_days.length,
    most_extra_reps_by_month: [1, 2, 3, 4, 5, 6].map(mostExtra),
    last_8_weeks: {
      workouts_done: done.length,
      average_how_hard_0_easy_10_too_hard: average(done.map((w) => w.effort).filter((n) => n != null)),
      average_energy: average(done.map((w) => w.energy)),
    },
    exercises: exercises.map((e, i) => {
      const sets = done.flatMap((w) => w.workout_sets).filter((s) => s.exercise_id === e.id);
      return {
        number: i + 1, name: e.name, unit: e.unit, reps_now: e.targets, persons_goal: old?.items.find((i) => i.exercise_id === e.id && i.own)?.goal ?? null,
        sets_finished: sets.filter((s) => s.actual >= s.planned).length, sets_planned: sets.length,
        times_it_went_up: events.filter((g) => g.exercise_id === e.id).length,
      };
    }),
  });
  const estimates = new Map(exercises.map((e, i) => {
    const rows = answer.exercises.filter((r) => r.number === i + 1);
    if (rows.length !== 1) throw new Error('missing or repeated exercise');
    return [e.id, limitMonths(rows[0].extra_reps_by_month)];
  }));
  const note = String(answer.note ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
  await ok(db.from('goals').upsert({ ...buildGoal(old, exercises, today, estimates, note), updated_at: new Date().toISOString() }));
}

// ---- Advice on settings ----
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function dayProblems(days) {
  if (days.length === 7) return ['There is no rest day. Muscles get stronger while they rest.'];
  const pairs = days.filter((d) => days.includes((d % 7) + 1)).sort().map((d) => `${DAYS[d - 1]} and ${DAYS[d % 7]}`);
  return pairs.length ? [`${pairs.join(', ')} are back to back. The same exercises need a day of rest in between.`] : [];
}

// What to warn about before saving. Lowering numbers is always fine.
export function settingsProblems(before, after) {
  const problems = [];
  if (JSON.stringify([...before.days].sort()) !== JSON.stringify([...after.days].sort())) problems.push(...dayProblems(after.days));
  for (const e of after.exercises) {
    const old = before.exercises.find((x) => x.id === e.id);
    if (!old) continue;
    if (e.targets.length > old.targets.length) problems.push(`${e.name} gets more sets than before.`);
    else if (sum(e.targets) > sum(old.targets)) problems.push(`${e.name} goes up by hand. The app adds reps when your finished workouts show you are ready.`);
  }
  return problems;
}
