// Builds today's plan and saves it. `db` is a Supabase client signed in as the user.
// `askAI` is null for the page's own fallback and for rest days.
import { BANDS, addDays, bandFor, checkAnswer, isoDay, painSkips, setsFor, todayIn } from './rules.js';

async function ok(query) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}

const WORKOUT = 'id, workout_date, energy, note, adjusted, status, workout_sets(exercise_id, exercise_name, position, set_no, planned, actual)';
const sum = (list) => list.reduce((a, b) => a + b, 0);

function describe(w) {
  const by = {};
  for (const s of [...w.workout_sets].sort((a, b) => a.position - b.position || a.set_no - b.set_no)) {
    const row = (by[s.exercise_name] ??= { planned: [], actual: [] });
    row.planned.push(s.planned);
    row.actual.push(s.actual);
  }
  return { date: w.workout_date, energy: w.energy, note: w.note, status: w.status, exercises: by };
}

export async function makePlan(db, input, askAI) {
  const settings = await ok(db.from('settings').select('workout_days, timezone').single());
  const exercises = await ok(db.from('exercises').select('id, name, unit, targets').eq('active', true).order('position'));
  const today = todayIn(settings.timezone);
  if (!settings.workout_days.includes(isoDay(today))) throw new Error('Today is not a workout day');
  if (!exercises.length) throw new Error('Add an exercise in Settings first');

  const recent = await ok(db.from('workouts').select(WORKOUT).gte('workout_date', addDays(today, -14)).order('workout_date'));
  const [last] = await ok(db.from('workouts').select(WORKOUT).eq('status', 'done').lt('workout_date', today)
    .order('workout_date', { ascending: false }).limit(1));
  const current = recent.find((w) => w.workout_date === today);
  if (current && !['planned', 'rest'].includes(current.status)) throw new Error('locked');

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

  if (band > 0) {
    skip = painSkips(note, exercises);
    const lastReps = last ? sum(last.workout_sets.map((s) => s.actual ?? 0)) : null;
    const context = {
      today, energy, note, asked_for: adjusted, level: BANDS[band].label, extra_rep_allowed: !!BANDS[band].bonus,
      exercises: exercises.map((e, i) => ({
        number: i + 1, name: e.name, unit: e.unit, full_numbers: e.targets, allowed_today: setsFor(e.targets, band),
        did_last_time: last?.workout_sets.filter((s) => s.exercise_id === e.id).sort((a, b) => a.set_no - b.set_no).map((s) => s.actual) ?? [],
      })),
      last_workout: last ? describe(last) : null,
      last_14_days: recent.filter((w) => w.workout_date !== today).map(describe),
    };
    if (askAI) {
      try {
        const answer = checkAnswer(await askAI(context), exercises, band, note);
        answer.skip.forEach((id) => skip.add(id));
        ({ reason, bonusId } = answer);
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

  return ok(db.rpc('save_plan', {
    p_energy: energy, p_note: note, p_reason: reason, p_source: todo.length ? source : 'rest', p_adjusted: adjusted,
    p_skipped: exercises.filter((e) => skip.has(e.id)).map((e) => e.name), p_bonus: bonusId,
    p_sets: todo.flatMap((e) => setsFor(e.targets, band).map((planned, i) => ({ exercise_id: e.id, set_no: i + 1, planned }))),
  }));
}
