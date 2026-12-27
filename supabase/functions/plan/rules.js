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

export const isoDay = (date) => new Date(date + 'T00:00:00Z').getUTCDay() || 7;

export function nextWorkoutDate(after, days) {
  for (let i = 1; i <= 7; i++) if (days.includes(isoDay(addDays(after, i)))) return addDays(after, i);
  return null;
}

// ---- Pain ----
const PAIN = /\b(pain\w*|hurt\w*|sore\w*|ach(e|es|y|ing)|injur\w*|strain\w*|sprain\w*|twinge\w*)\b/i;
const NO_PAIN = /\b(no|not|without|isn'?t|aren'?t|doesn'?t|don'?t|never)\b[^,.;]{0,20}\b(pain\w*|hurt\w*|sore\w*|ach(e|es|y|ing)|injur\w*)\b/i;
const PARTS = [
  [/\b(shoulders?|elbows?|wrists?|arms?|forearms?|biceps?|triceps?|chest|hands?|fingers?|neck)\b/i, /pull|chin|row|push|press|dip|hang/i],
  [/\b(knees?|ankles?|foot|feet|cal(f|ves)|quads?|thighs?|hamstrings?|glutes?|legs?|shins?|toes?|hips?)\b/i, /squat|lunge|step|jump|run|cal(f|ves)/i],
  [/\b(hips?|groin|legs?|stomach|abs?|abdomen|abdominals?|core|ribs?)\b/i, /leg ?raise|sit.?up|crunch|plank/i],
  [/\b(back|spine)\b/i, /pull|chin|row|squat|lunge|leg ?raise|sit.?up|crunch|plank/i],
];
const letters = (s) => s.toLowerCase().replace(/[^a-z]/g, '');

// Exercises the note clearly rules out
export function painSkips(note, exercises) {
  const skip = new Set();
  for (const part of (note || '').split(/[.,;!\n]|\bbut\b/i)) {
    if (!PAIN.test(part) || NO_PAIN.test(part)) continue;
    for (const e of exercises) {
      if (letters(part).includes(letters(e.name).replace(/s$/, ''))) skip.add(e.id);
      for (const [body, moves] of PARTS) if (body.test(part) && moves.test(e.name)) skip.add(e.id);
    }
  }
  return skip;
}

// ---- Checking the AI's answer. Throws when anything breaks the rules. ----
export function checkAnswer(answer, exercises, band, note) {
  const rows = answer?.exercises;
  if (!Array.isArray(rows) || rows.length !== exercises.length) throw new Error('wrong number of exercises');
  const skip = new Set();
  exercises.forEach((e, i) => {
    const found = rows.filter((r) => r.number === i + 1);
    if (found.length !== 1) throw new Error('missing or repeated exercise');
    if (found[0].skip) {
      if (!note) throw new Error('skipped without a note');
      skip.add(e.id);
    } else if (JSON.stringify(found[0].reps) !== JSON.stringify(setsFor(e.targets, band))) {
      throw new Error('numbers outside the band');
    }
  });
  const reason = typeof answer.reason === 'string' ? answer.reason.replace(/\s+/g, ' ').trim() : '';
  if (!reason || reason.length > 300) throw new Error('bad reason');
  return { skip, reason, bonusId: exercises[answer.bonus_exercise - 1]?.id ?? null };
}
