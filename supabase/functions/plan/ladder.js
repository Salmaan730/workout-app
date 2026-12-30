// How an exercise gets harder: more reps, then up to 4 sets, then a harder version that starts as ONE small extra set.
// The normal sets stay while that skill set grows. It moves to the front, then takes over the normal sets one at a time,
// so nobody drops all their pushups for something they can hardly do. A big skill always keeps one set, also when the next one is built. The code decides what is allowed, the AI picks from that.
// Where the rules come from:
// - About 10 sets a week for each muscle builds muscle well, and gains start from about 4 (ACSM 2026, Pelland 2026).
// - Stopping with 1 to 3 good reps left works about as well as going to the limit (ACSM 2026, Robinson 2024).
// - Adding reps works about as well as adding weight for beginners (Plotkin 2022, Chaves 2024), and going up beats staying the same (Kassiano 2026).
// - What you do first in a workout gains the most strength (Nunes 2021), so a skill set moves to the front once it has grown a little.
// - The order of the skills and the exact numbers are coaching convention, not proven numbers.
import { bandFor, daysApart, restFor } from './rules.js';

// `keep` marks a big skill: once earned, one set of it stays while the next big skill is built.
// `each` means the number counts for each arm or leg. `unit` is reps unless it says seconds.
export const LADDERS = [
  [ { name: 'Feet-assisted pullups', low: 5, high: 10, how: 'Keep your feet on a chair and help only as much as you need.' },
    { name: 'Slow lowering pullups', low: 3, high: 5, how: 'Step up until your chin is over the bar, then lower for 3 to 5 seconds.' },
    { name: 'Pullups', low: 3, high: 8 },
    { name: 'Chest-to-bar pullups', low: 2, high: 6, how: 'Pull until your chest touches the bar, without swinging.' },
    { name: 'Towel pullups', low: 2, high: 6, each: 'arm', how: 'One hand on the bar, the other holds a strong towel hung over it. The bar hand works hardest.' },
    { name: 'One-arm lowering pullups', low: 1, high: 3, each: 'arm', how: 'Get your chin over the bar with both hands, let go with one, then lower slowly. Stop if your elbow hurts.' },
    { name: 'One-arm pullups', low: 1, high: 5, each: 'arm', how: 'Start from a tight shoulder, not a loose hang.' } ],
  [ { name: 'Wall pushups', low: 8, high: 15, how: 'Stand and push away from a wall.' },
    { name: 'Raised pushups', low: 8, high: 12, how: 'Put your hands on a sturdy table or chair that cannot slide.' },
    { name: 'Knee pushups', low: 8, high: 12, how: 'Knees on the floor, body straight from knees to head.' },
    { name: 'Pushups', low: 6, high: 12 },
    { name: 'Feet-raised pushups', low: 5, high: 12, how: 'Put your feet on a low step, about 30 cm high.' },
    { name: 'Archer pushups', low: 3, high: 8, each: 'arm', how: 'Hands wide. Go down towards one hand while the other arm stays straight.' },
    { name: 'Raised one-arm pushups', low: 3, high: 8, each: 'arm', how: 'One hand on a sturdy table that cannot slide, feet wide, body straight. A lower table is harder.' },
    { name: 'One-arm pushups', low: 1, high: 8, each: 'arm', keep: true, how: 'Feet wide, body straight, elbow close to your side.' },
    { name: 'Pike pushups', low: 5, high: 10, how: 'Hands and feet on the floor, hips high like an upside down V. Lower your head between your hands.' },
    { name: 'Raised pike pushups', low: 4, high: 8, how: 'A pike pushup with your feet on a sturdy chair that cannot slide.' },
    { name: 'Wall handstands', low: 10, high: 30, by: 5, unit: 'seconds', how: 'Belly towards the wall, arms straight, body tight. Walk your hands out to come down.' },
    { name: 'Wall handstand pushups', low: 1, high: 6, how: 'In a handstand against the wall, lower your head slowly to something soft, then push up.' },
    { name: 'Handstand pushups', low: 1, high: 5, keep: true, how: 'Without the wall. Practise your balance next to it first, and have space to step down.' },
    { name: 'Planche leans', low: 10, high: 25, by: 3, unit: 'seconds', how: 'Top of a pushup, arms locked. Lean your shoulders in front of your hands. Warm up your wrists first.' },
    { name: 'Tuck planches', low: 4, high: 12, by: 2, unit: 'seconds', how: 'Arms locked, lean forward and lift your feet with your knees at your chest.' },
    { name: 'Open tuck planches', low: 4, high: 12, by: 2, unit: 'seconds', how: 'Like the tuck, with a flat back and your knees further from your chest.' },
    { name: 'Straddle planches', low: 2, high: 8, unit: 'seconds', how: 'Legs straight and wide apart, body level, arms locked.' },
    { name: 'Full planches', low: 2, high: 8, unit: 'seconds', how: 'Legs together, body level, arms locked.' } ],
  [ { name: 'Chair squats', low: 8, high: 15, how: 'Sit down to a chair with control, then stand up.' },
    { name: 'Squats', low: 10, high: 20 },
    { name: 'Slow squats', low: 8, high: 15, how: 'Take 3 seconds to go down, then stand up as usual.' },
    { name: 'Chair pistol squats', low: 3, high: 8, each: 'leg', how: 'Sit down to a chair and stand up on one leg, the other held in front.' },
    { name: 'Held pistol squats', low: 3, high: 8, each: 'leg', how: 'Hold a door frame lightly and squat all the way down on one leg.' },
    { name: 'Pistol squats', low: 1, high: 8, each: 'leg', how: 'All the way down on one leg with the other straight in front, nothing to hold.' } ],
  [ { name: 'Lying leg raises', low: 8, high: 15, how: 'Lie on your back, legs up, lower back flat on the floor.' },
    { name: 'Hanging knee raises', low: 6, high: 12, how: 'Hang from the bar and lift your knees to your hips.' },
    { name: 'Hanging leg raises', low: 6, high: 12 },
    { name: 'Tuck L-sits', low: 5, high: 15, by: 2, unit: 'seconds', how: 'Hands on the floor or two sturdy chairs, arms straight. Lift yourself up with your knees tucked in.' },
    { name: 'One-leg L-sits', low: 5, high: 15, by: 2, unit: 'seconds', how: 'Like the tuck, with one leg straight in front. Swap legs halfway.' },
    { name: 'L-sits', low: 5, high: 15, by: 2, unit: 'seconds', how: 'Both legs straight in front of you, arms straight.' },
    { name: 'V-sits', low: 3, high: 10, unit: 'seconds', how: 'An L-sit with your legs lifted up high, towards your face.' } ],
  [ { name: 'Glute bridges', low: 10, high: 20, how: 'Lie on your back, knees bent, feet flat. Push through your heels, lift your hips and squeeze.' },
    { name: 'Feet-raised glute bridges', low: 8, high: 15, how: 'Put both heels on a low step or sofa that cannot slide, then lift your hips.' },
    { name: 'One-leg glute bridges', low: 5, high: 12, each: 'leg', how: 'One foot on the floor, the other leg straight. Lift your hips without tilting.' },
    { name: 'Raised one-leg glute bridges', low: 5, high: 12, each: 'leg', how: 'One heel on a low step or sofa that cannot slide, the other leg in the air.' } ],
];
const OTHER = { low: 5, high: 20 };
const bare = (name) => name.toLowerCase().replace(/[^a-z]/g, '').replace(/s$/, '');

// Where an exercise stands: its name is its place on the ladder
export function placeOf(name) {
  for (const [l, steps] of LADDERS.entries()) {
    const i = steps.findIndex((s) => bare(s.name) === bare(name));
    if (i >= 0) return { ladder: l, i, step: steps[i], next: steps[i + 1] ?? null };
  }
  return null;
}
export const unitOf = (name, unit = 'reps') => placeOf(name)?.step.unit ?? unit;
// The harder versions still ahead, up to the next big skill, and the big skills after that one
export function pathOf(name) {
  const p = placeOf(name);
  if (!p) return { steps: [], later: [] };
  const rest = LADDERS[p.ladder].slice(p.i + 1), big = rest.findIndex((s) => s.keep) + 1 || rest.length;
  return { steps: rest.slice(0, big).map((s) => s.name), later: rest.slice(big).filter((s, i, a) => s.keep || i === a.length - 1).map((s) => s.name) };
}

export function howTo(name, targets = []) {
  const step = placeOf(name)?.step;
  if (step?.name === 'Pullups' && targets.length && Math.max(...targets) <= 2) return 'After each set, step up on a chair and lower yourself slowly, twice. It builds the strength for more pullups.';
  return [step?.how, step?.each && `The number is for each ${step.each}.`].filter(Boolean).join(' ');
}

// An exercise is { name, targets, skill }. `skill` is the harder version growing next to the normal sets, or null.
// A skill that does not belong to the exercise any more, because it was renamed, is ignored.
export function skillOf(e) {
  const a = placeOf(e.name), b = e.skill && placeOf(e.skill.name);
  return a && b && a.ladder === b.ladder && b.i > a.i ? e.skill : null;
}
// The big skills already earned, one set each. They travel with the skill being built.
export const keptOf = (e) => skillOf(e)?.kept ?? [];
// Halfway up its range a move is strong enough to build on
export const enough = (step) => Math.floor((step.low + step.high) / 2);
// The skill set starts last and small. Once it has grown it comes first, while you are fresh.
export const skillFirst = (skill) => { const { step } = placeOf(skill.name); return skill.targets.length > 1 || skill.targets[0] >= Math.min(enough(step), step.low + 2); };

// Three days a week makes 4 normal sets the top, about 12 a week, plus the skill set
export const mostSets = (days) => Math.min(4, Math.max(2, Math.floor(13 / Math.max(1, days))));

// More reps than planned were done, so start from those, at most 3 higher at once. Otherwise the lowest sets go up.
function raise(t, did, high, { by = 1, easy, slow }) {
  const shown = t.map((n, i) => Math.max(n, Math.min(did[i] ?? 0, n + 3, high)));
  if (shown.some((n, i) => n > t[i])) return shown;
  const order = t.map((n, i) => i).sort((a, b) => t[a] - t[b] || a - b).slice(0, easy ? t.length : slow ? 1 : 2);
  return t.map((n, i) => (order.includes(i) ? Math.max(n, Math.min(high, n + by)) : n));
}

// What is allowed next. Every move holds the whole exercise as it will be. `goalReps` finishes someone's own goal before anything harder.
export function movesFor(e, { days, allowSet = false, easy = false, did = [], didSkill = [], goalReps = 0 }) {
  const place = placeOf(e.name);
  const step = place?.step ?? OTHER;
  const high = Math.max(goalReps, step.high);
  const t = e.targets, skill = skillOf(e);
  const top = t.every((n) => n >= high);
  const room = !skill && t.length < mostSets(days) && e.unit !== 'minutes';
  const base = { name: e.name, targets: t, skill };
  const out = [];
  if (!top) out.push({ ...base, kind: 'rep', targets: raise(t, did, high, { by: step.by, easy, slow: restFor(e).kind === 'hard' }) });
  if (room && (allowSet || top || Math.max(...t) <= 3)) out.push({ ...base, kind: 'set', targets: [...t, Math.min(...t)] });
  if (goalReps > Math.min(...t)) return out;
  if (!skill) {
    if (!room && place?.next && Math.min(...t) >= enough(step)) out.push({ ...base, kind: 'step', skill: { name: place.next.name, targets: [place.next.low] } });
    return out;
  }
  const { step: hard, next } = placeOf(skill.name), s = skill.targets, old = skill.kept ?? [];
  const grown = (name, targets, kept = old) => ({ name, targets, ...(kept.length && { kept }) });
  if (Math.min(...s) < enough(hard)) {
    out.push({ ...base, kind: 'skill', skill: grown(skill.name, raise(s, didSkill, hard.high, { by: hard.by, easy, slow: true })) });
  } else if (t.length > 1) { // one normal set becomes a skill set
    out.push({ ...base, kind: 'step', targets: t.slice(0, -1), skill: grown(skill.name, [...s, Math.max(hard.low, Math.min(...s) - 2)]) });
  } else if (next || !old.length) { // the skill is the normal exercise now, and the next one starts small
    const kept = place.step.keep ? [...old, { name: e.name, targets: t }] : old;
    const normal = kept.length ? s.slice(0, Math.max(1, mostSets(days) - kept.length)) : s; // the kept sets use some of the room
    out.push({ kind: 'step', name: skill.name, targets: normal, skill: next && grown(next.name, [next.low], kept) });
  } else if (Math.min(...s) < hard.high) { // the last skill of all stays next to the kept ones
    out.push({ ...base, kind: 'skill', skill: grown(skill.name, raise(s, didSkill, hard.high, { by: hard.by, easy, slow: true })) });
  }
  return out;
}
// Used when the AI cannot be reached, and for estimates
export const usualMove = (moves) => ['step', 'set', 'skill', 'rep'].map((k) => moves.find((m) => m.kind === k)).find(Boolean) ?? null;
export const setCount = (e) => e.targets.length + (e.skill?.targets.length ?? 0) + (e.skill?.kept?.length ?? 0);
export const moveWords = (m) => (m.kind === 'step' || m.kind === 'skill') && m.skill ? `${m.skill.name} ${m.skill.targets.join(' and ')}` : `${m.name} ${m.targets.join(' and ')}`;

// How close an exercise is to going up, read from the finished workouts
export function readiness(e, workouts, { days, today, goalReps = 0 }) {
  const full = workouts.filter((w) => w.status === 'done' && bandFor(w.energy, w.adjusted) >= 3)
    .map((w) => ({ w, sets: w.workout_sets.filter((s) => s.exercise_id === e.id).sort((a, b) => a.set_no - b.set_no) }))
    .filter((x) => x.sets.length).sort((a, b) => (a.w.workout_date < b.w.workout_date ? 1 : -1));
  const skill = skillOf(e), kept = keptOf(e);
  const named = (sets, x) => sets.filter((s) => s.exercise_name === x.name);
  const fits = (sets, x) => { const own = named(sets, x); return own.length >= x.targets.length && own.every((s, i) => s.planned >= (x.targets[i] ?? 0)); };
  let clean = 0;
  for (const { w, sets } of full) { // only workouts at today's numbers count, finished and not too hard
    const same = fits(sets, e) && [skill, ...kept].every((x) => !x || fits(sets, x)) && sets.every((s) => [e, skill, ...kept].some((x) => x?.name === s.exercise_name));
    if (!same || sets.some((s) => (s.actual ?? 0) < s.planned) || (w.effort ?? 5) >= 9) break;
    clean += 1;
  }
  const last = clean ? full[0] : null;
  const did = last ? named(last.sets, e).map((s) => s.actual) : [];
  const didSkill = last && skill ? named(last.sets, skill).map((s) => s.actual) : [];
  const easy = !!last && ((last.w.effort ?? 5) <= 3 || did.every((n, i) => n > (e.targets[i] ?? n)));
  let setsSince = null; // the first day in a row with this many sets
  for (const { w, sets } of full) { if (named(sets, e).length !== e.targets.length) break; setsSince = w.workout_date; }
  // Tendons get used to work more slowly than muscles, so the hard moves wait one workout longer
  const need = ([e, skill].some((x) => x && restFor(x).kind === 'hard') ? 3 : 2) - (easy ? 1 : 0);
  const moves = movesFor(e, { days, easy, did, didSkill, goalReps, allowSet: !!setsSince && daysApart(setsSince, today) >= 14 });
  return { clean, need, ready: clean >= need && moves.length > 0, mayWait: clean < need + 2, moves, next: usualMove(moves) };
}

// ---- Looking ahead ----
export const usualPace = (e) => (restFor(e).kind === 'hard' ? 5 : 3); // workouts for each move up
export const limitPace = (n, e) => Math.min(10, Math.max(restFor(e).kind === 'hard' ? 3 : 2, Number.isInteger(n) ? n : usualPace(e)));

const ahead = (e, i, days, goalReps = 0) => usualMove(movesFor(e, { days, allowSet: i >= 4, goalReps }));
// `workouts` is what is left to train. More days a week do not make the body adapt faster, so a move up then takes more workouts.
// Hard skills go slower too.
export function forecast(e, workouts, days, pace = usualPace(e)) {
  let x = e, left = workouts;
  for (let i = 0; ; i++) {
    const m = ahead(x, i, days);
    if (!m) break;
    const hard = [m, m.skill].some((s) => s && restFor(s).kind === 'hard');
    left -= Math.ceil((Math.max(pace, hard ? 5 : 0) * Math.max(3, days)) / 3);
    if (left < 0) break;
    x = { ...x, name: m.name, targets: m.targets, skill: m.skill };
  }
  return { name: x.name, targets: x.targets, skill: skillOf(x) };
}

// ---- Where a new person starts ----
// `most` is how many they can do in one go. Two sets of about 70% of that leaves good reps in the tank.
const STARTS = [
  { name: 'Pullups', top: 20, from: [[0, 'Feet-assisted pullups'], [1, 'Slow lowering pullups'], [4, 'Pullups']] },
  { name: 'Pushups', top: 40, from: [[0, 'Wall pushups'], [2, 'Raised pushups'], [8, 'Pushups']] },
  { name: 'Squats', top: 50, from: [[0, 'Chair squats'], [14, 'Squats']] },
  { name: 'Hanging leg raises', top: 20, from: [[0, 'Lying leg raises'], [2, 'Hanging knee raises'], [9, 'Hanging leg raises']] },
  { name: 'Glute bridges', top: 40, from: [[0, 'Glute bridges']] },
];
export const startMoves = STARTS.map(({ name, top }) => ({ name, top }));
export function startLevel(name, most) {
  const pick = STARTS.find((s) => s.name === name).from.findLast(([least]) => most >= least)[1];
  const { low, high } = placeOf(pick).step;
  const n = pick === name ? Math.min(high, Math.max(Math.min(low, 5), Math.round(most * 0.7))) : low;
  return { name: pick, targets: [n, n] };
}

// How far along the ladder: the exercise, then the skill, its sets and reps, then the normal sets and reps
const rank = (e) => { const s = skillOf(e); return [placeOf(e.name)?.i ?? 0, s ? placeOf(s.name).i : 0, s?.targets.length ?? 0, s ? Math.min(...s.targets) : 0, s ? 0 : e.targets.length, Math.min(...e.targets)]; };
export function isReached(e, goal, own = false) {
  const a = placeOf(e.name), b = placeOf(goal.name);
  if (bare(e.name) !== bare(goal.name) && a?.ladder !== b?.ladder) return false;
  if (own && bare(e.name) === bare(goal.name)) return e.targets.every((n) => n >= Math.max(...goal.targets));
  const x = rank(e), y = rank(goal), i = x.findIndex((n, k) => n !== y[k]);
  return i < 0 || x[i] > y[i];
}

// Moves up from here to the goal. null when it is out of sight.
export function movesTo(e, goal, days, own = false) {
  let x = e;
  for (let i = 0; i <= 300; i++) {
    if (isReached(x, goal, own)) return i;
    const m = ahead(x, i, days, own && bare(x.name) === bare(goal.name) ? Math.max(...goal.targets) : 0);
    if (!m) return null;
    x = { ...x, name: m.name, targets: m.targets, skill: m.skill };
  }
  return null;
}
