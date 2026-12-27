import { bandFor, nextWorkoutDate, isoDay, setsFor, todayIn } from './supabase/functions/plan/rules.js';
import { buildPlan } from './supabase/functions/plan/planner.js';

// The publishable key is meant to be public. Row Level Security protects the data.
const db = window.supabase.createClient('https://wenikctmqauntkixrgys.supabase.co', 'sb_publishable_2-wDdDYGKKtjJwuTNxLFTQ_OrBN9geu');

const view = document.getElementById('view');
const tabs = document.getElementById('tabs');
const message = document.getElementById('message');
const notice = document.getElementById('notice');
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
let tab = 'today';
let shownDate;
let signedInAs = null;

// ---- Small helpers ----
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  el.append(...children.flat().filter((c) => c != null && c !== false));
  return el;
}
async function ok(query) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}
let messageTimer;
function say(text) {
  message.textContent = text;
  message.hidden = !text;
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => { message.hidden = true; }, 6000);
}
// Runs an action once per tap and shows any problem in plain words
const act = (fn) => async (event) => {
  event?.preventDefault?.();
  const button = event?.submitter ?? event?.currentTarget;
  if (button) button.disabled = true;
  try { await fn(); } catch (e) {
    console.error(e);
    say(/fetch|network|load failed/i.test(e.message) ? 'No connection. Try again when you have signal.' : e.message);
  } finally { if (button) button.disabled = false; }
};
const button = (text, fn, props = {}) => h('button', { type: 'button', onclick: act(fn), ...props }, text);
const niceDate = (date) => new Date(date + 'T00:00:00Z')
  .toLocaleDateString('en-ZA', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
const list = (numbers) => numbers.map((n) => n ?? '–').join(' · ');
function groups(workout) {
  const map = new Map();
  for (const s of [...workout.workout_sets].sort((a, b) => a.position - b.position || a.set_no - b.set_no)) {
    const key = s.exercise_id ?? s.exercise_name;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(s);
  }
  return [...map.values()];
}

// ---- Pictures ----
// Matched by name, so a renamed exercise keeps its picture. Anything else gets the dumbbell.
const PICTURES = [[/pull.?up|chin.?up/i, 'pullups'], [/push.?up|press.?up/i, 'pushups'], [/squat/i, 'squats'], [/leg.?raise/i, 'leg-raises']];
const image = (name, props) => h('img', { src: `images/${name}.webp`, alt: '', onerror: (e) => e.target.remove(), ...props });
const thumb = (exercise) => image(PICTURES.find(([words]) => words.test(exercise))?.[1] ?? 'other', { class: 'thumb', width: 72, height: 72 });
const hero = (name, width, height) => image(name, { class: 'hero', width, height });

// ---- Data ----
// The screens read this copy on the phone, so they work offline. sync() sends what is new and gets the latest.
const STORE = 'workout-data';
const TOKEN = 'sb-wenikctmqauntkixrgys-auth-token';
let store = JSON.parse(localStorage.getItem(STORE) ?? 'null');
let reachable = true;
let running = null;

const keep = () => localStorage.setItem(STORE, JSON.stringify(store));
const today = () => todayIn(store.settings.timezone); // the phone's own clock
const newestFirst = (a, b) => (a.workout_date < b.workout_date ? 1 : -1);

function putWorkout(workout) {
  store.workouts = [{ ...workout, pending: true }, ...store.workouts.filter((w) => w.workout_date !== workout.workout_date)].sort(newestFirst);
  keep();
}

async function sync() {
  while (running) await running.catch(() => {});
  running = exchange();
  try { await running; reachable = true; } catch (e) { console.error('Not synced:', e.message); reachable = false; } finally { running = null; }
  showNotice();
  return reachable;
}

async function exchange() {
  if (!navigator.onLine) throw new Error('offline');
  const user = store.user;
  if ((await db.auth.getSession()).data.session?.user.id !== user) throw new Error('not signed in');
  if (!store.settings) await ok(db.rpc('ensure_setup'));
  const ups = [];
  for (const w of store.workouts.filter((x) => x.pending).reverse()) { // oldest first
    const sent = JSON.stringify(w);
    ups.push(...await ok(db.rpc('sync_workout', { p: w })));
    const now = store?.workouts.find((x) => x.workout_date === w.workout_date);
    if (JSON.stringify(now) === sent) { now.pending = false; keep(); } // unless it changed meanwhile
  }
  const [settings, exercises, workouts, events] = await Promise.all([
    ok(db.from('settings').select('*').single()),
    ok(db.from('exercises').select('*').eq('active', true).order('position')),
    ok(db.from('workouts').select('*, workout_sets(*)').order('workout_date', { ascending: false }).limit(100)),
    ok(db.from('progress_events').select('*').order('event_date')),
  ]);
  if (store?.user !== user) return;
  const mine = store.workouts.filter((w) => w.pending);
  store = { user, settings, exercises, events,
    workouts: [...mine, ...workouts.filter((w) => !mine.some((m) => m.workout_date === w.workout_date))].sort(newestFirst) };
  keep();
  if (ups.length) say('New full numbers: ' + ups.map((u) => `${u.name} ${u.targets.join(' and ')}`).join(', '));
}

// Only what is visible, so a background sync never redraws the screen for nothing
const visible = () => JSON.stringify([store.settings, store.exercises, store.events.length, store.workouts.map((w) =>
  [w.workout_date, w.status, w.reason, w.pending && 1, groups(w).map((g) => g.map((s) => [s.planned, s.actual]))])]);

async function refresh() {
  const before = visible();
  await sync();
  if (!store || tabs.hidden || tab === 'settings' || visible() === before) return;
  if (tab === 'today' && document.querySelector('.sets')) return; // busy logging
  show(tab, false);
}

function showNotice() {
  notice.textContent = !navigator.onLine
    ? 'You are offline. You can still train, and it saves when you are back online. The AI needs internet to make and adapt your plans.'
    : 'Cannot reach your data right now. You can still train, and it saves later. If this lasts for hours, your Supabase project may be paused.';
  notice.hidden = tabs.hidden || (navigator.onLine && reachable);
}

// ---- Screens ----
function show(name = tab, toTop = true) {
  tab = name;
  for (const b of tabs.children) b.toggleAttribute('aria-current', false);
  tabs.querySelector(`[data-tab="${tab}"]`).setAttribute('aria-current', 'page');
  const content = !store.settings
    ? [h('h1', {}, 'Could not load'), h('p', {}, 'The first time needs internet. Check your signal and try again.'), button('Try again', refresh)]
    : { today: todayScreen, history: historyScreen, progress: progressScreen, settings: settingsScreen }[name]();
  view.replaceChildren(...content.filter(Boolean));
  if (toTop) window.scrollTo(0, 0);
}

function loginScreen() {
  tabs.hidden = true;
  showNotice();
  const email = h('input', { type: 'email', autocomplete: 'username', required: true });
  const password = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  view.replaceChildren(hero('welcome', 528, 640), h('h1', {}, 'Workout'), h('form', {
    onsubmit: act(async () => {
      const { error } = await db.auth.signInWithPassword({ email: email.value.trim(), password: password.value });
      if (error) throw new Error(error.message);
    }),
  }, h('label', {}, 'Email', email), h('label', {}, 'Password', password), h('button', { class: 'main' }, 'Sign in')));
}

function todayScreen() {
  const { settings } = store;
  const date = (shownDate = today());
  const workout = store.workouts.find((w) => w.workout_date === date);
  const next = nextWorkoutDate(date, settings.workout_days);
  const nextLine = h('p', {}, next ? `Next workout: ${niceDate(next)}.` : 'Pick your workout days in Settings.');

  if (workout?.status === 'done') return [hero('done', 880, 572), h('h1', {}, 'Done'), nextLine, ...groups(workout).map((g) => planRow(g, 'actual'))];
  if (workout?.status === 'started') return logScreen(workout);
  if (!settings.workout_days.includes(isoDay(date))) return [hero('rest', 880, 628), h('h1', {}, 'No workout today'), nextLine];
  if (!workout) return checkIn();
  const again = button('Change energy', async () => view.replaceChildren(...checkIn(workout)), { class: 'link' });
  if (workout.status === 'rest') return [hero('rest', 880, 628), h('h1', {}, 'Rest day'), h('p', {}, workout.reason), nextLine, again];
  return planScreen(workout, again);
}

const planRow = (sets, field) => h('div', { class: 'item plan' }, thumb(sets[0].exercise_name), h('h2', {}, sets[0].exercise_name), h('b', {}, list(sets.map((s) => s[field]))));

function checkIn(previous) {
  let energy = previous?.energy ?? null;
  const go = button('Get my plan', () => getPlan({ energy, note: note.value }), { class: 'main', disabled: energy === null });
  const note = h('input', { maxlength: 300, placeholder: 'For example: sore shoulder', value: previous?.note ?? '' });
  const numbers = Array.from({ length: 11 }, (_, n) => h('button', {
    type: 'button', 'aria-pressed': String(n === energy),
    onclick: () => {
      energy = n;
      numbers.forEach((b, i) => b.setAttribute('aria-pressed', String(i === n)));
      go.disabled = false;
    },
  }, String(n)));
  return [h('h1', {}, 'How is your energy?'), h('p', { class: 'quiet' }, '0 is a rest day, 10 is your best.'),
    h('div', { class: 'energy' }, numbers), h('label', {}, 'Note (optional)', note), go];
}

async function getPlan(input) {
  let planned = false;
  if (input.energy !== 0 && navigator.onLine) { // 0 is a rest day: no AI
    say('Making your plan…');
    const ready = await Promise.race([sync(), new Promise((r) => setTimeout(r, 8000, false))]);
    if (ready) {
      const { error } = await db.functions.invoke('plan', { body: input, timeout: 20000 });
      if (error) console.error('Plan function:', error.message);
      else planned = await sync();
    }
    say('');
  }
  // No internet or no answer: the same number rules, on the phone
  if (!planned) putWorkout(await buildPlan(store, input, null));
  show('today');
  if (!planned) refresh();
}

function planScreen(w, again) {
  const band = bandFor(w.energy, w.adjusted);
  const bonusSets = groups(w).find((g) => g[0].exercise_id === w.bonus_exercise_id);
  let bonus = false;
  const bonusButton = bonusSets && h('button', {
    type: 'button', 'aria-pressed': 'false',
    onclick: (e) => { bonus = !bonus; e.currentTarget.setAttribute('aria-pressed', String(bonus)); },
  }, `+1 rep: ${bonusSets[0].exercise_name}`);
  return [
    h('h1', {}, 'Today'), h('p', {}, w.reason),
    w.skipped.length > 0 && h('p', { class: 'quiet' }, `Skipped today: ${w.skipped.join(', ')}.`),
    ...groups(w).map((g) => planRow(g, 'planned')),
    bonusButton && h('div', { class: 'row' }, bonusButton),
    !w.adjusted && h('div', { class: 'row' },
      band > 1 && button('Easier', () => getPlan({ adjusted: 'easier' })),
      band < 4 && button('Harder', () => getPlan({ adjusted: 'harder' }))),
    button('Start', async () => {
      const sets = w.workout_sets.map((s) => (bonus && s.exercise_id === w.bonus_exercise_id && s.set_no === 1 ? { ...s, planned: s.planned + 1 } : s));
      putWorkout({ ...w, status: 'started', workout_sets: sets });
      show('today');
      refresh();
    }, { class: 'main' }),
    w.source === 'fallback' && h('p', { class: 'quiet' }, 'Made from your number rules, without the AI. ',
      navigator.onLine && !w.adjusted && button('Ask the AI', () => getPlan({ energy: w.energy, note: w.note ?? '' }), { class: 'link' })),
    h('p', {}, again),
  ];
}

function logScreen(w) {
  const key = 'draft-' + w.workout_date; // keeps typed numbers if the phone closes the app
  const draft = JSON.parse(localStorage.getItem(key) ?? '{}');
  const inputs = new Map();
  const rows = groups(w).map((g) => h('div', { class: 'item' }, h('div', { class: 'plan' }, thumb(g[0].exercise_name), h('h2', {}, g[0].exercise_name)),
    h('div', { class: 'sets' }, g.map((s) => {
      const id = `${s.exercise_id}-${s.set_no}`;
      const input = h('input', {
        type: 'number', inputmode: 'numeric', min: 0, max: 10000, step: 1, value: draft[id] ?? s.planned,
        onfocus: (e) => e.target.select(),
        oninput: () => { draft[id] = input.value; localStorage.setItem(key, JSON.stringify(draft)); },
      });
      inputs.set(id, input);
      return h('label', {}, `Set ${s.set_no}`, input);
    }))));
  return [h('h1', {}, 'Go'), h('p', {}, 'Change any number that was different, then press Done.'), ...rows,
    button('Done', async () => {
      if ([...inputs.values()].some((i) => i.value === '' || !i.checkValidity())) throw new Error('Fill in every set with a whole number. 0 is fine.');
      const now = store.workouts.find((x) => x.workout_date === w.workout_date);
      putWorkout({ ...now, status: 'done', completed_at: new Date().toISOString(),
        workout_sets: now.workout_sets.map((s) => ({ ...s, actual: Number(inputs.get(`${s.exercise_id}-${s.set_no}`).value) })) });
      localStorage.removeItem(key);
      show('today');
      refresh();
    }, { class: 'main' })];
}

function historyScreen() {
  const { workouts } = store;
  if (!workouts.length) return [h('h1', {}, 'History'), h('p', {}, 'Your workouts will show here.')];
  const status = { rest: 'Rest day', planned: 'Not started', started: 'Not finished' };
  return [h('h1', {}, 'History'), ...workouts.map((w) => h('div', { class: 'item' },
    h('h2', {}, niceDate(w.workout_date)),
    h('p', { class: 'quiet' }, [`Energy ${w.energy}`, w.note, status[w.status], w.pending && 'Saved on this phone'].filter(Boolean).join(' · ')),
    groups(w).map((g) => h('div', {}, `${g[0].exercise_name}: planned ${list(g.map((s) => s.planned))}`,
      w.status === 'done' && h('strong', {}, `, did ${list(g.map((s) => s.actual))}`)))))];
}

function progressScreen() {
  const { exercises, events } = store;
  const sum = (n) => n.reduce((a, b) => a + b, 0);
  return [h('h1', {}, 'Progress'), h('p', { class: 'quiet' }, 'Full numbers from your first day until now.'), ...exercises.map((e) => {
    const steps = [e.start_targets, ...events.filter((p) => p.exercise_id === e.id).map((p) => p.new_targets), e.targets];
    return h('div', { class: 'item' }, h('div', { class: 'plan' }, thumb(e.name), h('h2', {}, e.name), h('b', {}, list(e.targets))),
      line(steps.map(sum), `${e.name}: from ${sum(e.start_targets)} to ${sum(e.targets)} ${e.unit} in total`),
      h('p', {}, `An energy 3 day: ${list(setsFor(e.targets, 2))} now, ${list(setsFor(e.start_targets, 2))} on your first day.`));
  })];
}

function line(values, label) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const min = Math.min(...values), range = Math.max(...values) - min;
  const points = values.map((v, i) => `${(i / (values.length - 1)) * 100},${range ? 36 - ((v - min) / range) * 32 : 20}`);
  svg.setAttribute('viewBox', '0 0 100 40');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
  path.setAttribute('points', points.join(' '));
  svg.append(path);
  return svg;
}

function settingsScreen() {
  const { settings: current, exercises } = store;
  const days = new Set(current.workout_days);
  const rows = exercises.map((e) => ({ id: e.id, name: e.name, targets: [...e.targets] }));
  const removed = [];
  const box = h('div');

  const draw = () => box.replaceChildren(...rows.map((r) => h('div', { class: 'item' },
    h('label', {}, 'Exercise', h('input', { value: r.name, maxlength: 60, oninput: (e) => { r.name = e.target.value; } })),
    h('div', { class: 'sets' }, r.targets.map((n, i) => h('label', {}, `Set ${i + 1}`, h('input', {
      type: 'number', inputmode: 'numeric', min: 1, max: 1000, value: n, oninput: (e) => { r.targets[i] = Number(e.target.value); },
    })))),
    h('div', { class: 'row' },
      h('button', { type: 'button', disabled: r.targets.length >= 10, onclick: () => { r.targets.push(r.targets.at(-1)); draw(); } }, '+ Set'),
      h('button', { type: 'button', disabled: r.targets.length <= 1, onclick: () => { r.targets.pop(); draw(); } }, '− Set'),
      h('button', { type: 'button', onclick: () => { rows.splice(rows.indexOf(r), 1); if (r.id) removed.push(r.id); draw(); } }, 'Remove')))));
  draw();

  const save = async () => {
    if (!navigator.onLine) throw new Error('Saving settings needs internet.');
    if (rows.some((r) => !r.name.trim() || r.targets.some((n) => !Number.isInteger(n) || n < 1 || n > 1000))) {
      throw new Error('Every exercise needs a name and whole numbers from 1.');
    }
    await ok(db.from('settings').update({ workout_days: [...days].sort() }).eq('user_id', current.user_id));
    for (const [i, r] of rows.entries()) {
      const values = { name: r.name.trim(), targets: r.targets, position: i + 1 };
      if (r.id) await ok(db.from('exercises').update(values).eq('id', r.id));
      else r.id = (await ok(db.from('exercises').insert({ ...values, start_targets: r.targets }).select('id').single())).id;
    }
    if (removed.length) await ok(db.from('exercises').update({ active: false }).in('id', removed));
    await sync();
    show('settings');
    say('Saved.');
  };

  return [h('h1', {}, 'Settings'), h('h2', {}, 'Workout days'),
    h('div', { class: 'days' }, DAYS.map((name, i) => h('button', {
      type: 'button', 'aria-pressed': String(days.has(i + 1)),
      onclick: (e) => { days[days.has(i + 1) ? 'delete' : 'add'](i + 1); e.currentTarget.setAttribute('aria-pressed', String(days.has(i + 1))); },
    }, name))),
    h('h2', {}, 'Full numbers'), h('p', { class: 'quiet' }, 'Reps for each set on a normal day.'), box,
    button('Add exercise', async () => { rows.push({ name: '', targets: [5, 5] }); draw(); }),
    button('Save', save, { class: 'main' }),
    h('div', { class: 'row' }, button('Export my data', exportData), button('Sign out', signOut))];
}

async function signOut() {
  if (store.workouts.some((w) => w.pending) && !(await sync())) throw new Error('A workout is only saved on this phone. Go online first, then sign out.');
  await db.auth.signOut({ scope: 'local' });
  localStorage.removeItem(STORE);
  store = null;
}

async function exportData() {
  if (!navigator.onLine) throw new Error('Exporting needs internet.');
  const out = { exported_at: new Date().toISOString() };
  for (const table of ['settings', 'exercises', 'workouts', 'workout_sets', 'progress_events']) {
    out[table] = [];
    for (let from = 0; ; from += 1000) {
      const page = await ok(db.from(table).select('*').order(table === 'settings' ? 'user_id' : 'id').range(from, from + 999));
      out[table].push(...page);
      if (page.length < 1000) break;
    }
  }
  const url = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }));
  h('a', { href: url, download: `workout-${today()}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// ---- Start ----
tabs.addEventListener('click', (e) => { if (e.target.dataset.tab) show(e.target.dataset.tab); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden || tabs.hidden || !store.settings) return;
  if (shownDate !== today()) show('today');
  refresh();
});
for (const event of ['online', 'offline']) window.addEventListener(event, () => { showNotice(); if (!tabs.hidden) refresh(); });

function enter(id) {
  signedInAs = id;
  if (store?.user !== id) store = { user: id, settings: null, exercises: [], workouts: [], events: [] };
  tabs.hidden = false;
  if (store.settings) show('today');
  refresh().then(() => { if (!store.settings) show('today'); });
}

// Open straight from the copy on the phone, with or without internet
if (store?.settings && localStorage.getItem(TOKEN)) enter(store.user);

db.auth.onAuthStateChange((event, session) => {
  // Supabase asks for no calls inside this callback, so wait a moment
  setTimeout(() => {
    if (session) {
      if (session.user.id !== signedInAs) enter(session.user.id);
      else if (event === 'TOKEN_REFRESHED') refresh();
    } else if (event === 'SIGNED_OUT' || !signedInAs) {
      signedInAs = null; // unsaved workouts stay on the phone until the same person signs in again
      loginScreen();
    }
  });
});

navigator.serviceWorker?.register('sw.js').catch((e) => console.error('Offline copy:', e.message));
navigator.storage?.persist?.();
