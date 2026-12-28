// How an exercise gets harder: more reps, then more sets, then a harder version or a little weight.
// The code decides what is allowed, the AI picks from that. Where the rules come from:
// - About 10 sets a week for each muscle builds muscle well, and gains start from about 4 (ACSM 2026, Pelland 2026).
// - Stopping with 1 to 3 good reps left works about as well as going to the limit (ACSM 2026, Robinson 2024).
// - Adding reps works about as well as adding weight for beginners (Plotkin 2022, Chaves 2024), and going up beats staying the same (Kassiano 2026).
// - The exact numbers for moving up (such as 3 sets of 12) are coaching convention, not proven numbers.
import { bandFor, daysApart, restFor } from './rules.js';

export const LADDERS = [
  { match: /pull.?up|chin.?up/i, steps: [
    { name: 'Feet-assisted pullups', low: 5, high: 10, how: 'Keep your feet on a chair and help only as much as you need.' },
    { name: 'Slow lowering pullups', low: 3, high: 5, how: 'Step up until your chin is over the bar, then lower for 3 to 5 seconds.' },
    { name: 'Pullups', low: 3, high: 8 },
    { name: 'Slow pullups', low: 4, high: 8, how: 'Pull up as usual, then lower for 3 seconds.' },
    { name: 'Backpack pullups', low: 4, high: 8, kg: 2, how: 'Wear a snug backpack with this weight in it.' }] },
  { match: /push.?up|press.?up/i, steps: [
    { name: 'Wall pushups', low: 8, high: 15, how: 'Stand and push away from a wall.' },
    { name: 'Raised pushups', low: 8, high: 12, how: 'Put your hands on a sturdy table or chair that cannot slide.' },
    { name: 'Knee pushups', low: 8, high: 12, how: 'Knees on the floor, body straight from knees to head.' },
    { name: 'Pushups', low: 6, high: 12 },
    { name: 'Feet-raised pushups', low: 6, high: 12, how: 'Put your feet on a low step, about 30 cm high.' },
    { name: 'Backpack pushups', low: 6, high: 12, kg: 3, how: 'Feet on the floor, wearing a snug backpack with this weight in it.' }] },
  { match: /squat/i, steps: [
    { name: 'Chair squats', low: 8, high: 15, how: 'Sit down to a chair with control, then stand up.' },
    { name: 'Squats', low: 10, high: 20 },
    { name: 'Slow squats', low: 8, high: 15, how: 'Take 3 seconds to go down, then stand up as usual.' },
    { name: 'Pause squats', low: 8, high: 15, how: 'Take 3 seconds down and stay 2 seconds at the bottom.' },
    { name: 'Backpack squats', low: 10, high: 20, kg: 5, how: 'Wear a snug backpack with this weight in it.' }] },
  { match: /(leg|knee).?raise/i, steps: [
    { name: 'Lying leg raises', low: 8, high: 15, how: 'Lie on your back, legs up, lower back flat on the floor.' },
    { name: 'Hanging knee raises', low: 6, high: 12, how: 'Hang from the bar and lift your knees to your hips.' },
    { name: 'Hanging leg raises', low: 6, high: 12 },
    { name: 'Slow hanging leg raises', low: 6, high: 15, how: 'Lift as usual, then lower for 3 seconds without swinging.' }] },
  { match: /bridge/i, steps: [
    { name: 'Glute bridges', low: 10, high: 20, how: 'Lie on your back, knees bent, feet flat. Push through your heels, lift your hips and squeeze.' },
    { name: 'Pause glute bridges', low: 8, high: 15, how: 'Lift your hips and hold for 3 seconds at the top.' },
    { name: 'Feet-raised glute bridges', low: 8, high: 15, how: 'Put both heels on a low step or sofa that cannot slide, then lift your hips.' },
    { name: 'Backpack glute bridges', low: 10, high: 20, kg: 5, how: 'Rest a backpack with this weight on your hips and hold it still.' }] },
];
const OTHER = { low: 5, high: 20 };
const MOST_KG = 30;
const bare = (name) => name.toLowerCase().replace(/,.*$/, '').replace(/[^a-z]/g, '').replace(/s$/, '');

// Where an exercise stands: its name is its place on the ladder
export function placeOf(name) {
  for (const [l, ladder] of LADDERS.entries()) {
    const i = ladder.steps.findIndex((s) => bare(s.name) === bare(name));
    if (i >= 0) return { ladder: l, i, step: ladder.steps[i], last: i === ladder.steps.length - 1, kg: Number(name.match(/([\d.]+) kg$/)?.[1] ?? 0) };
  }
  return null;
}

export function howTo(name, targets = []) {
  const place = placeOf(name);
  if (place?.step.name === 'Pullups' && targets.length && Math.max(...targets) <= 2) return 'After each set, step up on a chair and lower yourself slowly, twice. It builds the strength for more pullups.';
  return place?.step.how ?? '';
}

// Three days a week makes 3 sets the top, about 9 sets a week for each exercise
export const mostSets = (days) => Math.min(4, Math.max(2, Math.floor(10 / Math.max(1, days))));

function harder(e) {
  const place = placeOf(e.name);
  if (!place) return null;
  const { steps } = LADDERS[place.ladder];
  const next = place.last ? place.step : steps[place.i + 1];
  if (place.last && (!next.kg || place.kg >= MOST_KG)) return null;
  const name = next.kg ? `${next.name}, ${(place.last ? place.kg : 0) + next.kg} kg` : next.name;
  return { kind: 'step', name, targets: e.targets.map(() => next.low) };
}

// What is allowed next for { name, targets, unit }. `goalReps` keeps someone on a move until their own goal is reached.
export function movesFor(e, { days, allowSet = false, easy = false, did = [], goalReps = 0 }) {
  const high = Math.max(goalReps, (placeOf(e.name)?.step ?? OTHER).high);
  const t = e.targets;
  const top = t.every((n) => n >= high);
  const room = t.length < mostSets(days) && e.unit !== 'minutes';
  const out = [];
  if (!top) {
    // More reps than planned were done, so start from those, at most 3 higher at once
    const shown = t.map((n, i) => Math.max(n, Math.min(did[i] ?? 0, n + 3, high)));
    const low = Math.min(...t);
    const more = shown.some((n, i) => n > t[i]) ? shown : t.map((n, i) => (easy ? Math.min(Math.max(n, high), n + 1) : i === t.indexOf(low) ? n + 1 : n));
    out.push({ kind: 'rep', name: e.name, targets: more });
  }
  if (room && (allowSet || top || Math.max(...t) <= 3)) out.push({ kind: 'set', name: e.name, targets: [...t, Math.min(...t)] });
  if (top && !room) { const next = harder(e); if (next) out.push(next); }
  return out;
}
// Used when the AI cannot be reached, and for estimates
export const usualMove = (moves) => moves.find((m) => m.kind === 'step') ?? moves.find((m) => m.kind === 'set') ?? moves[0] ?? null;

// How close an exercise is to going up, read from the finished workouts
export function readiness(e, workouts, { days, today, goalReps = 0 }) {
  const full = workouts.filter((w) => w.status === 'done' && bandFor(w.energy, w.adjusted) >= 3)
    .map((w) => ({ w, sets: w.workout_sets.filter((s) => s.exercise_id === e.id).sort((a, b) => a.set_no - b.set_no) }))
    .filter((x) => x.sets.length).sort((a, b) => (a.w.workout_date < b.w.workout_date ? 1 : -1));
  let clean = 0;
  for (const { w, sets } of full) { // only workouts at today's numbers count, finished and not too hard
    const same = sets.length >= e.targets.length && sets.every((s, i) => s.exercise_name === e.name && s.planned >= (e.targets[i] ?? 0));
    if (!same || sets.some((s) => (s.actual ?? 0) < s.planned) || (w.effort ?? 5) >= 9) break;
    clean += 1;
  }
  const last = clean ? full[0] : null;
  const did = last?.sets.map((s) => s.actual) ?? [];
  const easy = !!last && ((last.w.effort ?? 5) <= 3 || did.every((n, i) => n > (e.targets[i] ?? n)));
  let setsSince = null; // the first day in a row with this many sets
  for (const { w, sets } of full) { if (sets.length !== e.targets.length) break; setsSince = w.workout_date; }
  // Tendons get used to work more slowly than muscles, so the hard moves wait one workout longer
  const need = (restFor(e).kind === 'hard' ? 3 : 2) - (easy ? 1 : 0);
  const moves = movesFor(e, { days, easy, did, goalReps, allowSet: !!setsSince && daysApart(setsSince, today) >= 14 });
  return { clean, need, ready: clean >= need && moves.length > 0, mayWait: clean < need + 2, moves, next: usualMove(moves) };
}

// ---- Looking ahead ----
export const usualPace = (e) => (restFor(e).kind === 'hard' ? 5 : 3); // workouts for each move up
export const limitPace = (n, e) => Math.min(10, Math.max(restFor(e).kind === 'hard' ? 3 : 2, Number.isInteger(n) ? n : usualPace(e)));

const ahead = (e, i, days, goalReps = 0) => usualMove(movesFor(e, { days, allowSet: i >= 4, goalReps }));
export function forecast(e, count, days) {
  let x = e;
  for (let i = 0; i < count; i++) { const m = ahead(x, i, days); if (!m) break; x = { ...x, name: m.name, targets: m.targets }; }
  return { name: x.name, targets: x.targets };
}

export function isReached(e, goal) {
  if (bare(e.name) !== bare(goal.name)) {
    const a = placeOf(e.name), b = placeOf(goal.name);
    return !!a && !!b && a.ladder === b.ladder && a.i > b.i;
  }
  const kg = [placeOf(e.name)?.kg ?? 0, placeOf(goal.name)?.kg ?? 0];
  if (kg[0] !== kg[1]) return kg[0] > kg[1];
  return e.targets.length >= goal.targets.length && goal.targets.every((n, i) => e.targets[i] >= n);
}

// Moves up from here to the goal. null when it is out of sight.
export function movesTo(e, goal, days, own = false) {
  let x = e;
  for (let i = 0; i <= 300; i++) {
    if (isReached(x, goal)) return i;
    const m = ahead(x, i, days, own && bare(x.name) === bare(goal.name) ? Math.max(...goal.targets) : 0);
    if (!m) return null;
    x = { ...x, name: m.name, targets: m.targets };
  }
  return null;
}
