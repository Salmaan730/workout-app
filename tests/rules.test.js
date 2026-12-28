import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, bandFor, checkAnswer, isoDay, limitRest, nextWorkoutDate, painSkips, restFor, setsFor, todayIn } from '../supabase/functions/plan/rules.js';
import { buildPlan, makePlan } from '../supabase/functions/plan/planner.js';

const EX = [['Pullups', [1, 1]], ['Pushups', [6, 6]], ['Squats', [12, 12]], ['Hanging leg raises', [6, 6]]]
  .map(([name, targets], i) => ({ id: 'e' + (i + 1), name, targets, unit: 'reps' }));
const names = (note) => EX.filter((e) => painSkips(note, EX).has(e.id)).map((e) => e.name);
const good = (move = 'hold', extra = {}) => ({
  reason: 'Same as last time.', bonus_exercise: 0,
  exercises: EX.map((e, i) => ({ number: i + 1, skip: false, move, rest_seconds: 90 })), ...extra,
});

test('bands', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((e) => bandFor(e)), [0, 1, 1, 2, 2, 3, 3, 3, 4, 4, 4]);
  assert.equal(bandFor(9, 'harder'), 4);
  assert.equal(bandFor(3, 'harder'), 3);
  assert.equal(bandFor(6, 'easier'), 2);
  assert.equal(bandFor(1, 'easier'), 1);
  for (const bad of [-1, 11, 2.5, '3', null]) assert.throws(() => bandFor(bad));
});

test('numbers', () => {
  assert.deepEqual(EX.map((e) => setsFor(e.targets, 1)), [[1], [3], [6], [3]]);
  assert.deepEqual(EX.map((e) => setsFor(e.targets, 2)), [[1, 1], [4, 4], [8, 8], [4, 4]]);
  assert.deepEqual(setsFor([7, 6], 3), [7, 6]);
  assert.deepEqual(setsFor([10, 10], 2), [7, 7]);
});

test('dates', () => {
  assert.equal(todayIn('Africa/Johannesburg', new Date('2026-12-27T22:30:00Z')), '2026-12-28');
  assert.equal(isoDay('2026-12-27'), 7);
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(nextWorkoutDate('2026-12-27', [1, 3, 5]), '2026-12-28');
  assert.equal(nextWorkoutDate('2027-01-01', [1, 3, 5]), '2027-01-04');
  assert.equal(nextWorkoutDate('2027-01-01', []), null);
});

test('pain', () => {
  assert.deepEqual(names('sore shoulder'), ['Pullups', 'Pushups', 'Hanging leg raises']);
  assert.deepEqual(names('leg raises hurt'), ['Squats', 'Hanging leg raises']); // "leg" also rests squats, on the safe side
  assert.deepEqual(names('my knee hurts'), ['Squats']);
  assert.deepEqual(names('push-ups hurt'), ['Pushups']);
  assert.deepEqual(names('shoulder fine, knee aching'), ['Squats']);
  assert.deepEqual(names('shoulder is not sore anymore'), []);
  assert.deepEqual(names('tired legs'), []);
  assert.deepEqual(names(''), []);
});

test('bad AI answers are refused', () => {
  assert.equal(checkAnswer(good(), EX, '').reason, 'Same as last time.');
  assert.throws(() => checkAnswer(null, EX, ''));
  assert.throws(() => checkAnswer(good('hold', { reason: '' }), EX, ''));
  assert.throws(() => checkAnswer(good('hold', { exercises: [] }), EX, ''));
  const skipped = good(); skipped.exercises[0] = { number: 1, skip: true, move: 'hold' };
  assert.throws(() => checkAnswer(skipped, EX, ''));
  assert.ok(checkAnswer(skipped, EX, 'elbow is bust').skip.has('e1'));
  const allowed = new Map([['e2', new Map([['hold', null], ['rep', { kind: 'rep' }]])]]);
  assert.equal(checkAnswer(good('rep'), EX, '', allowed).picks.size, 1);
  assert.equal(checkAnswer(good('step'), EX, '', allowed).picks.size, 0); // not allowed, so not used
});

// A tiny stand-in for the database
function fakeDb(workouts = []) {
  const saved = [];
  const table = (rows) => {
    const q = { select: () => q, eq: (k, v) => (k === 'status' && (rows = rows.filter((r) => r[k] === v)), q), gte: () => q,
      lt: (k, v) => ((rows = rows.filter((r) => r[k] < v)), q), order: () => q, limit: () => q,
      single: () => Promise.resolve({ data: rows[0] }), maybeSingle: () => Promise.resolve({ data: rows[0] ?? null }), then: (f) => Promise.resolve({ data: rows }).then(f) };
    return q;
  };
  return { saved,
    from: (t) => table({ settings: [{ workout_days: [1, 2, 3, 4, 5, 6, 7], timezone: 'Africa/Johannesburg' }], exercises: EX, workouts, goals: [] }[t]),
    rpc: (_, args) => (saved.push(args.p), Promise.resolve({ data: 'id' })) };
}
const today = todayIn('Africa/Johannesburg');
const planned = (more) => ({ workout_date: today, energy: 6, note: null, adjusted: null, status: 'planned', workout_sets: [], ...more });

test('energy 0 never calls the AI', async () => {
  const db = fakeDb();
  await makePlan(db, { energy: 0 }, () => assert.fail('AI was called'));
  assert.equal(db.saved[0].source, 'rest');
  assert.deepEqual(db.saved[0].workout_sets, []);
});

test('good answer is used, failed or wrong answer falls back', async () => {
  let db = fakeDb();
  await makePlan(db, { energy: 8 }, async () => good('hold', { bonus_exercise: 3 }));
  assert.equal(db.saved[0].source, 'ai');
  assert.equal(db.saved[0].bonus_exercise_id, 'e3');
  for (const ask of [async () => { throw new Error('down'); }, async () => ({ reason: 'x', exercises: [] })]) {
    db = fakeDb();
    await makePlan(db, { energy: 3 }, ask);
    assert.equal(db.saved[0].source, 'fallback');
    assert.deepEqual(db.saved[0].workout_sets.map((s) => s.planned), [1, 1, 4, 4, 8, 8, 4, 4]);
  }
});

test('change once, never after starting, pain still skipped', async () => {
  const db = fakeDb([planned()]);
  await makePlan(db, { adjusted: 'easier' }, null);
  assert.equal(db.saved[0].workout_sets[2].planned, 4);
  await assert.rejects(makePlan(fakeDb([planned({ adjusted: 'easier' })]), { adjusted: 'easier' }, null));
  await assert.rejects(makePlan(fakeDb([planned({ status: 'started' })]), { energy: 5 }, null));
  const sore = fakeDb();
  await makePlan(sore, { energy: 5, note: 'sore shoulder' }, null);
  assert.deepEqual(sore.saved[0].skipped, ['Pullups', 'Pushups', 'Hanging leg raises']);
});

test('works from the phone copy with no database', async () => {
  const data = { settings: { workout_days: [1, 2, 3, 4, 5, 6, 7], timezone: 'Africa/Johannesburg' }, exercises: EX,
    workouts: [{ workout_date: addDays(today, -2), energy: 6, status: 'done', workout_sets: [{ exercise_id: 'e2', set_no: 1, planned: 6, actual: 6 }] }] };
  const plan = await buildPlan(data, { energy: 3, note: '' }, null);
  assert.equal(plan.workout_date, today);
  assert.equal(plan.status, 'planned');
  assert.equal(plan.workout_sets.length, 8);
  assert.match(plan.reason, /Last time you did 6 in total, today is 34/);
});

test('tiredness never skips an exercise, unclear complaints may', () => {
  const skipped = (note) => checkAnswer({ exercises: EX.map((e, i) => ({ number: i + 1, skip: i === 0, move: 'hold', rest_seconds: 90 })), bonus_exercise: 0, reason: 'x' }, EX, note).skip.size;
  for (const note of ['I feel tired', 'legs are tired', 'my shoulder is not sore', 'did not sleep', '']) assert.throws(() => skipped(note), /without pain/, note);
  for (const note of ['my shoulder feels unstable', 'my back is tight', 'something wrong with my elbow', 'tired, and my knee hurts']) assert.equal(skipped(note), 1, note);
  assert.ok(painSkips('my back is tight', EX).size > 0);
  assert.ok(painSkips('shoulder feels unstable', EX).size > 0);
  assert.equal(painSkips('I feel tired', EX).size, 0);
});

test('rest fits the exercise and the AI stays inside the limits', () => {
  const pull = restFor({ name: 'Pullups', targets: [1, 1], unit: 'reps' }), squat = restFor({ name: 'Squats', targets: [12, 12], unit: 'reps' });
  assert.equal(pull.usual, 120);
  assert.equal(squat.usual, 90);
  assert.equal(restFor({ name: 'Plank', targets: [1], unit: 'minutes' }).usual, 60);
  assert.equal(restFor({ name: 'Squats', targets: [12, 12], unit: 'reps' }, { effort: 9 }).usual, 120);
  assert.equal(limitRest(9999, squat), 150);
  assert.equal(limitRest(0, pull), 90);
  assert.equal(limitRest(100, squat), 105);
  for (const bad of [undefined, null, 'x', NaN]) assert.equal(limitRest(bad, squat), 90);
});

test('a trial plan saves nothing', async () => {
  const rows = { settings: { workout_days: [], timezone: 'Africa/Johannesburg' }, exercises: EX.map((e, i) => ({ ...e, position: i + 1 })), workouts: [], goals: null };
  const db = { from: (t) => { const q = { then: (f, r) => Promise.resolve({ data: rows[t], error: null }).then(f, r) }; for (const m of ['select', 'eq', 'order', 'limit', 'single', 'maybeSingle']) q[m] = () => q; return q; }, rpc: () => assert.fail('saved') };
  const plan = await makePlan(db, { energy: 6, note: '' }, async (c) => ({ exercises: c.exercises.map((e) => ({ number: e.number, skip: false, move: 'hold', rest_seconds: 999 })), bonus_exercise: 0, reason: 'x' }), true);
  assert.deepEqual(plan.workout_sets.filter((s) => s.set_no === 1).map((s) => s.rest), [180, 150, 150, 180]);
});
