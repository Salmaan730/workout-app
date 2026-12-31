// buildPlan makes today's plan from data already in memory, so the page can use it offline.
// makePlan is the Edge Function's version: load, build with the AI, save.
import { BANDS, bandFor, checkAnswer, daysApart, isoDay, limitRest, painSkips, restFor, setsFor, todayIn } from './rules.js';
import { keptOf, moveWords, placeOf, readiness, setCount, skillFirst, skillOf, unitOf, usualMove } from './ladder.js';

async function ok(query) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}

// Today's sets of one exercise. The skill set needs fresh muscles, so a light day leaves it out.
function rowsFor(e, band) {
  const rows = (x, amounts) => amounts.map((planned) => ({ name: x.name, planned }));
  const skill = band >= 3 ? skillOf(e) : null;
  const normal = rows(e, setsFor(e.targets, band)), extra = skill ? rows(skill, skill.targets) : [];
  const kept = band >= 3 ? keptOf(e).flatMap((k) => rows(k, k.targets)) : [];
  return skill && skillFirst(skill) ? [...extra, ...normal, ...kept] : [...normal, ...kept, ...extra];
}

const sum = (list) => list.reduce((a, b) => a + b, 0);

function describe(w) {
  const by = {};
  for (const s of [...w.workout_sets].sort((a, b) => a.position - b.position || a.set_no - b.set_no)) {
    const row = (by[s.exercise_name] ??= { planned: [], actual: [] });
    row.planned.push(s.planned);
    row.actual.push(s.actual);
  }
  return { date: w.workout_date, energy: w.energy, note: w.note, how_hard_it_felt: w.effort ?? null, status: w.status, exercises: by };
}

// `askAI` is null when there is no AI: offline, or a rest day.
export async function buildPlan({ settings, exercises, workouts, goal = null }, input, askAI) {
  const today = todayIn(settings.timezone);
  if (!settings.workout_days.includes(isoDay(today))) throw new Error('Today is not a workout day');
  if (!exercises.length) throw new Error('Add an exercise in Settings first');

  const past = workouts.filter((w) => w.workout_date < today).sort((a, b) => (a.workout_date < b.workout_date ? -1 : 1));
  const recent = past.filter((w) => w.status === 'done').slice(-6); // what the AI reads: enough to judge by, and it keeps the question short
  const last = past.findLast((w) => w.status === 'done');
  const current = workouts.find((w) => w.workout_date === today);
  if (current && !['planned', 'rest'].includes(current.status)) throw new Error('You already started today\'s workout');

  let { energy, note, adjusted = null } = input;
  if (adjusted) {
    if (!['easier', 'harder'].includes(adjusted)) throw new Error('Unknown change');
    if (current?.status !== 'planned' || current.adjusted) throw new Error('You can only change the plan once');
    ({ energy, note } = current);
  }
  note = typeof note === 'string' ? note.trim().slice(0, 300) : '';
  // After two weeks or more without training, the first workout is a lighter one
  const away = last ? daysApart(last.workout_date, today) : 0;
  const back = away >= 14 && bandFor(energy, adjusted) > 2;
  const band = back ? 2 : bandFor(energy, adjusted);

  let source = band === 0 ? 'rest' : 'fallback';
  let reason = 'Rest day. Recovery counts too.';
  let skip = new Set();
  let bonusId = null;
  const lastSets = (e) => last?.workout_sets.filter((s) => s.exercise_id === e.id).sort((a, b) => a.set_no - b.set_no) ?? [];
  const limits = new Map(exercises.map((e) => [e.id, restFor(e,
    { effort: last?.effort, missed: lastSets(e).some((s) => (s.actual ?? 0) < s.planned) })]));
  let rest = new Map();

  // What may get harder today: only on a full day, and only after enough good workouts at the same numbers
  const days = settings.workout_days.length;
  const own = (e) => goal?.items?.find((i) => i.exercise_id === e.id && i.own && i.name === e.name)?.goal ?? [0];
  const ready = new Map(exercises.map((e) => [e.id, readiness(e, past, { days, today, goalReps: Math.max(...own(e)) })]));
  const allowed = new Map(exercises.map((e) => {
    const r = ready.get(e.id);
    const up = band >= 3 && r.ready ? r.moves.map((m) => [m.kind, m]) : [];
    return [e.id, new Map([...(!up.length || r.mayWait ? [['hold', null]] : []), ...up])];
  }));
  let picks = new Map();

  if (band > 0) {
    skip = painSkips(note, exercises);
    const context = {
      about: {
        goal: 'Get stronger with bodyweight exercises, a few reps at a time, and keep the habit going.',
        energy_scale: '0 is a rest day, 5 to 7 is normal, 10 is the best. It covers body and willingness together.',
        how_hard_scale: '0 is very easy, 5 is okay, 9 or 10 is too hard. null means not asked.',
        moves: 'hold keeps the numbers, rep adds reps to the normal sets, set adds one normal set, skill adds a little to the skill set, step brings in a harder version as one small skill set, or turns one normal set into a skill set.',
        order: 'The exercises are done from top to bottom, all sets of one before the next.',
      },
      today, energy, note, asked_for: adjusted, level: BANDS[band].label, extra_rep_allowed: !!BANDS[band].bonus,
      how_hard_last_time: last?.effort ?? null, days_since_last_workout: last ? away : null, lighter_after_a_break: back,
      workout_days_a_week: days,
      exercises: exercises.map((e, i) => ({
        number: i + 1, name: e.name, unit: e.unit, full_numbers: e.targets,
        good_workouts_at_these_numbers: ready.get(e.id).clean, skill_set: skillOf(e), sets_a_week_now: setCount(e) * days,
        moves_allowed_today: Object.fromEntries([...allowed.get(e.id)].map(([kind, m]) => [kind, { name: m?.name ?? e.name, reps: setsFor(m?.targets ?? e.targets, band), skill_set: m ? m.skill : skillOf(e) }])),
        reps_range: placeOf(e.name) ? [placeOf(e.name).step.low, placeOf(e.name).step.high] : null,
        planned_last_time: lastSets(e).map((s) => s.planned), did_last_time: lastSets(e).map((s) => s.actual),
        how_demanding: limits.get(e.id).kind, rest_usual: limits.get(e.id).usual, rest_min: limits.get(e.id).min, rest_max: limits.get(e.id).max,
      })),
      last_workout: last ? describe(last) : null,
      last_6_workouts: recent.map(describe),
    };
    if (askAI) {
      try {
        const answer = checkAnswer(await askAI(context), exercises, note, allowed);
        answer.skip.forEach((id) => skip.add(id));
        ({ reason, bonusId, rest, picks } = answer);
        source = 'ai';
      } catch (e) {
        console.error('AI plan not used:', e.message);
      }
    }
  }

  // The moves of today. One exercise at most gets an extra set, so the workout never grows too fast.
  const moves = [];
  for (const e of exercises) {
    if (band < 3 || skip.has(e.id) || !ready.get(e.id).ready) continue;
    const can = [...allowed.get(e.id).values()].filter(Boolean);
    let move = picks.has(e.id) ? picks.get(e.id) : usualMove(can);
    const old = { name: e.name, targets: e.targets, skill: skillOf(e) };
    const grows = (m) => setCount(m) > setCount(old);
    if (move && grows(move) && moves.some((m) => m.more)) move = usualMove(can.filter((m) => !grows(m)));
    if (move) moves.push({ exercise_id: e.id, kind: move.kind, name: move.name, targets: move.targets, skill: move.skill ?? null, more: grows(move),
      old_name: e.name, old_targets: e.targets, old_skill: e.skill ?? null });
  }
  const now = (e) => ({ ...e, ...(({ name = e.name, targets = e.targets, skill = e.skill } = {}) => ({ name, targets, skill }))(moves.find((m) => m.exercise_id === e.id)) });
  const sets = new Map(exercises.map((e) => [e.id, rowsFor(now(e), band)]));

  if (band > 0) {
    const doing = exercises.filter((e) => !skip.has(e.id));
    const total = sum(doing.flatMap((e) => sets.get(e.id).map((s) => s.planned)));
    const lastReps = last ? sum(last.workout_sets.map((s) => s.actual ?? 0)) : 0;
    // A sentence with a number that is not in the plan or the last workout would be wrong, so it is not shown
    const known = new Set([energy, away, total, lastReps, ...doing.flatMap((e) => [...sets.get(e.id).map((s) => s.planned), sets.get(e.id).length, now(e).targets.length, ...e.targets, ...(e.skill?.targets ?? []), ...keptOf(e).flatMap((k) => k.targets), ...lastSets(e).flatMap((s) => [s.planned, s.actual])])]);
    if (source === 'fallback' || (reason.match(/\d+/g) ?? []).some((n) => !known.has(Number(n)))) {
      reason = back ? `Welcome back. After ${away} days, today is a lighter start.`
        : !last ? 'This is your first workout here.'
          : moves.length ? `You are ready for more: ${moves.map(moveWords).join(', ')}.`
            : `${band < 3 ? 'A lighter day. ' : ''}Last time you did ${lastReps} in total, today is ${total}.`;
    }
  }

  const todo = band > 0 ? exercises.filter((e) => !skip.has(e.id)) : [];
  if (band > 0 && !todo.length) reason = 'Everything is affected by the pain in your note, so rest today.';
  if (!BANDS[band].bonus || !todo.length) bonusId = null;
  else if (!todo.some((e) => e.id === bonusId)) bonusId = todo[0].id;

  return {
    workout_date: today, energy, note, reason, source: todo.length ? source : 'rest', adjusted,
    skipped: exercises.filter((e) => skip.has(e.id)).map((e) => e.name), bonus_exercise_id: bonusId, moves,
    status: todo.length ? 'planned' : 'rest',
    workout_sets: todo.flatMap((e) => sets.get(e.id).map(({ name, planned }, i) => ({
      exercise_id: e.id, exercise_name: name, unit: unitOf(name, e.unit), position: e.position, set_no: i + 1, planned, actual: null,
      rest: name === now(e).name ? limitRest(rest.get(e.id), limits.get(e.id)) : restFor({ name, targets: [planned] }, { effort: last?.effort }).usual,
    }))),
  };
}

// A trial shows what the AI would plan today and saves nothing.
export async function makePlan(db, input, askAI, trial = false) {
  const [settings, exercises, workouts, goal] = await Promise.all([
    ok(db.from('settings').select('workout_days, timezone').single()),
    ok(db.from('exercises').select('id, name, unit, targets, skill, position').eq('active', true).order('position')),
    ok(db.from('workouts').select('*, workout_sets(*)').order('workout_date', { ascending: false }).limit(30)),
    ok(db.from('goals').select('items').maybeSingle()),
  ]);
  if (trial) {
    const today = todayIn(settings.timezone);
    return buildPlan({ settings: { ...settings, workout_days: [isoDay(today)] }, exercises, goal, workouts: workouts.filter((w) => w.workout_date < today) }, input, askAI);
  }
  const plan = await buildPlan({ settings, exercises, workouts, goal }, input, askAI);
  await ok(db.rpc('sync_workout', { p: plan }));
  return plan.workout_date;
}
