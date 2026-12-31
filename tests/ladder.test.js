import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, painSkips, restFor, todayIn } from '../supabase/functions/plan/rules.js';
import { LADDERS, enough, forecast, isReached, keptOf, mostSets, movesFor, movesTo, pathOf, placeOf, readiness, setCount, skillFirst, skillOf, startLevel, startMoves, unitOf, usualMove } from '../supabase/functions/plan/ladder.js';
import { buildPlan } from '../supabase/functions/plan/planner.js';

const TODAY = todayIn('Africa/Johannesburg');
const ex = (name, targets, id = 'x') => ({ id, name, targets, unit: 'reps', position: 1 });
const did = (e, ago, more = {}) => ({ workout_date: addDays(TODAY, -ago), energy: 6, effort: 6, status: 'done', ...more,
  workout_sets: e.targets.map((planned, i) => ({ exercise_id: e.id, exercise_name: e.name, set_no: i + 1, planned, actual: more.actual?.[i] ?? planned })) });
const kinds = (e, o = {}) => movesFor(e, { days: 3, ...o }).map((m) => m.kind);
const ready = (e, workouts) => readiness(e, workouts, { days: 3, today: TODAY });
const settings = { workout_days: [1, 2, 3, 4, 5, 6, 7], timezone: 'Africa/Johannesburg' };

test('every ladder is in order and found by name', () => {
  const names = LADDERS.flat().map((s) => s.name);
  assert.equal(new Set(names).size, names.length);
  for (const s of LADDERS.flat()) { assert.equal(placeOf(s.name).step, s); assert.ok(s.low < s.high && enough(s) > s.low); assert.ok(s.name.length <= 60); }
  assert.equal(placeOf('push ups').step.name, 'Pushups');
  assert.equal(placeOf('Plank hold'), null);
  assert.deepEqual(LADDERS.map((l) => l.at(-1).name), ['One-arm pullups', 'Full planches', 'Pistol squats', 'V-sits', 'Raised one-leg glute bridges']);
  assert.deepEqual([pathOf('Pushups').steps.at(-1), pathOf('Pushups').later], ['One-arm pushups', ['Handstand pushups', 'Full planches']]);
  assert.deepEqual([pathOf('One-arm pushups').steps.at(-1), pathOf('Handstand pushups').steps.at(-1), pathOf('Handstand pushups').later], ['Handstand pushups', 'Full planches', []]);
  assert.deepEqual([pathOf('Squats').steps.at(-1), pathOf('Squats').later, pathOf('Plank').steps], ['Pistol squats', [], []]);
  assert.deepEqual([unitOf('L-sits'), unitOf('Pushups'), unitOf('Running', 'minutes')], ['seconds', 'reps', 'minutes']);
});

test('reps first, then sets up to four', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 7].map(mostSets), [4, 4, 4, 3, 2, 2]);
  assert.deepEqual(kinds(ex('Pushups', [6, 6])), ['rep']);
  assert.deepEqual(kinds(ex('Pushups', [6, 6]), { allowSet: true }), ['rep', 'set']);
  assert.deepEqual(kinds(ex('Pullups', [1, 1])), ['rep', 'set']); // so few reps that a set helps at once
  assert.deepEqual(kinds(ex('Pushups', [12, 12, 12])), ['set']);
  assert.deepEqual(kinds(ex('Pushups', [9, 9, 9, 9]), { goalReps: 30 }), ['rep']); // an own goal comes first
  assert.deepEqual(movesFor(ex('Pushups', [7, 6, 6]), { days: 3 })[0].targets, [7, 7, 7]);
  assert.deepEqual(movesFor(ex('Pullups', [4, 4]), { days: 3 })[0].targets, [5, 4]); // hard moves go up one set at a time
  assert.deepEqual(movesFor(ex('Pushups', [6, 6, 6]), { days: 3, easy: true })[0].targets, [7, 7, 7]);
  assert.deepEqual(movesFor(ex('Pushups', [6, 6]), { days: 3, did: [8, 15] })[0].targets, [8, 9]);
});

test('a skill starts as one small extra set and the normal sets stay', () => {
  const step = (e) => movesFor(e, { days: 3 }).find((m) => m.kind === 'step');
  assert.equal(step(ex('Pushups', [9, 9, 9, 8])), undefined);
  const first = step(ex('Pushups', [9, 9, 9, 9]));
  assert.deepEqual([first.targets, first.skill], [[9, 9, 9, 9], { name: 'Feet-raised pushups', targets: [5] }]);
  const grow = (targets, skill) => ({ ...ex('Pushups', targets), skill: { name: 'Feet-raised pushups', targets: skill } });
  assert.deepEqual(movesFor(grow([9, 9, 9, 9], [5]), { days: 3 }).map((m) => m.kind), ['rep', 'skill']);
  assert.deepEqual(movesFor(grow([9, 9, 9, 9], [5]), { days: 3 })[1].skill.targets, [6]);
  assert.deepEqual([step(grow([9, 9, 9, 9], [8])).targets, step(grow([9, 9, 9, 9], [8])).skill.targets], [[9, 9, 9], [8, 6]]); // one set changes over
  const over = step(grow([12], [8, 8, 8, 8]));
  assert.deepEqual([over.name, over.targets, over.skill], ['Feet-raised pushups', [8, 8, 8, 8], { name: 'Archer pushups', targets: [3] }]);
  assert.deepEqual([5, 6, 7].map((n) => skillFirst({ name: 'Feet-raised pushups', targets: [n] })), [false, false, true]);
  assert.equal(skillOf({ name: 'Squats', targets: [9], skill: { name: 'Archer pushups', targets: [3] } }), null); // renamed
  assert.equal(step(ex('One-arm pullups', [5, 5, 5, 5])), undefined);
});

test('one-arm, then handstand, then planche, with a set of each kept', () => {
  let e = { ...ex('Pushups', [6, 6]), skill: null };
  const order = [];
  for (let i = 0; i < 300; i++) {
    const m = usualMove(movesFor(e, { days: 3, allowSet: true }));
    if (!m) break;
    e = { ...e, name: m.name, targets: m.targets, skill: m.skill };
    for (const k of keptOf(e)) if (!order.includes(k.name)) order.push(k.name);
    assert.ok(setCount(e) <= 5, `${e.name} ${setCount(e)}`);
    assert.ok(keptOf(e).every((k) => k.targets.length === 1));
  }
  assert.deepEqual(order, ['One-arm pushups', 'Handstand pushups']);
  assert.deepEqual([e.name, e.skill.name, e.skill.targets.every((n) => n === 8)], ['Straddle planches', 'Full planches', true]);
});

test('from the first move to the last skill the number of sets never drops', () => {
  for (const [name, targets] of [['Pullups', [1, 1]], ['Squats', [12, 12]], ['Hanging leg raises', [6, 6]], ['Glute bridges', [10, 10]]]) {
    let e = ex(name, targets), sets = 2;
    for (let i = 0; i < 200; i++) {
      const m = usualMove(movesFor(e, { days: 3, allowSet: true }));
      if (!m) break;
      const now = setCount(m);
      assert.ok(now >= sets && now <= sets + 1 || !m.skill && now === 4, `${m.name} ${sets} to ${now}`);
      sets = now; e = { ...e, ...m };
    }
    assert.equal(e.name, LADDERS[placeOf(name).ladder].at(-1).name);
    assert.equal(e.skill, null);
  }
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
  const far = forecast(p, 78, 3);
  assert.deepEqual([far.name, far.skill.name], ['Feet-raised pushups', 'Archer pushups']);
  assert.ok(movesTo(p, far, 3) > 15 && movesTo(p, far, 3) <= 26);
  const daily = forecast(ex('Pushups', [9, 9]), 182, 7); // every day does not mean a planche in six months
  assert.ok(placeOf(daily.skill?.name ?? daily.name).i <= placeOf('One-arm pushups').i, JSON.stringify(daily));
  assert.equal(movesTo(p, { name: 'Pushups', targets: [6, 6] }, 3), 0);
  assert.ok(movesTo(p, { name: 'Pushups', targets: [30, 30] }, 3, true) > 15);
  assert.equal(movesTo(p, { name: 'Pushups', targets: [900, 900] }, 3, true), null);
  assert.equal(isReached(ex('Feet-raised pushups', [6, 6]), { name: 'Pushups', targets: [30, 30] }), true);
  const skill = (n) => ({ ...ex('Pushups', [9, 9, 9, 9]), skill: { name: 'Feet-raised pushups', targets: [n] } });
  assert.deepEqual([isReached(skill(5), skill(7)), isReached(skill(7), skill(7)), isReached(ex('Pushups', [12, 12, 12, 12]), skill(5))], [false, true, false]);
});

test('the plan moves up only on a full day, one new set at most, and never on a sore spot', async () => {
  const a = ex('Pushups', [6, 6], 'a'), b = ex('Squats', [12, 12], 'b');
  const history = [2, 4, 9, 16].map((n) => { const x = did(a, n), y = did(b, n); return { ...x, workout_sets: [...x.workout_sets, ...y.workout_sets] }; });
  const plan = (input, askAI = null, workouts = history) => buildPlan({ settings: { ...settings }, exercises: [a, b], workouts }, input, askAI);
  settings.workout_days = [1, 2, 3, 4, 5, 6, 7];
  let p = await plan({ energy: 6 });
  assert.deepEqual(p.moves.map((m) => [m.name, m.kind, m.targets]), [['Pushups', 'rep', [7, 7]], ['Squats', 'rep', [13, 13]]]); // seven days: two sets is plenty
  assert.match(p.reason, /ready for more: Pushups 7 and 7, Squats 13 and 13/);
  assert.deepEqual(p.workout_sets.map((s) => s.planned), [7, 7, 13, 13]);
  assert.deepEqual((await plan({ energy: 3 })).moves, []);
  assert.deepEqual((await plan({ energy: 6, note: 'sore shoulder' })).moves.map((m) => m.exercise_id), ['b']);
  const ai = (move, reason) => async (c) => ({ reason, bonus_exercise: 0, exercises: c.exercises.map((e) => ({ number: e.number, skip: false, move, rest_seconds: 90 })) });
  p = await plan({ energy: 6 }, ai('rep', 'Pushups go to 7 and 7 today.'));
  assert.deepEqual([p.source, p.reason, p.moves.length], ['ai', 'Pushups go to 7 and 7 today.', 2]);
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
  assert.deepEqual(p.moves.map((m) => [m.kind, m.targets]), [['set', [1, 1, 1]], ['rep', [7, 7]]]);
  p = await buildPlan({ settings: three, exercises: [a, b], workouts: [20, 22, 24].map(both) }, { energy: 9 }, null);
  assert.deepEqual([p.moves, p.workout_sets.map((s) => s.planned)], [[], [1, 1, 4, 4]]);
  assert.match(p.reason, /Welcome back. After 20 days/);
});

test('the plan puts the skill set last, then first, and leaves it out on a light day', async () => {
  const today = new Date(TODAY + 'T00:00:00Z').getUTCDay() || 7;
  const three = { ...settings, workout_days: [today, (today + 1) % 7 + 1, (today + 3) % 7 + 1] };
  const plan = (e, input, workouts = []) => buildPlan({ settings: three, exercises: [e], workouts }, input, null);
  const names = (p) => p.workout_sets.map((s) => `${s.exercise_name} ${s.planned}`);
  const e = { ...ex('Pushups', [9, 9, 9, 9]), skill: null };
  const opened = await plan(e, { energy: 6 }, [2, 4].map((n) => did(e, n)));
  assert.deepEqual(names(opened), ['Pushups 9', 'Pushups 9', 'Pushups 9', 'Pushups 9', 'Feet-raised pushups 5']);
  assert.deepEqual([opened.moves[0].kind, opened.moves[0].old_skill, opened.moves[0].skill.targets], ['step', null, [5]]);
  assert.match(opened.reason, /ready for more: Feet-raised pushups 5/);
  const strong = { ...e, skill: { name: 'Feet-raised pushups', targets: [7] } };
  assert.equal(names(await plan(strong, { energy: 6 }))[0], 'Feet-raised pushups 7');
  assert.deepEqual(names(await plan(strong, { energy: 3 })), Array(4).fill('Pushups 6'));
  const w = (n, last = 7) => { const x = did(e, n); x.workout_sets.push({ exercise_id: 'x', exercise_name: 'Feet-raised pushups', set_no: 5, planned: 7, actual: last }); return x; };
  assert.deepEqual((await plan(strong, { energy: 6 }, [w(2), w(4)])).moves[0].skill.targets, [8]);
  assert.deepEqual((await plan(strong, { energy: 6 }, [w(2, 5), w(4)])).moves, []); // a missed skill set waits
  const holds = { ...ex('Hanging leg raises', [9, 9, 9, 9]), skill: { name: 'Tuck L-sits', targets: [5] } };
  assert.deepEqual((await plan(holds, { energy: 6 })).workout_sets.map((s) => s.unit), ['reps', 'reps', 'reps', 'reps', 'seconds']);
});

test('kept skills are in the plan, have to be done, and hurt with the rest', async () => {
  const today = new Date(TODAY + 'T00:00:00Z').getUTCDay() || 7;
  const three = { ...settings, workout_days: [today, (today + 1) % 7 + 1, (today + 3) % 7 + 1] };
  const e = { ...ex('Pike pushups', [7, 7, 7]), skill: { name: 'Raised pike pushups', targets: [4], kept: [{ name: 'One-arm pushups', targets: [5] }] } };
  const plan = (input, workouts = []) => buildPlan({ settings: three, exercises: [e], workouts }, input, null);
  const names = (p) => p.workout_sets.map((s) => `${s.exercise_name} ${s.planned}`);
  const p = await plan({ energy: 6 });
  assert.deepEqual(names(p), ['Pike pushups 7', 'Pike pushups 7', 'Pike pushups 7', 'One-arm pushups 5', 'Raised pike pushups 4']);
  assert.equal(names(await plan({ energy: 3 })).length, 3);
  assert.equal((await plan({ energy: 6, note: 'my wrist hurts' })).status, 'rest');
  const w = (ago, miss) => ({ workout_date: addDays(TODAY, -ago), energy: 6, effort: 6, status: 'done', workout_sets: p.workout_sets.map((s) => ({ ...s, actual: miss && s.exercise_name === miss ? 1 : s.planned })) });
  const good = await plan({ energy: 6 }, [w(2), w(4), w(6)]);
  assert.deepEqual([good.moves[0].kind, good.moves[0].skill], ['skill', { name: 'Raised pike pushups', targets: [5], kept: [{ name: 'One-arm pushups', targets: [5] }] }]);
  assert.deepEqual((await plan({ energy: 6 }, [w(2, 'One-arm pushups'), w(4), w(6)])).moves, []);
  assert.ok(painSkips('sore shoulder', [ex('Tuck planches', [5], 't')]).has('t'));
});

test('the AI reads the last six finished workouts, however often someone trains', async () => {
  const e = ex('Pushups', [6, 6]);
  const read = async (every, more = []) => { let c; await buildPlan({ settings, exercises: [e], workouts: [...more, ...Array.from({ length: 20 }, (_, i) => did(e, every * (i + 1)))] }, { energy: 6 }, async (x) => { c = x; throw new Error('down'); }); return c.last_6_workouts.map((w) => w.date); };
  assert.deepEqual(await read(1), [6, 5, 4, 3, 2, 1].map((n) => addDays(TODAY, -n)));
  assert.equal((await read(3, [did(e, 1, { status: 'planned' })])).at(-1), addDays(TODAY, -3));
});

test('bridges rest briefly, and a sore spot also stops the skill', () => {
  assert.equal(restFor(ex('Glute bridges', [10, 10])).kind, 'light');
  assert.equal(restFor(ex('Feet-raised pushups', [6, 6])).kind, 'medium'); // "raised" is not a leg raise
  assert.equal(restFor(ex('Archer pushups', [8])).kind, 'hard');
  const g = ex('Glute bridges', [10, 10], 'g');
  for (const note of ['my knee hurts', 'lower back pain', 'sore glutes', 'glute bridges hurt']) assert.ok(painSkips(note, [g]).has('g'), note);
  assert.ok(!painSkips('sore shoulder', [g]).has('g'));
  assert.ok(painSkips('my wrist hurts', [ex('L-sits', [9], 'l')]).has('l'));
});

test('a new person starts below what they can do', () => {
  const at = (name, most) => { const s = startLevel(name, most); return `${s.name} ${s.targets.join(' ')}`; };
  assert.deepEqual([0, 2, 6].map((n) => at('Pullups', n)), ['Feet-assisted pullups 5 5', 'Slow lowering pullups 3 3', 'Pullups 4 4']);
  assert.deepEqual([0, 5, 8, 40].map((n) => at('Pushups', n)), ['Wall pushups 8 8', 'Raised pushups 8 8', 'Pushups 6 6', 'Pushups 12 12']);
  assert.deepEqual([at('Squats', 3), at('Hanging leg raises', 0), at('Glute bridges', 0)], ['Chair squats 8 8', 'Lying leg raises 8 8', 'Glute bridges 5 5']);
  for (const { name, top } of startMoves) for (let n = 0; n <= top; n++) assert.ok(placeOf(startLevel(name, n).name), name);
});
