// The six month goal and the advice on settings. Used by the Edge Function and by the page.
// The AI estimates the pace, the ladder in ladder.js turns that into numbers.
import { addDays, isoDay, restFor, todayIn } from './rules.js';
import { forecast, isReached, limitPace, skillOf, unitOf, usualPace } from './ladder.js';

const DAY = 86400000;
export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
export const sum = (list) => list.reduce((a, b) => a + b, 0);

const average = (list) => (list.length ? Math.round(sum(list) / list.length) : null);

// ---- The end goal: a number of workouts, about six months, and where each exercise is by then ----
const WEEKS = 26;
export const ownGoal = (targets, reps) => targets.map(() => reps);
export const goalDone = (goal, workouts) => (goal ? workouts.filter((w) => w.status === 'done' && w.workout_date >= goal.start_date).length : 0);
// The full page stays until the day after the last box is ticked, then a new goal starts
export const goalFinished = (goal, workouts, today) => !!goal?.total && goalDone(goal, workouts) >= goal.total
  && !workouts.some((w) => w.status === 'done' && w.workout_date >= today);

// The day of the workout that is `count` workouts away, if every planned day is used
export function dateAfter(count, workoutDays, today) {
  if (!workoutDays.length) return null;
  const weeks = Math.floor(Math.max(0, count - 1) / workoutDays.length);
  let date = addDays(today, weeks * 7), left = Math.max(1, count) - weeks * workoutDays.length;
  while (left > 0) { date = addDays(date, 1); if (workoutDays.includes(isoDay(date))) left -= 1; }
  return date;
}

// Goals from before the skill sets are worked out again once
export const goalFits = (item) => !!item?.pace && 'skill' in item;

// `paces` maps an exercise id to the workouts it needs for each move up. The goal itself stays fixed, only the estimate moves.
export function buildGoal(old, exercises, { today, workoutDays, workouts = [], paces = new Map(), note = '' }) {
  const fresh = !old?.total || goalFinished(old, workouts, today);
  const days = Math.max(1, workoutDays.length);
  const start_date = old && !goalFinished(old, workouts, today) ? old.start_date : today;
  const total = fresh ? WEEKS * days : old.total;
  const left = Math.max(1, total - goalDone({ start_date }, workouts));
  const items = exercises.map((e) => {
    const before = old?.items.find((i) => i.exercise_id === e.id);
    const pace = limitPace(paces.get(e.id) ?? before?.pace, e);
    if (!fresh && goalFits(before)) return { ...before, pace };
    const kept = !fresh && before?.start_name ? { since: before.since, start_name: before.start_name, start: before.start } : { since: fresh ? start_date : today, start_name: e.name, start: e.targets };
    const base = { exercise_id: e.id, ...kept, pace, skill: null };
    // A goal the person set stays until they change it
    if (before?.own && !isReached(e, { name: before.name ?? e.name, targets: before.goal }, true)) return { ...base, name: before.name ?? e.name, goal: before.goal, own: true };
    const end = forecast(e, Math.max(1, Math.round(left / pace)), days);
    return { ...base, name: end.name, skill: end.skill, goal: ownGoal(end.targets, Math.round(sum(end.targets) / end.targets.length)) }; // the same reps in every set reads easier
  });
  return { start_date, end_date: dateAfter(left, workoutDays.length ? workoutDays : [1], today), total, items, note };
}

export function goalNeedsUpdate(goal, exercises, today, workouts = []) {
  return !goal?.total || goalFinished(goal, workouts, today) || daysBetween(goal.updated_at.slice(0, 10), today) >= 7
    || exercises.length !== goal.items.length
    || exercises.some((e) => !goal.items.some((i) => i.exercise_id === e.id && goalFits(i)));
}

async function ok(query) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}

export async function makeGoal(db, askAI) {
  const [settings, exercises, workouts, old, events] = await Promise.all([
    ok(db.from('settings').select('workout_days, timezone').single()),
    ok(db.from('exercises').select('id, name, unit, targets, skill, position').eq('active', true).order('position')),
    ok(db.from('workouts').select('workout_date, energy, status, effort, workout_sets(exercise_id, planned, actual)').order('workout_date', { ascending: false }).limit(200)),
    ok(db.from('goals').select('*').maybeSingle()),
    ok(db.from('progress_events').select('exercise_id, event_date')),
  ]);
  if (!exercises.length) throw new Error('Add an exercise in Settings first');
  const today = todayIn(settings.timezone);
  if (!goalNeedsUpdate(old, exercises, today, workouts)) return;
  const done = workouts.filter((w) => w.status === 'done' && w.workout_date >= addDays(today, -56));
  const answer = await askAI({
    today, workout_days_per_week: settings.workout_days.length,
    last_8_weeks: {
      workouts_done: done.length,
      average_how_hard_0_easy_10_too_hard: average(done.map((w) => w.effort).filter((n) => n != null)),
      average_energy: average(done.map((w) => w.energy)),
    },
    exercises: exercises.map((e, i) => {
      const sets = done.flatMap((w) => w.workout_sets).filter((s) => s.exercise_id === e.id);
      return {
        number: i + 1, name: e.name, unit: unitOf(e.name, e.unit), reps_now: e.targets, skill_set: skillOf(e), how_demanding: restFor(e).kind,
        fastest_pace: limitPace(1, e), usual_pace: usualPace(e), slowest_pace: 10,
        sets_finished: sets.filter((s) => s.actual >= s.planned).length, sets_planned: sets.length,
        times_it_went_up: events.filter((g) => g.exercise_id === e.id).length,
      };
    }),
  });
  const paces = new Map(exercises.map((e, i) => {
    const rows = answer.exercises.filter((r) => r.number === i + 1);
    if (rows.length !== 1) throw new Error('missing or repeated exercise');
    return [e.id, rows[0].workouts_per_move_up];
  }));
  const note = String(answer.note ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
  await ok(db.from('goals').upsert({ ...buildGoal(old, exercises, { today, workoutDays: settings.workout_days, workouts, paces, note }), updated_at: new Date().toISOString() }));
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
