import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, painSkips, restFor, todayIn } from '../supabase/functions/plan/rules.js';
import { LADDERS, forecast, isReached, mostSets, movesFor, movesTo, placeOf, readiness } from '../supabase/functions/plan/ladder.js';
import { buildPlan } from '../supabase/functions/plan/planner.js';

const TODAY = todayIn('Africa/Johannesburg');
const ex = (name, targets, id = 'x') => ({ id, name, targets, unit: 'reps', position: 1 });
const did = (e, ago, more = {}) => ({ workout_date: addDays(TODAY, -ago), energy: 6, effort: 6, status: 'done', ...more,
  workout_sets: e.targets.map((planned, i) => ({ exercise_id: e.id, exercise_name: e.name, set_no: i + 1, planned, actual: more.actual?.[i] ?? planned })) });
const kinds = (e, o = {}) => movesFor(e, { days: 3, ...o }).map((m) => m.kind);
const ready = (e, workouts) => readiness(e, workouts, { days: 3, today: TODAY });
const settings = { workout_days: [1, 2, 3, 4, 5, 6, 7], timezone: 'Africa/Johannesburg' };

test('every ladder is in order and found by name', () => {
  for (const l of LADDERS) for (const s of l.steps) { assert.equal(placeOf(s.name).step, s); assert.ok(s.low < s.high); assert.ok(l.match.test(s.name)); }
  assert.equal(placeOf('push ups').step.name, 'Pushups');
  assert.equal(placeOf('Backpack squats, 10 kg').kg, 10);
  assert.equal(placeOf('Plank hold'), null);
});

test('reps first, then a set, then a harder version, then weight', () => {
  assert.deepEqual([1, 2, 3, 5, 7].map(mostSets), [4, 4, 3, 2, 2]);
  assert.deepEqual(kinds(ex('Pushups', [6, 6])), ['rep']);
  assert.deepEqual(kinds(ex('Pushups', [6, 6]), { allowSet: true }), ['rep', 'set']);
  assert.deepEqual(kinds(ex('Pullups', [1, 1])), ['rep', 'set']); // so few reps that a set helps at once
  assert.deepEqual(kinds(ex('Pushups', [12, 12])), ['set']);
  const up = movesFor(ex('Pushups', [12, 12, 12]), { days: 3 });
  assert.deepEqual(up, [{ kind: 'step', name: 'Feet-raised pushups', targets: [6, 6, 6] }]);
  assert.equal(movesFor(ex('Pause squats', [15, 15, 15]), { days: 3 })[0].name, 'Backpack squats, 5 kg');
  assert.equal(movesFor(ex('Backpack squats, 5 kg', [20, 20, 20]), { days: 3 })[0].name, 'Backpack squats, 10 kg');
  assert.deepEqual(kinds(ex('Backpack squats, 30 kg', [20, 20, 20])), []);
  assert.deepEqual(kinds(ex('Pushups', [12, 12, 12]), { goalReps: 30 }), ['rep']); // an own goal keeps the exercise
  assert.deepEqual(movesFor(ex('Pushups', [7, 6]), { days: 3 })[0].targets, [7, 7]);
  assert.deepEqual(movesFor(ex('Pushups', [6, 6]), { days: 3, easy: true })[0].targets, [7, 7]);
  assert.deepEqual(movesFor(ex('Pushups', [6, 6]), { days: 3, did: [8, 15] })[0].targets, [8, 9]);
});

test('moving up takes good workouts at the same numbers', () => {
  const p = ex('Pushups', [6, 6]), pull = ex('Pullups', [1, 1]);
  assert.equal(ready(p, [did(p, 2)]).ready, false);
  assert.equal(ready(p, [did(p, 2), did(p, 4)]).ready, true);
  assert.equal(ready(p, [did(p, 2, { effort: 2 })]).ready, true);            // it was easy
  assert.equal(ready(p, [did(p, 2, { effort: 9 }), did(p, 4)]).ready, false); // it was too hard
  assert.equal(ready(p, [did(p, 2, { actual: [6, 5] }), did(p, 4)]).ready, false);
  assert.equal(ready(p, [did(p, 2, { energy: 3 }), did(p, 4), did(p, 6)]).ready, true); // light days neither help nor hurt
  assert.equal(ready(p, [did(ex('Pushups', [5, 5]), 2), did(ex('Pushups', [5, 5]), 4)]).ready, false);
  assert.equal(ready(pull, [did(pull, 2), did(pull, 4)]).ready, false);       // hard moves wait for three
  assert.equal(ready(pull, [did(pull, 2), did(pull, 4), did(pull, 6)]).ready, true);
  assert.ok(ready(p, [2, 6, 10, 14].map((n) => did(p, n))).moves.some((m) => m.kind === 'set'));
  assert.ok(!ready(p, [2, 6].map((n) => did(p, n))).moves.some((m) => m.kind === 'set'));
});

test('looking ahead', () => {
  const p = ex('Pushups', [6, 6]);
  assert.deepEqual(forecast(p, 26, 3), { name: 'Feet-raised pushups', targets: [9, 9, 8] });
  assert.equal(movesTo(p, forecast(p, 26, 3), 3), 26);
  assert.equal(movesTo(p, { name: 'Pushups', targets: [6, 6] }, 3), 0);
  assert.ok(movesTo(p, { name: 'Pushups', targets: [30, 30] }, 3, true) > 40);
  assert.equal(movesTo(p, { name: 'Pushups', targets: [900, 900] }, 3, true), null);
  assert.equal(isReached(ex('Feet-raised pushups', [6, 6]), { name: 'Pushups', targets: [30, 30] }), true);
  assert.equal(isReached(ex('Backpack squats, 5 kg', [20, 20]), { name: 'Backpack squats, 10 kg', targets: [10, 10] }), false);
});

test('the plan moves up only on a full day, one new set at most, and never on a sore spot', async () => {
  const a = ex('Pushups', [6, 6], 'a'), b = ex('Squats', [12, 12], 'b');
  const history = [2, 4, 9, 16].map((n) => { const x = did(a, n), y = did(b, n); return { ...x, workout_sets: [...x.workout_sets, ...y.workout_sets] }; });
  const plan = (input, askAI = null, workouts = history) => buildPlan({ settings: { ...settings }, exercises: [a, b], workouts }, input, askAI);
  settings.workout_days = [1, 2, 3, 4, 5, 6, 7];
  let p = await plan({ energy: 6 });
  assert.deepEqual(p.moves.map((m) => [m.name, m.kind, m.targets]), [['Pushups', 'rep', [7, 6]], ['Squats', 'rep', [13, 12]]]); // seven days: two sets is plenty
  assert.match(p.reason, /ready for more: Pushups 7 and 6, Squats 13 and 12/);
  assert.deepEqual(p.workout_sets.map((s) => s.planned), [7, 6, 13, 12]);
  assert.deepEqual((await plan({ energy: 3 })).moves, []);
  assert.deepEqual((await plan({ energy: 6, note: 'sore shoulder' })).moves.map((m) => m.exercise_id), ['b']);
  const ai = (move, reason) => async (c) => ({ reason, bonus_exercise: 0, exercises: c.exercises.map((e) => ({ number: e.number, skip: false, move, rest_seconds: 90 })) });
  p = await plan({ energy: 6 }, ai('rep', 'Pushups go to 7 and 6 today.'));
  assert.deepEqual([p.source, p.reason, p.moves.length], ['ai', 'Pushups go to 7 and 6 today.', 2]);
  p = await plan({ energy: 6 }, ai('step', 'Do 50 pushups today.')); // not allowed and not true
  assert.deepEqual([p.moves[0].kind, p.reason.includes('50')], ['rep', false]);
  assert.deepEqual((await plan({ energy: 6 }, ai('hold', 'Same again.'), history.slice(0, 2))).moves, []);
  assert.equal((await plan({ energy: 6 }, ai('hold', 'Same again.'))).moves.length, 2); // it cannot wait for ever
});

test('one new set in a workout, and a light start after two weeks away', async () => {
  const today = new Date(TODAY + 'T00:00:00Z').getUTCDay() || 7;
  const three = { ...settings, workout_days: [today, (today + 1) % 7 + 1, (today + 3) % 7 + 1] };
  const a = ex('Pullups', [1, 1], 'a'), b = ex('Pushups', [6, 6], 'b');
  const both = (n) => ({ ...did(a, n), workout_sets: [...did(a, n).workout_sets, ...did(b, n).workout_sets] });
  let p = await buildPlan({ settings: three, exercises: [a, b], workouts: [2, 5, 9, 16].map(both) }, { energy: 7 }, null);
  assert.deepEqual(p.moves.map((m) => [m.kind, m.targets]), [['set', [1, 1, 1]], ['rep', [7, 6]]]);
  p = await buildPlan({ settings: three, exercises: [a, b], workouts: [20, 22, 24].map(both) }, { energy: 9 }, null);
  assert.deepEqual([p.moves, p.workout_sets.map((s) => s.planned)], [[], [1, 1, 4, 4]]);
  assert.match(p.reason, /Welcome back. After 20 days/);
});

test('glute bridges have two-leg steps, a short rest and stop for knee or back pain', () => {
  assert.equal(movesFor(ex('Glute bridges', [20, 20, 20]), { days: 3 })[0].name, 'Pause glute bridges');
  assert.equal(movesFor(ex('Feet-raised glute bridges', [15, 15, 15]), { days: 3 })[0].name, 'Backpack glute bridges, 5 kg');
  assert.equal(restFor(ex('Glute bridges', [10, 10])).kind, 'light');
  assert.equal(restFor(ex('Feet-raised pushups', [6, 6])).kind, 'medium'); // "raised" is not a leg raise
  const g = ex('Glute bridges', [10, 10], 'g');
  for (const note of ['my knee hurts', 'lower back pain', 'sore glutes', 'glute bridges hurt']) assert.ok(painSkips(note, [g]).has('g'), note);
  assert.ok(!painSkips('sore shoulder', [g]).has('g'));
});
