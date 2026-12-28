import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGoal, dateAfter, dayProblems, goalDone, goalNeedsUpdate, makeGoal, ownGoal, settingsProblems } from '../supabase/functions/plan/coach.js';

const EX = [{ id: 'a', name: 'Pushups', targets: [6, 6] }, { id: 'b', name: 'Pullups', targets: [1, 1] }];

const MWF = [1, 3, 5];
const done = (n, from = '2026-12-28') => Array.from({ length: n }, (_, i) => ({ status: 'done', workout_date: dateAfter(i + 1, MWF, from) }));

test('the date of a workout further on', () => {
  assert.equal(dateAfter(1, MWF, '2026-12-28'), '2026-12-30');
  assert.equal(dateAfter(3, MWF, '2026-12-28'), '2027-01-04');
  assert.equal(dateAfter(78, MWF, '2026-12-28'), '2027-06-28');
  assert.equal(dateAfter(1, [1], '2026-12-28'), '2027-01-04');
  assert.equal(dateAfter(5, [], '2026-12-28'), null);
});

test('the goal stays, counts every workout, and starts again when it is full', () => {
  const first = buildGoal({ start_date: '2026-12-28', items: [{ exercise_id: 'a', goal: [9, 9], start: [6, 6] }] }, EX, { today: '2026-12-29', workoutDays: MWF });
  assert.deepEqual([first.total, first.start_date], [78, '2026-12-28']); // a goal from before the ladder keeps its first day
  const before = { ...first, updated_at: '2026-12-29T10:00:00Z', items: first.items.map(({ skill, ...i }) => ({ ...i, since: '2026-12-28' })) };
  assert.equal(goalNeedsUpdate(before, EX, '2026-12-30'), true); // made before the skill sets
  assert.deepEqual(buildGoal(before, EX, { today: '2026-12-30', workoutDays: MWF }).items.map((i) => [i.since, 'skill' in i]), [['2026-12-28', true], ['2026-12-28', true]]);
  const saved = { ...first, updated_at: '2026-12-29T10:00:00Z' };
  assert.equal(goalDone(saved, [{ status: 'done', workout_date: '2026-12-28' }, { status: 'started', workout_date: '2026-12-29' }]), 1);
  assert.equal(goalNeedsUpdate(saved, EX, '2027-01-03'), false);
  assert.equal(goalNeedsUpdate(saved, EX, '2027-01-05'), true);
  assert.equal(goalNeedsUpdate(saved, EX.slice(1), '2026-12-30'), true);
  const later = buildGoal(saved, [{ ...EX[0], targets: [8, 7] }, EX[1], { id: 'c', name: 'Dips', targets: [3] }], { today: '2027-03-29', workoutDays: MWF, workouts: done(20), paces: new Map([['a', 7]]) });
  assert.deepEqual(later.items[0].goal, first.items[0].goal);
  assert.equal(later.items[0].pace, 7);
  assert.equal(later.items[2].since, '2027-03-29');
  assert.equal(later.total, 78);
  const full = done(78), last = full.at(-1).workout_date;
  assert.equal(goalNeedsUpdate({ ...saved, updated_at: last }, EX, last, full), false); // the full page stays that day
  assert.equal(buildGoal(saved, EX, { today: '2027-07-01', workoutDays: MWF, workouts: full }).start_date, '2027-07-01');
});

test('the AI goal is limited and saved, a wrong answer saves nothing', async () => {
  const saved = [];
  const rows = { settings: { workout_days: [1, 3, 5], timezone: 'Africa/Johannesburg' }, exercises: EX, workouts: [], goals: null, progress_events: [] };
  const db = { from: (t) => { const q = { then: (f, r) => Promise.resolve({ data: rows[t], error: null }).then(f, r), upsert: (v) => { saved.push(v); return Promise.resolve({ error: null }); } };
    for (const m of ['select', 'eq', 'order', 'limit', 'single', 'maybeSingle']) q[m] = () => q; return q; } };
  await makeGoal(db, async (c) => { assert.equal(c.exercises.length, 2); return { note: ' ok  then ', exercises: [1, 2].map((number) => ({ number, workouts_per_move_up: 0 })) }; });
  assert.deepEqual(saved[0].items.map((i) => i.pace), [2, 3]); // never faster than the rules allow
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

test('a goal the person sets stays', () => {
  const start = buildGoal(null, EX, { today: '2026-12-28', workoutDays: MWF });
  const own = { ...start, items: start.items.map((i) => (i.exercise_id === 'a' ? { ...i, name: 'Pushups', goal: ownGoal(i.start, 20), own: true } : i)) };
  assert.deepEqual(buildGoal(own, EX, { today: '2027-02-01', workoutDays: MWF, workouts: done(9) }).items[0].goal, [20, 20]);
  const next = buildGoal(own, [{ ...EX[0], targets: [9, 9, 9] }, EX[1]], { today: '2027-07-01', workoutDays: MWF, workouts: done(78) }).items[0];
  assert.deepEqual([next.goal, next.own, next.since], [[20, 20], true, '2027-07-01']);
});
