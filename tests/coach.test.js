import test from 'node:test';
import assert from 'node:assert/strict';
import { addMonths, buildGoal, dayProblems, extraByEnd, goalDate, goalNeedsUpdate, limitMonths, makeGoal, ownGoal, settingsProblems, withExtra } from '../supabase/functions/plan/coach.js';

const EX = [{ id: 'a', name: 'Pushups', targets: [6, 6] }, { id: 'b', name: 'Pullups', targets: [1, 1] }];

test('months and extra reps', () => {
  assert.equal(addMonths('2026-12-28', 6), '2027-06-28');
  assert.equal(addMonths('2026-08-31', 6), '2027-02-28');
  assert.deepEqual(withExtra([6, 6], 3), [8, 7]);
  assert.deepEqual(withExtra([5], 2), [7]);
  assert.deepEqual(limitMonths([1, 2, 3, 4, 5, 6]), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(limitMonths([99, 0, 99, 99, 99, 99]), [4, 4, 13, 17, 21, 26]); // +1 a week at most, never down
  for (const bad of [null, [1, 2], [1, 2, 3, 4, 5, 'x']]) assert.throws(() => limitMonths(bad));
  assert.equal(extraByEnd([1, 2, 3, 4, 5, 6], '2026-12-28', '2027-06-28'), 6);
  assert.equal(extraByEnd([1, 2, 3, 4, 5, 6], '2027-06-28', '2027-06-28'), 0);
  assert.equal(extraByEnd([2, 4, 6, 8, 10, 12], '2027-03-28', '2027-06-28'), 6);
});

test('the goal stays, the estimate moves', () => {
  const first = buildGoal(null, EX, '2026-12-28', new Map([['a', [1, 2, 3, 4, 5, 6]], ['b', [0, 0, 1, 1, 2, 2]]]), 'hi');
  assert.equal(first.end_date, '2027-06-28');
  assert.deepEqual(first.items.map((i) => i.goal), [[9, 9], [2, 2]]);
  const saved = { ...first, updated_at: '2026-12-28T10:00:00Z' };
  assert.equal(goalNeedsUpdate(saved, EX, '2027-01-03'), false);
  assert.equal(goalNeedsUpdate(saved, EX, '2027-01-04'), true);
  assert.equal(goalNeedsUpdate(saved, EX.slice(1), '2026-12-29'), true);
  const later = buildGoal(saved, [{ ...EX[0], targets: [8, 7] }, EX[1], { id: 'c', name: 'Dips', targets: [3] }], '2027-03-28', new Map([['a', [2, 4, 6, 6, 6, 6]]]));
  assert.deepEqual(later.items[0].goal, [9, 9]);
  assert.deepEqual(later.items[0].estimate, [11, 10]);
  assert.equal(later.items[2].since, '2027-03-28');
  assert.equal(later.start_date, '2026-12-28');
  assert.equal(buildGoal(saved, EX, '2027-06-28').start_date, '2027-06-28');
});

test('the AI goal is limited and saved, a wrong answer saves nothing', async () => {
  const saved = [];
  const rows = { settings: { workout_days: [1, 3, 5], timezone: 'Africa/Johannesburg' }, exercises: EX, workouts: [], goals: null, progress_events: [] };
  const db = { from: (t) => { const q = { then: (f, r) => Promise.resolve({ data: rows[t], error: null }).then(f, r), upsert: (v) => { saved.push(v); return Promise.resolve({ error: null }); } };
    for (const m of ['select', 'eq', 'order', 'limit', 'single', 'maybeSingle']) q[m] = () => q; return q; } };
  await makeGoal(db, async (c) => { assert.equal(c.exercises.length, 2); return { note: ' ok  then ', exercises: [1, 2].map((number) => ({ number, extra_reps_by_month: [50, 50, 50, 50, 50, 50] })) }; });
  assert.deepEqual(saved[0].items[0].goal, [19, 19]);
  assert.equal(saved[0].note, 'ok then');
  await assert.rejects(makeGoal(db, async () => ({ note: '', exercises: [] })));
  assert.equal(saved.length, 1);
});

test('advice on settings', () => {
  assert.deepEqual(dayProblems([1, 3, 5]), []);
  assert.match(dayProblems([1, 2, 5])[0], /^Monday and Tuesday are/);
  assert.match(dayProblems([1, 4, 7])[0], /^Sunday and Monday are/);
  assert.match(dayProblems([1, 2, 3, 4, 5, 6, 7])[0], /no rest day/);
  const before = { days: [1, 3, 5], exercises: EX };
  assert.deepEqual(settingsProblems(before, { days: [5, 3, 1], exercises: EX }), []);
  assert.deepEqual(settingsProblems(before, { days: [1, 3], exercises: [{ ...EX[0], targets: [5, 5] }, { name: 'New', targets: [9] }] }), []);
  assert.equal(settingsProblems(before, { days: [1, 2], exercises: [{ ...EX[0], targets: [7, 6] }, { ...EX[1], targets: [1, 1, 1] }] }).length, 3);
});

test('a goal the person sets stays, and the date is honest', () => {
  const start = buildGoal(null, EX, '2026-12-28');
  const own = { ...start, updated_at: '2026-12-28T10:00:00Z', items: start.items.map((i) => (i.exercise_id === 'a' ? { ...i, goal: ownGoal(i.start, 20), own: true } : i)) };
  assert.deepEqual(buildGoal(own, EX, '2027-02-01').items[0].goal, [20, 20]);
  const next = buildGoal(own, [{ ...EX[0], targets: [9, 9, 9] }, EX[1]], '2027-06-28').items[0];
  assert.deepEqual([next.goal, next.own, next.since], [[20, 20, 20], true, '2027-06-28']);
  const at = (goal, estimate) => goalDate({ now: [6, 6], goal, estimate, today: '2026-12-28', end: '2027-06-28' });
  assert.equal(at([9, 9], [9, 9]), '2027-06-28');
  assert.equal(at([12, 12], [9, 9]), '2027-12-27');
  assert.equal(at([6, 6], [9, 9]), '2026-12-28');
  assert.equal(at([500, 500], [9, 9]), null);
  assert.equal(at([9, 9], [6, 6]), null);
});
