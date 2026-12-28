// buildPlan makes today's plan from data already in memory, so the page can use it offline.
// makePlan is the Edge Function's version: load, build with the AI, save.
import { BANDS, addDays, bandFor, checkAnswer, isoDay, limitRest, painSkips, restFor, setsFor, todayIn } from './rules.js';

async function ok(query) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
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
export async function buildPlan({ settings, exercises, workouts }, input, askAI) {
  const today = todayIn(settings.timezone);
  if (!settings.workout_days.includes(isoDay(today))) throw new Error('Today is not a workout day');
  if (!exercises.length) throw new Error('Add an exercise in Settings first');

  const past = workouts.filter((w) => w.workout_date < today).sort((a, b) => (a.workout_date < b.workout_date ? -1 : 1));
  const recent = past.filter((w) => w.workout_date >= addDays(today, -14));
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
  const band = bandFor(energy, adjusted);

  let source = band === 0 ? 'rest' : 'fallback';
  let reason = 'Rest day. Recovery counts too.';
  let skip = new Set();
  let bonusId = null;
  const lastSets = (e) => last?.workout_sets.filter((s) => s.exercise_id === e.id).sort((a, b) => a.set_no - b.set_no) ?? [];
  const limits = new Map(exercises.map((e) => [e.id, restFor(e,
    { effort: last?.effort, missed: lastSets(e).some((s) => (s.actual ?? 0) < s.planned) })]));
  let rest = new Map();

  if (band > 0) {
    skip = painSkips(note, exercises);
    const lastReps = last ? sum(last.workout_sets.map((s) => s.actual ?? 0)) : null;
    const context = {
      about: {
        goal: 'Get stronger with bodyweight exercises, a few reps at a time, and keep the habit going.',
        energy_scale: '0 is a rest day, 5 to 7 is normal, 10 is the best. It covers body and willingness together.',
        how_hard_scale: '0 is very easy, 5 is okay, 9 or 10 is too hard. null means not asked.',
        order: 'The exercises are done from top to bottom, all sets of one before the next.',
      },
      today, energy, note, asked_for: adjusted, level: BANDS[band].label, extra_rep_allowed: !!BANDS[band].bonus,
      how_hard_last_time: last?.effort ?? null, days_since_last_workout: last ? Math.round((Date.parse(today) - Date.parse(last.workout_date)) / 86400000) : null,
      exercises: exercises.map((e, i) => ({
        number: i + 1, name: e.name, unit: e.unit, full_numbers: e.targets, allowed_today: setsFor(e.targets, band),
        planned_last_time: lastSets(e).map((s) => s.planned), did_last_time: lastSets(e).map((s) => s.actual),
        how_demanding: limits.get(e.id).kind, rest_usual: limits.get(e.id).usual, rest_min: limits.get(e.id).min, rest_max: limits.get(e.id).max,
      })),
      last_workout: last ? describe(last) : null,
      last_14_days: recent.map(describe),
    };
    if (askAI) {
      try {
        const answer = checkAnswer(await askAI(context), exercises, band, note);
        answer.skip.forEach((id) => skip.add(id));
        ({ reason, bonusId, rest } = answer);
        source = 'ai';
      } catch (e) {
        console.error('AI plan not used:', e.message);
      }
    }
    if (source === 'fallback') {
      const total = sum(exercises.filter((e) => !skip.has(e.id)).flatMap((e) => setsFor(e.targets, band)));
      reason = `${BANDS[band].label} of your full numbers. ` + (last
        ? `Last time you did ${lastReps} in total, today is ${total}.`
        : 'This is your first workout here.');
    }
  }

  const todo = band > 0 ? exercises.filter((e) => !skip.has(e.id)) : [];
  if (band > 0 && !todo.length) reason = 'Everything is affected by the pain in your note, so rest today.';
  if (!BANDS[band].bonus || !todo.length) bonusId = null;
  else if (!todo.some((e) => e.id === bonusId)) bonusId = todo[0].id;

  return {
    workout_date: today, energy, note, reason, source: todo.length ? source : 'rest', adjusted,
    skipped: exercises.filter((e) => skip.has(e.id)).map((e) => e.name), bonus_exercise_id: bonusId,
    status: todo.length ? 'planned' : 'rest',
    workout_sets: todo.flatMap((e) => setsFor(e.targets, band).map((planned, i) => ({
      exercise_id: e.id, exercise_name: e.name, unit: e.unit, position: e.position, set_no: i + 1, planned, actual: null,
      rest: limitRest(rest.get(e.id), limits.get(e.id)),
    }))),
  };
}

// A trial shows what the AI would plan today and saves nothing.
export async function makePlan(db, input, askAI, trial = false) {
  const [settings, exercises, workouts] = await Promise.all([
    ok(db.from('settings').select('workout_days, timezone').single()),
    ok(db.from('exercises').select('id, name, unit, targets, position').eq('active', true).order('position')),
    ok(db.from('workouts').select('*, workout_sets(*)').order('workout_date', { ascending: false }).limit(30)),
  ]);
  if (trial) {
    const today = todayIn(settings.timezone);
    return buildPlan({ settings: { ...settings, workout_days: [isoDay(today)] }, exercises, workouts: workouts.filter((w) => w.workout_date < today) }, input, askAI);
  }
  const plan = await buildPlan({ settings, exercises, workouts }, input, askAI);
  return ok(db.rpc('save_plan', {
    p_energy: plan.energy, p_note: plan.note, p_reason: plan.reason, p_source: plan.source, p_adjusted: plan.adjusted,
    p_skipped: plan.skipped, p_bonus: plan.bonus_exercise_id,
    p_sets: plan.workout_sets.map(({ exercise_id, set_no, planned, rest }) => ({ exercise_id, set_no, planned, rest })),
  }));
}
