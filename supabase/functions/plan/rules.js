// The number rules. Used by the Edge Function and by the page (when the AI is unreachable).

export const BANDS = {
  0: { percent: 0, label: 'rest day' },
  1: { percent: 50, oneSet: true, label: '1 set at 50%' },
  2: { percent: 65, label: '65%' },
  3: { percent: 100, label: '100%' },
  4: { percent: 100, bonus: true, label: '100%' },
};

export function bandFor(energy, adjusted = null) {
  if (!Number.isInteger(energy) || energy < 0 || energy > 10) throw new Error('Energy must be 0 to 10');
  if (energy === 0) return 0;
  const band = energy <= 2 ? 1 : energy <= 4 ? 2 : energy <= 7 ? 3 : 4;
  if (adjusted === 'easier') return Math.max(1, band - 1);
  if (adjusted === 'harder') return Math.min(4, band + 1);
  return band;
}

// Full numbers [7, 6] become today's sets for a band
export function setsFor(targets, band) {
  const { percent, oneSet } = BANDS[band];
  if (!percent) return [];
  return (oneSet ? targets.slice(0, 1) : targets).map((n) => Math.max(1, Math.round((n * percent) / 100)));
}

// ---- Dates, always as YYYY-MM-DD in the user's time zone ----
export const todayIn = (timezone, now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

export const addDays = (date, n) =>
  new Date(Date.parse(date + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

export const daysApart = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

export const isoDay = (date) => new Date(date + 'T00:00:00Z').getUTCDay() || 7;

export function nextWorkoutDate(after, days) {
  for (let i = 1; i <= 7; i++) if (days.includes(isoDay(addDays(after, i)))) return addDays(after, i);
  return null;
}

// ---- Pain ----
const PAIN = /\b(pain\w*|hurt\w*|sore\w*|ach(e|es|y|ing)|injur\w*|strain\w*|sprain\w*|twinge\w*|tight\w*|stiff\w*|unstable|swollen|swelling|numb\w*|tender\w*|cramp\w*|tweak\w*|pulled (a|my))\b/i;
const NO_PAIN = /\b(no|not|without|isn'?t|aren'?t|doesn'?t|don'?t|never)\b[^,.;]{0,20}\b(pain\w*|hurt\w*|sore\w*|ach(e|es|y|ing)|injur\w*|strain\w*|sprain\w*|twinge\w*|tight\w*|stiff\w*|unstable|swollen|swelling|numb\w*|tender\w*|cramp\w*|tweak\w*|pulled (a|my))\b/i;
const TIRED = /\b(tired\w*|exhaust\w*|fatigue\w*|sleepy|weak|lazy|heavy|unmotivated|low energy)\b/i;
const PARTS = [
  [/\b(shoulders?|elbows?|wrists?|arms?|forearms?|biceps?|triceps?|chest|hands?|fingers?|neck)\b/i, /pull|chin|row|push|press|dip|hang|handstand|planche|[lv]-sit/i],
  [/\b(knees?|ankles?|foot|feet|cal(f|ves)|quads?|thighs?|hamstrings?|glutes?|legs?|shins?|toes?|hips?)\b/i, /squat|lunge|step|jump|run|cal(f|ves)|bridge/i],
  [/\b(hips?|groin|legs?|stomach|abs?|abdomen|abdominals?|core|ribs?)\b/i, /(leg|knee) ?raise|sit.?up|crunch|plank|[lv]-sit/i],
  [/\b(back|spine)\b/i, /pull|chin|row|squat|lunge|(leg|knee) ?raise|sit.?up|crunch|plank|bridge|[lv]-sit/i],
];
const phrases = (note) => (note || '').split(/[.,;!\n]|\bbut\b/i);
const letters = (s) => s.toLowerCase().replace(/[^a-z]/g, '');

// Exercises the note clearly rules out
export function painSkips(note, exercises) {
  const skip = new Set();
  for (const part of phrases(note)) {
    if (!PAIN.test(part) || NO_PAIN.test(part)) continue;
    for (const e of exercises) {
      if (letters(part).includes(letters(e.name).replace(/s$/, ''))) skip.add(e.id);
      for (const [body, moves] of PARTS) if (body.test(part) && moves.test(`${e.name} ${e.skill?.name ?? ''}`)) skip.add(e.id);
    }
  }
  return skip;
}

// Tiredness alone never skips an exercise. A body part or an exercise with an unclear complaint may, so the AI can judge it.
export function mayHurt(note, exercises) {
  return phrases(note).some((part) => {
    if (NO_PAIN.test(part)) return false;
    if (PAIN.test(part)) return true;
    const named = PARTS.some(([body]) => body.test(part)) || exercises.some((e) => letters(part).includes(letters(e.name).replace(/s$/, '')));
    return named && !TIRED.test(part);
  });
}

// ---- Rest between two sets, in seconds. The AI picks inside these limits. ----
const HARD = /pull.?up|chin.?up|dip|muscle.?up|hanging|pistol|archer|one-arm|handstand|pike|planche|[lv]-sit/i;
const LIGHT = /plank|crunch|sit.?up|calf|raises?\b|curl|stretch|bridge/i;
export function restFor(exercise, { effort = null, missed = false } = {}) {
  const few = exercise.unit !== 'minutes' && Math.max(...exercise.targets) <= 5;
  const kind = HARD.test(exercise.name) ? 'hard' : LIGHT.test(exercise.name) ? 'light' : few ? 'hard' : 'medium';
  const [min, usual, max] = { hard: [90, 120, 180], medium: [60, 90, 150], light: [45, 60, 90] }[kind];
  const more = (effort ?? 0) >= 8 || missed ? 30 : 0;
  return { kind, min, max, usual: Math.min(max, usual + more) };
}
export const limitRest = (seconds, limits) => Number.isFinite(seconds)
  ? Math.min(limits.max, Math.max(limits.min, Math.round(seconds / 15) * 15)) : limits.usual;

// ---- Checking the AI's answer. Throws when a rule is broken. ----
// `moves` maps an exercise id to what is allowed today: a Map of 'hold', 'rep', 'set', 'skill' and 'step' to a move or null.
export function checkAnswer(answer, exercises, note, moves = new Map()) {
  const rows = answer?.exercises;
  if (!Array.isArray(rows) || rows.length !== exercises.length) throw new Error('wrong number of exercises');
  const skip = new Set();
  const rest = new Map();
  const picks = new Map();
  exercises.forEach((e, i) => {
    const found = rows.filter((r) => r.number === i + 1);
    if (found.length !== 1) throw new Error('missing or repeated exercise');
    if (found[0].skip) {
      if (!mayHurt(note, exercises)) throw new Error('skipped without pain in the note');
      skip.add(e.id);
    }
    rest.set(e.id, found[0].rest_seconds);
    if (moves.get(e.id)?.has(found[0].move)) picks.set(e.id, moves.get(e.id).get(found[0].move)); // anything else keeps the usual move
  });
  const reason = typeof answer.reason === 'string' ? answer.reason.replace(/\s+/g, ' ').trim() : '';
  if (!reason || reason.length > 300) throw new Error('bad reason');
  return { skip, rest, picks, reason, bonusId: exercises[answer.bonus_exercise - 1]?.id ?? null };
}
