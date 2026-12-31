import { addDays, nextWorkoutDate, isoDay, todayIn } from './supabase/functions/plan/rules.js';
import { nextReminder, secondTime } from './reminders.js';
import { buildPlan } from './supabase/functions/plan/planner.js';
import { buildGoal, dateAfter, dayProblems, goalDone, goalFinished, goalFits, goalNeedsUpdate, ownGoal, settingsProblems, sum } from './supabase/functions/plan/coach.js';
import { enough, howTo, isReached, mostSets, movesTo, pathOf, placeOf, readiness, setCount, skillOf, startLevel, startMoves, unitOf } from './supabase/functions/plan/ladder.js';
import { BOARD, board, lately, missedDays } from './streak.js';

// Links in emails come back here. Supabase clears the address, so look at it first.
const HOME = location.origin + location.pathname;
const link = new URLSearchParams(location.hash.slice(1));
let recovering = link.get('type') === 'recovery';

// The publishable key is meant to be public. Row Level Security protects the data.
const db = window.supabase.createClient('https://wenikctmqauntkixrgys.supabase.co', 'sb_publishable_2-wDdDYGKKtjJwuTNxLFTQ_OrBN9geu');

const view = document.getElementById('view');
const tabs = document.getElementById('tabs');
const corners = document.getElementById('corners');
const message = document.getElementById('message');
const notice = document.getElementById('notice');
const REST = 90; // seconds between two sets, for lists made before the AI chose the rest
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
// First tap asks, second tap does it
function sureButton(text, question, fn, props) {
  let asked = false;
  const el = button(text, async () => {
    if (asked) return fn();
    asked = true;
    el.textContent = question;
    el.classList.add('warn');
    setTimeout(() => { asked = false; el.textContent = text; el.classList.remove('warn'); }, 5000);
  }, props);
  return el;
}
const button = (text, fn, props = {}) => h('button', { type: 'button', onclick: act(fn), ...props }, text);
const niceDate = (date) => new Date(date + 'T00:00:00Z')
  .toLocaleDateString('en-ZA', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
const unitWord = (n, unit) => (n === 1 ? unit.replace(/s$/, '') : unit);
// [6, 6] is "2 sets of 6 reps", [7, 6] is "7 reps, then 6 reps"
function inWords(numbers, unit = 'reps') {
  const n = numbers.map((x) => x ?? 0);
  if (n.every((x) => x === 0)) return 'not done';
  if (n.every((x) => x === n[0])) return `${n.length} ${unitWord(n.length, 'sets')} of ${n[0]} ${unitWord(n[0], unit)}`;
  return n.map((x) => `${x} ${unitWord(x, unit)}`).join(', then ');
}
function groups(workout) {
  const map = new Map();
  for (const s of [...workout.workout_sets].sort((a, b) => a.position - b.position || a.set_no - b.set_no)) {
    const key = s.exercise_id ?? s.exercise_name;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(s);
  }
  return [...map.values()];
}
// The normal sets and the skill set of one exercise have their own name and unit
function parts(sets) {
  const names = [...new Set(sets.map((s) => s.exercise_name))];
  return names.map((name) => sets.filter((s) => s.exercise_name === name));
}
const named = (x) => `${x.name}, ${inWords(x.targets, unitOf(x.name))}`;

// ---- Pictures ----
// Matched by name, so a renamed exercise keeps its picture. Anything else gets the dumbbell.
const PICTURES = [[/pull.?up|chin.?up/i, 'pullups'], [/push.?up|press.?up|handstand|planche/i, 'pushups'], [/squat/i, 'squats'], [/(leg|knee).?raise|[lv]-sit/i, 'leg-raises'], [/bridge/i, 'bridges']];
const image = (name, props) => h('img', { src: `images/${name}.webp`, alt: '', onerror: (e) => e.target.remove(), ...props });
const thumb = (exercise) => image(PICTURES.find(([words]) => words.test(exercise))?.[1] ?? 'other', { class: 'thumb', width: 72, height: 72 });
const hero = (name, width, height) => image(name, { class: 'hero', width, height });

function medal() {
  const t = document.createElement('template');
  t.innerHTML = '<svg class="medal" viewBox="0 0 48 56" aria-hidden="true"><path fill="#1d4ed8" d="M10 0h12l6 20-9 5z"/><path fill="#2563eb" d="M38 0H26l-6 20 9 5z"/><circle cx="24" cy="37" r="18" fill="#c98a04"/><circle cx="24" cy="37" r="15" fill="#fbbf24"/><path fill="#fff3c4" d="m24 26 3.3 6.9 7.5 1-5.500 5.200 1.400 7.500-6.700-3.700-6.700 3.700 1.400-7.500-5.500-5.200 7.500-1z"/></svg>';
  return t.content.firstChild;
}

// A white tick or cross
function sign(done) {
  const t = document.createElement('template');
  t.innerHTML = `<svg class="sign" viewBox="0 0 24 24" aria-hidden="true"><path d="${done ? 'M5 13l5 5 9-11' : 'M6 6l12 12M18 6L6 18'}"/></svg>`;
  return t.content.firstChild;
}
const badge = (done) => h('span', { class: `badge ${done ? 'done' : 'missed'}`, role: 'img', 'aria-label': done ? 'Done' : 'Missed' }, sign(done));

// ---- Winning ----
// A short rising tune, made on the spot so it also works offline
function winSound() {
  try {
    const audio = new (window.AudioContext ?? window.webkitAudioContext)();
    const note = (pitch, at, length, type = 'square', volume = 0.07) => {
      const osc = audio.createOscillator(), gain = audio.createGain(), t = audio.currentTime + at;
      osc.type = type;
      osc.frequency.value = pitch;
      gain.gain.setValueAtTime(volume, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + length);
      osc.connect(gain).connect(audio.destination);
      osc.start(t);
      osc.stop(t + length);
    };
    [523.25, 659.25, 783.99].forEach((p, i) => note(p, i * 0.11, 0.18));
    note(1046.5, 0.36, 0.2);
    note(783.99, 0.52, 0.14);
    [1046.5, 1318.5, 1568].forEach((p) => note(p, 0.66, 1.1, 'triangle', 0.12));
    setTimeout(() => audio.close(), 2500);
  } catch (e) { console.error('Sound:', e.message); }
}

function celebrate(w) {
  winSound();
  const page = h('button', { type: 'button', class: 'win', onclick: () => page.remove() },
    h('span', { class: 'rays' }), medal(), h('strong', {}, 'You completed today'), h('span', { class: 'sub' }, inTotal(w)), h('small', {}, 'Tap to continue'));
  document.body.append(page);
  page.focus({ preventScroll: true });
}

// Soft snow and a slow breath while the rest timer runs
let snow;
function calm(on) {
  if (!on) { snow?.remove(); snow = null; return; }
  if (snow) return;
  snow = h('div', { id: 'calm', 'aria-hidden': 'true' }, Array.from({ length: 28 }, () => {
    const flake = h('i');
    const size = 5 + Math.random() * 9;
    Object.assign(flake.style, { left: `${Math.random() * 100}%`, width: `${size}px`, height: `${size}px`,
      animationDuration: `${9 + Math.random() * 9}s`, animationDelay: `${-Math.random() * 18}s` });
    return flake;
  }));
  document.body.append(snow);
}

// Once a day, when the app is first opened
function dailyBoard() {
  const date = today();
  const seen = `${date} ${store.user}`;
  if (tabs.hidden || localStorage.getItem('board-seen') === seen) return;
  localStorage.setItem('board-seen', seen);
  document.querySelector('.bubble')?.remove();
  const { settings, workouts } = store;
  const start = settings.created_at ? todayIn(settings.timezone, new Date(settings.created_at)) : workouts.at(-1)?.workout_date ?? date;
  const b = board({ start, today: date, workoutDays: settings.workout_days, workouts });
  const recent = lately({ today: date, workoutDays: settings.workout_days, workouts });
  const missed = b.tiles.filter((t) => t.state === 'missed').length;
  const bubble = h('section', { class: 'bubble', 'aria-label': 'Your 35 days' },
    h('div', { class: 'plan' }, h('h2', {}, `Day ${b.day} of ${BOARD}`), h('button', { type: 'button', class: 'close', 'aria-label': 'Close', onclick: () => { bubble.remove(); askOnce(); } }, sign(false))),
    h('p', {}, !recent.of ? 'Your first workout starts it.' : recent.of === 1 ? (recent.did ? 'You did your first workout.' : 'Today is a good day to start again.')
      : `You did ${recent.did} of your last ${recent.of} workouts.${b.inARow > 1 ? ` ${b.inARow} in a row right now.` : ''}`),
    h('div', { class: 'tiles', role: 'img', 'aria-label': `${b.tiles.filter((t) => t.state === 'done').length} done, ${missed} missed` },
      b.tiles.map((t, i) => h('i', { class: `tile ${t.state === 'rest' ? 'off' : t.state}${i === BOARD - 1 ? ' gold' : ''}${t.date === date ? ' now' : ''}` }, h('b', {}, i + 1),
        i === BOARD - 1 ? medal() : ['done', 'missed'].includes(t.state) && sign(t.state === 'done')))),
    h('div', { class: 'key' }, h('span', {}, badge(true), 'Done'), h('span', {}, badge(false), 'Missed'), h('span', {}, h('span', { class: 'badge off' }), 'Rest')));
  document.body.append(bubble);
}

// ---- Data ----
// The screens read this copy on the phone, so they work offline. sync() sends what is new and gets the latest.
const STORE = 'workout-data';
const KEPT = 200; // workouts kept on the phone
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
  if (!store.settings) { // someone new picks a starting level first
    store.fresh = !await ok(db.from('settings').select('user_id').maybeSingle());
    if (store.fresh) return;
  }
  const ups = [];
  for (const w of store.workouts.filter((x) => x.pending).reverse()) { // oldest first
    const sent = JSON.stringify(w);
    ups.push(...await ok(db.rpc('sync_workout', { p: w })));
    const now = store?.workouts.find((x) => x.workout_date === w.workout_date);
    if (JSON.stringify(now) === sent) { now.pending = false; keep(); } // unless it changed meanwhile
  }
  const [settings, exercises, workouts, events, goal] = await Promise.all([
    ok(db.from('settings').select('*').single()),
    ok(db.from('exercises').select('*').eq('active', true).order('position')),
    ok(db.from('workouts').select('*, workout_sets(*)').order('workout_date', { ascending: false }).limit(KEPT)),
    ok(db.from('progress_events').select('*').order('event_date')),
    ok(db.from('goals').select('*').maybeSingle()),
  ]);
  if (store?.user !== user) return;
  const mine = store.workouts.filter((w) => w.pending);
  store = { user, settings, exercises, events, goal,
    workouts: [...mine, ...workouts.filter((w) => !mine.some((m) => m.workout_date === w.workout_date))].sort(newestFirst) };
  keep();
  if (ups.length) say('You moved up: ' + ups.map((u) => named((u.kind === 'skill' || u.kind === 'step') && u.skill ? u.skill : u)).join('. ') + '.');
}

// Only what is visible, so a background sync never redraws the screen for nothing
const visible = () => JSON.stringify([store.settings, store.exercises, store.events.length, store.goal?.updated_at, store.workouts.map((w) =>
  [w.workout_date, w.status, w.reason, w.pending && 1, groups(w).map((g) => g.map((s) => [s.planned, s.actual, s.rest]))])]);

async function refresh() {
  const before = visible();
  if (await sync() && store?.settings) askLater();
  if (!store || tabs.hidden || tab === 'settings' || visible() === before) return;
  if (tab === 'today' && view.querySelector('.tick[aria-pressed="true"], .step, .energy')) return; // busy
  if (view.querySelector('.goal-form')) return;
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
  stopClock();
  tab = name;
  for (const b of document.querySelectorAll('[data-tab]')) {
    if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  if (!store.settings && store.fresh) return startScreen();
  tabs.hidden = corners.hidden = false;
  const content = !store.settings
    ? [h('h1', {}, 'Could not load'), h('p', {}, 'The first time needs internet. Check your signal and try again.'), button('Try again', refresh)]
    : { today: todayScreen, goal: goalScreen, history: historyScreen, settings: settingsScreen }[name]();
  view.replaceChildren(...content.filter(Boolean));
  if (toTop) window.scrollTo(0, 0);
}

// One circle for each workout day this week, green when it is done
function weekRow() {
  const date = today();
  const monday = addDays(date, 1 - isoDay(date));
  const days = DAYS.map((name, i) => ({ name, date: addDays(monday, i), planned: store.settings.workout_days.includes(i + 1) }))
    .map((d) => ({ ...d, done: store.workouts.some((w) => w.workout_date === d.date && w.status === 'done') }))
    .filter((d) => d.planned || d.done);
  return h('div', { class: 'week', role: 'img', 'aria-label': `This week: ${days.map((d) => `${d.name} ${d.done ? 'done' : 'not done'}`).join(', ')}` },
    days.map((d) => h('div', { class: `day${d.done ? ' done' : ''}${d.date === date ? ' now' : ''}` }, h('i', { class: 'check' }), h('small', {}, d.name))));
}

function loginScreen() {
  tabs.hidden = corners.hidden = true;
  document.querySelector('.bubble')?.remove();
  showNotice();
  const email = h('input', { type: 'email', autocomplete: 'username', required: true, value: typed });
  const password = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  view.replaceChildren(hero('welcome', 528, 640), h('h1', {}, 'Workout'), h('form', {
    onsubmit: act(async () => auth(await db.auth.signInWithPassword({ email: email.value.trim(), password: password.value }))),
  }, h('label', {}, 'Email', email), h('label', {}, 'Password', password), h('button', { class: 'main' }, 'Sign in')),
  h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => { typed = email.value.trim(); signUpScreen(); } }, 'Create account'),
    h('button', { type: 'button', class: 'link', onclick: () => { typed = email.value.trim(); forgotScreen(); } }, 'Forgot password?')), privacyLink());
}

// ---- Accounts ----
let typed = ''; // the email, kept when going from one form to the other
const LEAST = 8;
const PROBLEMS = [[/invalid login/i, 'That email and password do not match.'], [/not confirmed/i, 'Open the link in the email we sent you first, then sign in.'],
  [/signups? not allowed|signup.*disabled/i, 'New accounts are not open yet.'], [/rate limit|security purposes/i, 'Too many tries. Wait a while, then try again.'],
  [/not authorized|sending/i, 'The email could not be sent. Try again later.'], [/different from the old/i, 'Pick a password you did not use before.'],
  [/password/i, `Pick a stronger password, at least ${LEAST} characters.`]];
function auth({ data, error }) {
  if (error) { console.error(error); throw new Error(PROBLEMS.find(([words]) => words.test(error.message))?.[1] ?? error.message); }
  return data;
}
const privacyLink = () => h('p', { class: 'quiet' }, h('a', { href: 'privacy.html' }, 'Privacy policy'));
const newPassword = () => h('input', { type: 'password', autocomplete: 'new-password', required: true, minlength: LEAST });
const agree = (...words) => h('label', { class: 'agree' }, h('input', { type: 'checkbox', required: true }), h('span', {}, ...words));
const toLogin = () => h('button', { type: 'button', class: 'link', onclick: loginScreen }, 'Back to sign in');
const checkEmail = (text) => { view.replaceChildren(h('h1', {}, 'Check your email'), h('p', {}, text), h('p', { class: 'quiet' }, 'Nothing there after a few minutes? Look in your spam folder.'), toLogin()); window.scrollTo(0, 0); };

function signUpScreen() {
  const email = h('input', { type: 'email', autocomplete: 'username', required: true, value: typed });
  const password = newPassword();
  view.replaceChildren(h('h1', {}, 'Create account'), h('form', {
    onsubmit: act(async () => {
      typed = email.value.trim();
      const { session } = auth(await db.auth.signUp({ email: typed, password: password.value,
        options: { emailRedirectTo: HOME, data: { agreed_at: new Date().toISOString(), adult: true } } }));
      if (!session) checkEmail(`If ${typed} is new here, we sent it a link. Open it to finish your account. If you already have an account, just sign in.`);
    }),
  }, h('label', {}, 'Email', email), h('label', {}, `Password, at least ${LEAST} characters`, password),
  agree('I am 18 or older.'),
  agree('I agree to the ', h('a', { href: 'privacy.html', target: '_blank' }, 'privacy policy'), '. My workouts, energy and notes, also about pain, are saved and sent to an AI to plan my training.'),
  h('button', { class: 'main' }, 'Create account')), toLogin());
  window.scrollTo(0, 0);
}

function forgotScreen() {
  const email = h('input', { type: 'email', autocomplete: 'username', required: true, value: typed });
  view.replaceChildren(h('h1', {}, 'Forgot password'), h('p', {}, 'We send you a link to pick a new one.'), h('form', {
    onsubmit: act(async () => {
      typed = email.value.trim();
      auth(await db.auth.resetPasswordForEmail(typed, { redirectTo: HOME }));
      checkEmail(`If ${typed} has an account, we sent it a link. Open it to pick a new password.`);
    }),
  }, h('label', {}, 'Email', email), h('button', { class: 'main' }, 'Send the link')), toLogin());
  window.scrollTo(0, 0);
}

function newPasswordScreen(id) {
  tabs.hidden = corners.hidden = true;
  const password = newPassword();
  view.replaceChildren(h('h1', {}, 'New password'), h('form', {
    onsubmit: act(async () => {
      auth(await db.auth.updateUser({ password: password.value }));
      recovering = false;
      enter(id);
      say('Your new password is saved.');
    }),
  }, h('label', {}, `New password, at least ${LEAST} characters`, password), h('button', { class: 'main' }, 'Save')));
}

// Once, for someone new: what can you do now?
function startScreen() {
  if (view.querySelector('.start')) return; // do not lose what they filled in
  tabs.hidden = corners.hidden = true;
  const first = { Pullups: 0, Pushups: 5, Squats: 15, 'Hanging leg raises': 0, 'Glute bridges': 15 };
  const rows = startMoves.map(({ name, top }) => {
    const words = (n) => { const s = startLevel(name, n); return s.name === name ? inWords(s.targets) : s.name; };
    return { name, ...slider({ value: first[name], top, words, label: `${name} in one go`, ends: ['None', `${top} or more`], kind: 'level' }) };
  });
  view.replaceChildren(h('h1', { class: 'start' }, 'Where do you start?'),
    h('p', {}, 'How many can you do in one go, with good form? A guess is fine. We start easier than that and build up.'),
    ...rows.map((r) => h('div', { class: 'item' }, h('div', { class: 'plan' }, thumb(r.name), h('h2', {}, r.name)), r.el)),
    h('p', { class: 'quiet' }, 'You need a pullup bar. Without one, you can remove those two exercises in Settings.'),
    h('p', { class: 'quiet' }, 'This app is not medical advice. Ask a doctor first if you have an injury, a heart problem or another condition. Stop if something hurts or you feel dizzy.'),
    button('Start', async () => {
      await ok(db.rpc('start_account', { p_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        p_exercises: rows.map((r, i) => ({ ...startLevel(r.name, Number(r.input.value)), position: i + 1 })) }));
      if (!await sync() || !store?.settings) throw new Error('No connection. Try again when you have signal.');
      show('today');
      say('You train on Monday, Wednesday and Friday. You can change the days in Settings.');
    }, { class: 'main' }), button('Sign out', signOut, { class: 'link' }));
  window.scrollTo(0, 0);
}

// ---- Reminders ----
// Each phone that wants them has a row in push_devices. The database sends them, so the app can stay closed.
const PUSH_KEY = 'BP7-Zi8V_rPxh2GgqpZt4Yj3eezEnxA0aDGKvC6v7ScXtqd4O9ZsJ4Redv7SU7zCIAxOZymK5QGh8-l8W2yBIqk'; // the public half
const canPush = () => 'PushManager' in window && 'Notification' in window && !!navigator.serviceWorker;
const pushNow = async () => (canPush() ? (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() : null);

// Some phones never answer, so nothing here waits for ever
const within = (seconds, promise, words) => Promise.race([promise, new Promise((_, no) => setTimeout(no, seconds * 1000, new Error(words)))]);
const BLOCKED = 'Your phone blocks notifications for this app.';

// Some browsers never answer the question, but the permission itself does change, so watch that too
const permission = (live) => new Promise((done) => {
  const look = setInterval(() => { if (!live() || Notification.permission === 'granted') finish(Notification.permission); }, 500);
  const finish = (answer) => { clearInterval(look); done(answer); };
  Notification.requestPermission().then(finish, () => finish(Notification.permission));
});

// `live` turns false when the person switched off again while this was waiting
async function startReminders(live = () => true) {
  if (!navigator.onLine) throw new Error('Turning on reminders needs internet.');
  const answer = await permission(live); // the person may take their time here
  if (!live()) return;
  if (inApp) { if (answer === 'granted') localStorage.removeItem(REFUSED); else localStorage.setItem(REFUSED, '1'); }
  if (blocked()) throw new Error(BLOCKED);
  if (answer !== 'granted') throw new Error('Reminders stay off until you tap Allow. Switch on to be asked again.');
  const worker = await within(10, navigator.serviceWorker.ready, 'The app is not ready yet. Close it, open it again and try once more.');
  const key = Uint8Array.from(atob(PUSH_KEY.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const sub = await within(20, worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }), 'Your phone did not connect to its notification service. Open the app in Chrome and try there.');
  if (!live()) return;
  const { endpoint, keys } = sub.toJSON();
  try {
    await ok(db.from('push_devices').delete().eq('endpoint', endpoint));
    const { error } = await db.from('push_devices').insert({ endpoint, p256dh: keys.p256dh, auth: keys.auth });
    if (error && error.code !== '23505') throw new Error(error.message); // 23505: this phone is already in the list
  } catch (e) { await sub.unsubscribe(); throw e; }
}

async function stopReminders() {
  const sub = await within(10, pushNow(), 'Your phone did not answer. Try again.');
  if (!sub) return;
  await within(10, sub.unsubscribe(), 'Your phone did not answer. Try again.'); // from here on nothing can reach this phone
  await db.from('push_devices').delete().eq('endpoint', sub.endpoint);
}

// Every choice shows all the time, so people can see what is possible before turning anything on.
const timeIn = (timezone) => new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit' }).format(new Date());
const isOn = async () => {
  const sub = await pushNow();
  if (!sub || Notification.permission !== 'granted') return false;
  return !navigator.onLine || (await db.from('push_devices').select('endpoint').eq('endpoint', sub.endpoint)).data?.length !== 0;
};

// One state for the switch in Settings and for the window that asks. off, wait or on.
const bell = { state: 'off', tries: 0, slow: false, problem: '', paint: () => {} };
const WANTED = 'reminders-wanted'; // the person said yes, but the phone still blocks it
// The Android app opens this page with ?app. Only there can a button open the phone's settings.
const inApp = new URLSearchParams(location.search).has('app');
const ASKED = inApp ? 'reminders-asked-app' : 'reminders-asked'; // the app shares its storage with the browser
const openSettings = () => h('a', { class: 'go', href: 'intent://notifications#Intent;scheme=workout-app;package=io.github.salmaan730.workout;end',
  onclick: () => {
    localStorage.setItem(WANTED, '1');
    localStorage.setItem(WENT, '1');
    setTimeout(() => { if (bell.state === 'wait') { bell.tries += 1; setBell('off'); } }, 500); // start afresh after coming back
  } }, 'Open phone settings'); // see android/
// In the app the browser never says "denied", so the page can ask again after the settings. See android/
const REFUSED = 'reminders-refused', WENT = 'reminders-went-to-settings';
const blocked = () => Notification.permission === 'denied' || (inApp && Notification.permission !== 'granted' && !!localStorage.getItem(REFUSED));
const canTurnOn = () => localStorage.getItem(WANTED) && (Notification.permission === 'granted' || (inApp && localStorage.getItem(WENT)));
function setBell(state, problem = '') {
  Object.assign(bell, { state, problem, slow: false });
  bell.paint();
  paintAsk();
}
async function turnOn() {
  const mine = ++bell.tries, live = () => mine === bell.tries;
  localStorage.setItem(WANTED, '1');
  localStorage.removeItem(WENT);
  setBell('wait');
  setTimeout(() => { if (live() && bell.state === 'wait') { bell.slow = true; bell.paint(); paintAsk(); } }, 6000);
  try {
    await startReminders(live);
    if (live()) { localStorage.removeItem(WANTED); setBell('on'); say('Reminders are on for this phone.'); }
  } catch (e) {
    console.error(e);
    if (!live()) return;
    setBell('off', e.message);
    if (blocked()) openAsk(); // shows where to allow it
  }
  if (!live() && bell.state === 'off') await stopReminders().catch((e) => console.error(e)); // it finished after it was switched off
}
async function turnOff() {
  const before = bell.state, mine = ++bell.tries;
  localStorage.removeItem(WANTED);
  setBell('off');
  say('Reminders are off for this phone.');
  try { await stopReminders(); } catch (e) { console.error(e); if (mine === bell.tries) { setBell(before === 'on' ? 'on' : 'off'); say(e.message); } }
}

// ---- The window that asks once ----
let ask = null;
function closeAsk() { // by a button, or by the phone's own back
  if (!ask) return;
  const old = ask;
  ask = null;
  old.close();
  old.remove();
  if (bell.state === 'wait') turnOff();
}
function openAsk() {
  if (ask && !ask.open) closeAsk();
  if (!ask) {
    ask = h('dialog', { class: 'ask', 'aria-labelledby': 'ask-title', onclose: closeAsk });
    document.body.append(ask);
    paintAsk();
    ask.showModal();
  } else paintAsk();
}
// In a browser the page may not open the phone's settings by itself, so there it says where to tap
function wayThere() {
  if (inApp) return openSettings();
  const apple = /iphone|ipad/i.test(navigator.userAgent), installed = matchMedia('(display-mode: standalone)').matches;
  const steps = apple ? ['Open Settings on your phone.', 'Tap Notifications, then Workout.', 'Switch on Allow Notifications.']
    : installed ? ['Go to your home screen and hold your finger on the Workout icon.', 'Tap App info, or the small i.', 'Tap Notifications and switch them on.']
      : ['Tap the small icon to the left of the web address, at the top.', 'Tap Permissions, then Notifications.', 'Switch them on. If you do not see it there, open your phone settings, then Apps, your browser, Notifications.'];
  return h('ol', {}, steps.map((t) => h('li', {}, t)));
}
function paintAsk() {
  if (!ask) return;
  const close = (text, props) => button(text, async () => closeAsk(), props);
  const title = (text) => h('h2', { id: 'ask-title' }, text);
  const main = { class: 'main' }, at = (store.settings.remind_at ?? '16:00').slice(0, 5);
  const no = () => button('Not now', async () => { localStorage.removeItem(WANTED); closeAsk(); });
  const go = (text) => h('button', { type: 'button', class: 'main', onclick: turnOn }, text);
  ask.replaceChildren(...(bell.state === 'on' ? [title('Reminders are on'), h('p', {}, `You get one at ${at} on your workout days. You can change it in Settings.`), close('Done', main)]
    : bell.state === 'off' && blocked() ? [title('Allow notifications'), h('p', {}, inApp ? 'Tap the button, switch notifications on, then come back.' : 'Your phone blocks them for this app. Only you can change that:'), wayThere(),
      ...(inApp ? [] : [h('p', { class: 'quiet' }, 'Then come back here. The app sees it and switches your reminders on.'), go('I allowed it')]), no()]
      : bell.state === 'wait' ? [title(bell.slow ? 'Still waiting' : 'Tap Allow'), h('p', {}, bell.slow ? 'If your phone does not ask, you can allow it yourself:' : 'Your phone asks if this app may send notifications.'), bell.slow ? wayThere() : '', no()]
        : bell.problem ? [title('That did not work'), h('p', {}, bell.problem), go('Try again'), no()]
          : [title('Want a reminder?'), h('p', {}, `One notification at ${at} on your workout days. None if you already trained. You can change the time or switch it off in Settings.`), go('Allow reminders'), no()]));
}
// Once on each phone, after the first screen has loaded
async function askOnce() {
  if (!canPush() || tabs.hidden || !store?.settings || document.querySelector('.bubble')) return;
  if (await isOn()) { if (!bell.tries) setBell('on'); return; }
  if (canTurnOn()) return turnOn(); // allowed in the phone's settings meanwhile
  if (localStorage.getItem(ASKED) || tab !== 'today' || bell.state !== 'off') return;
  localStorage.setItem(ASKED, '1');
  openAsk();
}
// Back from the phone's settings
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && store?.settings && canPush() && bell.state === 'off' && canTurnOn()) turnOn();
});

function reminders() {
  const place = h('div', { class: 'reminders' });
  const save = async (values, words) => {
    if (!navigator.onLine) throw new Error('Changing reminders needs internet.');
    const next = { remind_at: '16:00', ...store.settings, ...values }; // an older copy on the phone has no time yet
    if (next.remind_again && next.remind_again.slice(0, 5) <= next.remind_at.slice(0, 5)) throw new Error('The second reminder must be later than the first.');
    await ok(db.from('settings').update(values).eq('user_id', store.user));
    Object.assign(store.settings, values);
    keep();
    say(bell.state === 'on' ? words : `${words} Turn on reminders to get them.`);
  };
  // Draws again after every change, so a change that failed jumps back
  const change = (fn) => act(async (e) => { try { await fn(e); } finally { draw(); } });
  const toggle = (text, checked, fn, more = {}) => {
    const input = h('input', { type: 'checkbox', role: 'switch', checked, ...more });
    input.addEventListener('change', change(() => fn(input.checked)));
    return h('label', { class: 'toggle' }, h('span', {}, text), h('b', {}, checked ? 'On' : 'Off'), input);
  };
  const timeField = (text, value, fn) => {
    const input = h('input', { type: 'time', required: true, value });
    input.addEventListener('change', change(async () => { if (input.value) await fn(input.value); }));
    return h('label', {}, text, input);
  };

  function draw() {
    const s = { ...store.settings, remind_at: store.settings.remind_at ?? '16:00' };
    const today = todayIn(s.timezone), at = s.remind_at.slice(0, 5), again = s.remind_again?.slice(0, 5);
    const paused = s.remind_from > today;
    const finished = store.workouts.some((w) => w.workout_date === today && ['started', 'done', 'rest'].includes(w.status));
    const next = nextReminder(s, today, timeIn(s.timezone), finished);
    const day = next && (next.date === today ? 'today' : next.date === addDays(today, 1) ? 'tomorrow' : niceDate(next.date));
    const apple = /iphone|ipad/i.test(navigator.userAgent);
    const status = !canPush() ? (apple ? 'On an iPhone, first tap Share, then Add to Home Screen. Open the app from there and come back here.' : 'This browser cannot show reminders. Open the app in Chrome on your phone.')
      : bell.state === 'wait' ? (bell.slow ? 'Still waiting for your phone.' : 'Turning on. Tap Allow if your phone asks.')
        : bell.state === 'off' ? (blocked() ? 'Your phone blocks notifications for this app.' : bell.problem || 'You get no reminders on this phone.')
          : next ? `Next one: ${day} at ${next.time}.` : 'No workout days are chosen, so nothing comes.';
    const main = h('input', { type: 'checkbox', role: 'switch', checked: bell.state === 'on', class: bell.state, disabled: !canPush(), onchange: () => (bell.state === 'off' ? turnOn() : turnOff()) });
    const pause = h('select', {}, [['', 'Not paused'], ...(paused ? [['now', `Paused until ${niceDate(s.remind_from)}`]] : []), ['1', 'Skip today'], ['7', 'Pause for a week'], ['14', 'Pause for two weeks']]
      .map(([value, text]) => h('option', { value }, text)));
    pause.value = paused ? 'now' : '';
    pause.addEventListener('change', change(async () => {
      if (pause.value === 'now') return;
      const from = pause.value ? addDays(today, Number(pause.value)) : null;
      await save({ remind_from: from }, from ? `Paused until ${niceDate(from)}.` : 'Not paused any more.');
    }));
    place.replaceChildren(
      h('label', { class: 'toggle' }, h('span', {}, 'Reminders on this phone'), h('b', {}, { on: 'On', off: 'Off', wait: 'Wait' }[bell.state]), main),
      h('p', { class: 'quiet' }, status),
      canPush() && (bell.slow || (bell.state === 'off' && blocked())) ? (inApp ? openSettings() : button('Show me where to allow it', async () => openAsk())) : '',
      timeField('Time', at, (v) => save({ remind_at: v }, `Your reminder comes at ${v}.`)),
      toggle('Remind me again if I have not trained', !!again, (want) => save({ remind_again: want ? secondTime(at) : null }, want ? `A second one comes at ${secondTime(at)}.` : 'Only one reminder a day.')),
      again ? timeField('Second time', again, (v) => save({ remind_again: v }, `The second one comes at ${v}.`)) : '',
      toggle('A message on rest days too', !!s.remind_rest, (want) => save({ remind_rest: want }, want ? 'You also get a message on rest days.' : 'Nothing comes on rest days.')),
      h('label', {}, 'Take a break from reminders', pause),
      bell.state === 'on' ? button('Send a test now', async () => { await startReminders(); say('Sent. It should arrive within a minute.'); }) : '');
  }
  bell.paint = draw;
  draw();
  isOn().then((yes) => { if (!bell.tries && yes !== (bell.state === 'on')) setBell(yes ? 'on' : 'off'); }).catch((e) => console.error('Reminders:', e.message));
  return place;
}

// Typing the password again, so nobody else with the phone can do it
function deleteAccount(place) {
  const password = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  place.replaceChildren(h('form', { class: 'advice', onsubmit: act(async () => {
    if (!navigator.onLine) throw new Error('Deleting needs internet.');
    const { email } = (await db.auth.getSession()).data.session.user;
    auth(await db.auth.signInWithPassword({ email, password: password.value }));
    while (running) await running.catch(() => {});
    await ok(db.rpc('delete_account'));
    await forget();
    say('Your account and everything in it is deleted.');
  }) }, h('h2', {}, 'Delete your account?'), h('p', {}, 'Your login, workouts, notes and goals are deleted for good. Export your data first if you want to keep it.'),
  h('label', {}, 'Your password', password),
  h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => place.replaceChildren() }, 'Keep it'), h('button', { class: 'danger' }, 'Delete for good'))));
  place.scrollIntoView({ block: 'center' });
}

function todayScreen() {
  const { settings } = store;
  const date = (shownDate = today());
  const workout = store.workouts.find((w) => w.workout_date === date);
  const next = nextWorkoutDate(date, settings.workout_days);
  const nextLine = h('p', {}, next ? `Next workout: ${niceDate(next)}.` : 'Pick your workout days in Settings.');

  if (workout?.status === 'done') return [bar(workout.workout_sets.filter((s) => s.actual > 0).length, workout.workout_sets.length).el, hero('done', 880, 572), h('h1', {}, 'Done'),
    h('p', { class: 'total' }, `${inTotal(workout)} today`), weekRow(), nextLine, ...groups(workout).flatMap(parts).map((g) => planRow(g, 'actual'))];
  if (workout?.status === 'started') return todoScreen(workout);
  if (!settings.workout_days.includes(isoDay(date))) return [hero('rest', 880, 628), h('h1', {}, 'No workout today'), nextLine, weekRow()];
  if (!workout) return checkIn();
  const again = button('Change energy', async () => view.replaceChildren(...checkIn(workout)), { class: 'link' });
  if (workout.status === 'rest') return [hero('rest', 880, 628), h('h1', {}, 'Rest day'), h('p', {}, workout.reason), nextLine, again];
  return todoScreen(workout);
}

const inTotal = (w) => {
  const reps = sum(w.workout_sets.filter((s) => s.unit === 'reps').map((s) => s.actual ?? 0));
  const sets = w.workout_sets.filter((s) => s.actual > 0).length;
  return reps ? `${reps} ${unitWord(reps, 'reps')}` : `${sets} ${unitWord(sets, 'sets')}`;
};
const planRow = (sets, field) => h('div', { class: 'item plan' }, thumb(sets[0].exercise_name), h('h2', {}, sets[0].exercise_name), h('span', { class: 'words' }, inWords(sets.map((s) => s[field]), sets[0].unit)));

// A slider from 0 to 10, or another top, with its number and word above it
function slider({ value, top = 10, words, label, ends, kind, onchange }) {
  const big = h('b'), word = h('span');
  const input = h('input', { type: 'range', min: 0, max: top, step: 1, value, 'aria-label': label, class: kind });
  const paint = () => {
    big.textContent = input.value;
    word.textContent = words(Number(input.value));
    input.setAttribute('aria-valuetext', `${input.value} out of ${top}, ${word.textContent}`);
  };
  input.addEventListener('input', () => { paint(); onchange?.(Number(input.value)); });
  paint();
  return { el: h('div', { class: 'slider' }, h('p', { class: 'reading' }, big, word), input, h('div', { class: 'ends' }, ends.map((e) => h('small', {}, e)))), input };
}
const energyWord = (n) => (n === 0 ? 'Rest day' : n <= 2 ? 'Very low' : n <= 4 ? 'Low' : n <= 7 ? 'Normal' : 'Great');
const effortWord = (n) => (n <= 3 ? 'Easy' : n <= 6 ? 'Okay' : n <= 8 ? 'Hard' : 'Too hard');

// Set to 6, so most days it is one tap
function checkIn(previous) {
  const note = h('input', { maxlength: 300, placeholder: 'For example: sore shoulder', value: previous?.note ?? '' });
  const energy = slider({ value: previous?.energy ?? 6, words: energyWord, label: 'Energy', ends: ['Not feeling it', 'Ready to go'], kind: 'energy' });
  return [weekRow(), h('h1', {}, 'How is your energy?'), h('p', { class: 'quiet' }, 'Body and mood together.'), energy.el,
    h('label', {}, 'Anything sore? (optional)', note),
    button('Make my list', () => getPlan({ energy: Number(energy.input.value), note: note.value.trim() }), { class: 'main' }),
    h('div', { class: 'coach' }, h('h2', {}, 'Your AI coach'),
      h('p', {}, 'It looks at your energy, your note and your last workouts, then plans today around you. It picks what gets harder, sets your rest and leaves out what hurts. It follows rules based on training research, so you only move up when you are ready.'))];
}

async function getPlan(input) {
  let planned = false;
  asked = null;
  if (input.note && input.energy !== 0 && navigator.onLine) { // a note can change what to skip, so wait for the AI
    say('Making your plan…');
    const ready = await Promise.race([sync(), new Promise((r) => setTimeout(r, 8000, false))]);
    if (ready) {
      const { error } = await db.functions.invoke('plan', { body: input, timeout: 20000 });
      if (error) console.error('Plan function:', error.message);
      else planned = await sync();
    }
    say('');
  }
  // Otherwise the number rules give the list at once, and askLater() lets the AI add to it
  if (!planned) putWorkout(await buildPlan(store, input, null));
  show('today');
  if (!planned) refresh();
}

// The AI adds its line and checks the list a moment after it appears, or once there is internet
let asked;
async function askLater() {
  const w = store?.workouts.find((x) => x.workout_date === today());
  if (asked === today() || w?.status !== 'planned' || w.source !== 'fallback' || w.adjusted) return;
  asked = today();
  const { error } = await db.functions.invoke('plan', { body: { energy: w.energy, note: w.note ?? '' }, timeout: 20000 });
  if (error) return console.error('Plan function:', error.message);
  const now = store?.workouts.find((x) => x.workout_date === w.workout_date);
  if (now?.status === 'planned' && (now.energy !== w.energy || (now.note ?? '') !== (w.note ?? ''))) { asked = null; putWorkout(now); } // changed meanwhile
  if (store) refresh();
}

// ---- The list ----
// Ticks stay on the phone until the workout is finished, so every tap can be undone.
const ticksKey = (date) => `ticks-${store.user}-${date}`;
const readTicks = (date) => ({ done: {}, reps: {}, rests: {}, ...JSON.parse(localStorage.getItem(ticksKey(date)) ?? '{}') });
const setId = (s) => `${s.exercise_id}-${s.set_no}`;
const clockText = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

let clock, awake;
function stopClock() {
  calm(false);
  clearInterval(clock);
  awake?.then((lock) => lock?.release()).catch(() => {});
  awake = null;
}

function bar(done, all, label = 'Sets done') {
  const fill = h('i');
  const track = h('div', { class: 'bar', role: 'progressbar', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': all }, fill);
  const el = h('div', { class: 'progress' }, track, medal());
  const set = (n) => { fill.style.width = `${(n / all) * 100}%`; track.setAttribute('aria-valuenow', n); el.classList.toggle('full', n >= all); };
  set(done);
  return { el, set };
}

function finish(date, effort = null) {
  const w = store?.workouts.find((x) => x.workout_date === date);
  if (!w || w.status === 'done') return;
  const t = readTicks(date);
  putWorkout({ ...w, status: 'done', completed_at: new Date().toISOString(), effort: t.effort ?? effort,
    workout_sets: w.workout_sets.map((s) => ({ ...s, actual: t.done[setId(s)] ? t.reps[setId(s)] ?? s.planned : 0 })) });
  localStorage.removeItem(ticksKey(date));
}

// A workout left half done on an earlier day is saved with what was ticked
function closeOldDays() {
  for (const w of store.workouts) {
    if (w.status === 'started' && w.workout_date < today() && Object.keys(readTicks(w.workout_date).done).length) finish(w.workout_date);
  }
}

const MOVE_WORDS = { rep: 'more reps', set: 'one more set', skill: 'more on your skill set', step: 'one more skill set' };
const moveText = (m, before) => (m.kind === 'step' && setCount(m) > setCount(before) ? 'your first skill set' : MOVE_WORDS[m.kind]);
function newToday(w, id) {
  const move = w.moves?.find((m) => m.exercise_id === id);
  return move && h('small', { class: 'new' }, `New today: ${moveText(move, { targets: move.old_targets ?? move.targets, skill: move.old_skill })}`);
}

function todoScreen(w, editing = false) {
  const date = w.workout_date;
  const t = readTicks(date);
  const save = () => localStorage.setItem(ticksKey(date), JSON.stringify(t));
  const count = () => w.workout_sets.filter((s) => t.done[setId(s)]).length;
  const reps = (s) => t.reps[setId(s)] ?? s.planned;
  const unit = (s) => unitWord(reps(s), s.unit);
  const progress = bar(count(), w.workout_sets.length);
  const boxes = new Map();
  const rests = new Map();
  const lower = h('p');
  let sure = false;
  const done = button('Done', async () => {
    if (count() < w.workout_sets.length && !sure) { sure = true; paint(); return; }
    const all = count() === w.workout_sets.length;
    finish(date, 5);
    show('today');
    if (all) celebrate(store.workouts.find((x) => x.workout_date === date));
    refresh();
  }, { class: 'main' });

  const effort = slider({ value: t.effort ?? 5, words: effortWord, label: 'How hard was it', ends: ['Easy', 'Too hard'], kind: 'effort', onchange: (n) => { t.effort = n; save(); } });
  const ending = h('div', { class: 'ending' }, h('h2', {}, 'How hard was it?'), h('p', { class: 'quiet' }, 'Best is 5 to 8, when you could still do 1 to 3 more good reps.'), effort.el, done);

  const paint = () => {
    for (const [s, box] of boxes) box.setAttribute('aria-pressed', String(!!t.done[setId(s)]));
    progress.set(count());
    done.textContent = sure ? `Save ${count()} of ${w.workout_sets.length} sets?` : 'Done';
    ending.hidden = editing || !count();
    lower.replaceChildren(
      h('button', { type: 'button', class: 'link', onclick: () => redraw(!editing) }, editing ? 'Finished changing' : 'Did a different number?'),
      ...(w.status === 'planned' && !count() && !editing ? [button('Change energy', async () => { stopClock(); view.replaceChildren(...checkIn(w)); }, { class: 'link' })] : []));
  };
  const paintRest = () => {
    const running = Object.entries(t.rests).filter(([, r]) => r.until > Date.now()).sort(([, a], [, b]) => b.from - a.from);
    for (const [id, { el, long }] of rests) {
      const mine = t.rests[id];
      const on = !!mine;
      const left = on ? Math.max(0, Math.ceil((mine.until - Date.now()) / 1000)) : null;
      const calmest = !!left && running[0]?.[0] === id; // one breath to follow, on the newest timer
      el.classList.toggle('on', on);
      el.firstChild.textContent = calmest ? (Math.floor(Math.max(0, long - left) / 4) % 2 ? 'Breathe out' : 'Breathe in') : 'Rest';
      el.classList.toggle('breathing', calmest);
      el.lastChild.textContent = !on ? clockText(long) : left ? clockText(left) : 'Go';
      if (left === 0 && !mine.rung) { mine.rung = true; save(); navigator.vibrate?.(300); }
    }
    calm(running.length > 0);
    if (!running.length) { clearInterval(clock); awake?.then((lock) => lock?.release()).catch(() => {}); awake = null; }
  };
  const runRest = () => {
    clearInterval(clock);
    paintRest();
    if (!Object.values(t.rests).some((r) => r.until > Date.now())) return;
    clock = setInterval(paintRest, 250);
    awake ??= navigator.wakeLock?.request('screen').catch(() => null); // keeps the screen on while resting
  };
  const redraw = (edit) => { stopClock(); view.replaceChildren(...todoScreen(w, edit).filter(Boolean)); };

  // Every set has its own timer, so several can count at once. Starting the next set ends the rest before it.
  const tap = (s, before, next) => {
    const id = setId(s);
    sure = false;
    if (t.done[id]) { delete t.done[id]; delete t.rests[id]; } else {
      t.done[id] = true;
      if (before) delete t.rests[setId(before)];
      if (next && !t.done[setId(next)]) t.rests[id] = { from: Date.now(), until: Date.now() + (s.rest ?? REST) * 1000 };
    }
    save();
    if (w.status === 'planned') { w = { ...w, status: 'started' }; putWorkout(w); refresh(); }
    paint();
    runRest();
  };
  const step = (s, by, label) => h('button', { type: 'button', class: 'step', 'aria-label': `${label} ${s.exercise_name} set ${s.set_no}`,
    onclick: (e) => {
      t.reps[setId(s)] = Math.min(10000, Math.max(0, reps(s) + by));
      save();
      e.currentTarget.parentElement.querySelector('b').textContent = reps(s);
    } }, by > 0 ? '+' : '−');

  // The skill set gets its own small heading inside the exercise
  const rungOf = (sets) => placeOf(sets[0].exercise_name)?.i ?? 0;
  const mainOf = (own) => [...own].sort((a, b) => rungOf(a) - rungOf(b)).at(own.length > 1 ? -2 : 0); // the last one is the skill, before the normal one come the kept skills
  const tip = (sets) => { const text = howTo(sets[0].exercise_name, sets.map((s) => s.planned)); return text && h('p', { class: 'quiet how' }, text); };
  const rows = groups(w).map((g) => ({ g, own: parts(g) })).map(({ g, own }) => h('div', { class: 'item' },
    h('div', { class: 'plan' }, thumb(g[0].exercise_name), h('div', {}, h('h2', {}, mainOf(own)[0].exercise_name), newToday(w, g[0].exercise_id))),
    own.length === 1 && tip(g),
    h('div', { class: g.length > 2 ? 'todo tall' : 'todo' }, g.flatMap((s, i) => {
      const part = own.length > 1 && own.find((p) => p[0] === s);
      const head = part ? [h('div', { class: 'part' }, h('h3', {}, s.exercise_name, rungOf(part) === Math.max(...own.map(rungOf)) && h('small', {}, part.length > 1 ? 'Skill sets' : 'Skill set'), rungOf(part) < rungOf(mainOf(own)) && h('small', {}, 'Skill you keep')), tip(part))] : [];
      if (editing) return [...head, h('div', { class: 'change' }, step(s, -1, 'Fewer'), h('b', {}, reps(s)), step(s, 1, 'More'))];
      const box = h('button', { type: 'button', class: 'tick', 'aria-label': `${s.exercise_name} set ${s.set_no}, ${reps(s)} ${unit(s)}`,
        onclick: () => tap(s, g[i - 1], g[i + 1]) }, h('span', { class: 'check' }),
        h('span', { class: 'what' }, h('small', {}, `Set ${s.set_no}`), h('span', {}, h('b', {}, reps(s)), ` ${unit(s)}`)));
      boxes.set(s, box);
      if (i === g.length - 1) return [...head, box];
      const rest = h('div', { class: 'rest' }, h('small', {}, 'Rest'), h('span'));
      rests.set(setId(s), { el: rest, long: s.rest ?? REST });
      return [...head, box, rest];
    }))));
  paint();
  if (!editing) runRest();
  return [progress.el, weekRow(), h('h1', {}, 'Today'), h('p', { class: 'quiet' }, w.source === 'ai' && h('b', {}, 'Your AI coach: '), w.reason),
    w.skipped.length > 0 && h('p', { class: 'quiet' }, `Skipped today: ${w.skipped.join(', ')}.`), ...rows, ending, lower];
}

// The phone keeps the latest 200 workouts. Older ones are fetched when asked for.
let older = [];
let oldest = false;
async function showOlder() {
  if (!navigator.onLine) throw new Error('Older workouts need internet.');
  const last = [...store.workouts, ...older].at(-1).workout_date;
  const page = await ok(db.from('workouts').select('*, workout_sets(*)').lt('workout_date', last).order('workout_date', { ascending: false }).limit(KEPT));
  older.push(...page);
  oldest = page.length < KEPT;
  show('history', false);
}

function historyScreen() {
  const { settings } = store;
  const workouts = [...store.workouts, ...older.filter((o) => !store.workouts.some((w) => w.workout_date === o.workout_date))];
  if (!workouts.length) return [h('h1', {}, 'History'), h('p', {}, 'Your workouts will show here.')];
  const status = { rest: 'Rest day', planned: 'Not started', started: 'Not finished' };
  const missed = missedDays({ today: today(), workoutDays: settings.workout_days, workouts }).map((date) => ({ workout_date: date, missed: true }));
  const days = [...workouts, ...missed].sort((a, b) => (a.workout_date < b.workout_date ? 1 : -1));
  const title = (w) => {
    const done = w.status === 'done';
    const mark = done || (w.status !== 'rest' && w.workout_date < today());
    return h('div', { class: 'plan date' }, h('h2', {}, niceDate(w.workout_date)), mark && badge(done));
  };
  const more = !oldest && store.workouts.length >= KEPT && h('p', {}, button('Show older workouts', showOlder));
  return [h('h1', {}, 'History'), ...days.map((w) => w.missed ? h('div', { class: 'item' }, title(w), h('p', { class: 'quiet' }, 'Missed.')) : h('div', { class: 'item' },
    title(w),
    h('p', { class: 'quiet' }, [`Energy ${w.energy} out of 10`, w.effort != null && `Felt ${effortWord(w.effort).toLowerCase()}, ${w.effort} out of 10`, w.note, status[w.status], w.pending && 'Saved on this phone'].filter(Boolean).join('. ') + '.'),
    groups(w).flatMap(parts).map((g) => {
      const plan = inWords(g.map((s) => s.planned), g[0].unit);
      const did = inWords(g.map((s) => s.actual), g[0].unit);
      return h('p', { class: 'did' }, h('strong', {}, g[0].exercise_name), h('br'),
        w.status !== 'done' ? `Planned ${plan}` : did === 'not done' ? `Not done. Planned ${plan}` : did === plan ? `Did ${did}` : `Did ${did}. Planned ${plan}`, '.');
    }),
    sureButton('Delete', 'Delete this day for good?', () => deleteDay(w.workout_date), { class: 'link danger', 'aria-label': null }))), more];
}

async function deleteDay(date) {
  if (!navigator.onLine) throw new Error('Deleting needs internet.');
  while (running) await running.catch(() => {});
  await ok(db.rpc('delete_workout', { p_date: date }));
  store.workouts = store.workouts.filter((w) => w.workout_date !== date);
  older = older.filter((w) => w.workout_date !== date);
  localStorage.removeItem(ticksKey(date));
  keep();
  await sync();
  if (tab === 'history') show('history', false);
  say('Deleted.');
}

let goalTried;
let goalAsking = false;
async function askGoal() {
  if (goalTried === today() || !navigator.onLine || !store.exercises.length || !goalNeedsUpdate(store.goal, store.exercises, today(), store.workouts)) return;
  goalTried = today();
  goalAsking = true;
  await sync(); // the AI should see the latest workout
  const { error } = await db.functions.invoke('plan', { body: { kind: 'goal' }, timeout: 20000 });
  if (error) console.error('Goal:', error.message);
  goalAsking = false;
  if (!store) return;
  await sync();
  if (tab === 'goal' && !tabs.hidden) show('goal', false);
}

const MILESTONES = [1, 5, 10, 25, 50, 75, 100, 150];
const monthOf = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-ZA', { timeZone: 'UTC', month: 'long', year: 'numeric' });
const VIEW = 'goal-view';

function goalScreen() {
  const { exercises, settings, workouts, goal: saved } = store;
  if (!exercises.length) return [h('h1', {}, 'End goal'), h('p', {}, 'Add an exercise in Settings first.')];
  const date = today();
  const workoutDays = settings.workout_days;
  const waiting = goalFinished(saved, workouts, date) || !saved?.total || exercises.some((e) => !saved.items.some((i) => i.exercise_id === e.id && goalFits(i)));
  const goal = waiting ? buildGoal(saved, exercises, { today: date, workoutDays, workouts }) : saved;
  askGoal();

  const done = Math.min(goal.total, goalDone(goal, workouts));
  const items = exercises.map((exercise) => {
    const i = goal.items.find((x) => x.exercise_id === exercise.id);
    const end = { name: i.name, targets: i.goal, skill: i.skill };
    const ready = readiness(exercise, workouts, { days: workoutDays.length, today: date, goalReps: i.own && i.name === exercise.name ? Math.max(...i.goal) : 0 });
    const reached = isReached(exercise, end, i.own);
    const ups = movesTo(exercise, end, workoutDays.length, i.own);
    const earned = Math.min(1, ready.clean / ready.need); // how much of the next move is done
    // Without an own goal this lands with the last box
    const left = reached ? 0 : !i.own ? Math.max(1, goal.total - done) : ups == null ? null : Math.max(1, Math.ceil((ups - earned) * i.pace));
    const when = left ? dateAfter(left, workoutDays, date) : null;
    return { ...i, exercise, end, ready, reached, ups, earned, left, when };
  });

  const showing = localStorage.getItem(VIEW) === 'graph' ? 'graph' : 'boxes';
  const choice = h('div', { class: 'switch', role: 'group', 'aria-label': 'View' }, [['boxes', 'Boxes'], ['graph', 'Graph']].map(([key, name]) =>
    h('button', { type: 'button', 'aria-pressed': String(showing === key), onclick: () => { localStorage.setItem(VIEW, key); show('goal', false); } }, name)));
  const near = [...MILESTONES.filter((n) => n < goal.total), goal.total].find((n) => n > done);
  const cheer = !done ? 'Your first box is waiting.' : !near ? 'Every box is ticked. Well done.' : near === goal.total ? `Only ${near - done} more to your end goal.` : `${near - done} more to reach ${near}.`;
  const about = !waiting ? saved.note : goalAsking ? 'The AI is working out your pace…'
    : navigator.onLine ? 'This is a rough start. The AI will try again next time you open the app.'
      : 'This is a rough start. The AI needs internet to work out your real pace.';
  return [bar(done, goal.total, 'Workouts done').el, h('h1', {}, 'End goal'),
    h('p', { class: 'total' }, `${done} of ${goal.total} ${unitWord(goal.total, 'workouts')} done`), h('p', { class: 'quiet' }, cheer), choice,
    ...(showing === 'boxes' ? boxesView(goal, done, items, about) : graphView(items, about, waiting))];
}

// One box for every workout on the way, ticked when it is done
function boxesView(goal, done, items, about) {
  const boxes = Array.from({ length: goal.total }, (_, i) => h('i', { class: `box${i < done ? ' done' : ''}${i === goal.total - 1 ? ' gold' : ''}` },
    i < done ? sign(true) : i === goal.total - 1 && medal()));
  const next = (i) => {
    if (i.reached) return 'You reached this goal.';
    if (!i.ready.next) return 'Keep these numbers going.';
    const words = moveText(i.ready.next, i.exercise);
    const more = i.ready.need - i.ready.clean;
    return `Next: ${words}, ${more <= 0 ? 'on your next good day' : `after ${more} more good ${unitWord(more, 'workouts')}`}.`;
  };
  const last = dateAfter(Math.max(1, goal.total - done), store.settings.workout_days, today());
  return [h('div', { class: 'boxes', role: 'img', 'aria-label': `${done} of ${goal.total} workouts done` }, boxes),
    h('h2', { class: 'where' }, done < goal.total && last ? `You in ${monthOf(last)}` : 'Your goals'),
    h('p', { class: 'quiet' }, `This is an AI estimate, if you train on your workout days. ${about}`),
    ...items.map((i) => h('div', { class: 'item' }, h('div', { class: 'plan' }, thumb(i.exercise.name), h('div', {},
      h('h2', {}, front(i.end).name), h('p', { class: 'aim' }, inWords(front(i.end).targets, unitOf(front(i.end).name, i.exercise.unit))),
      h('p', { class: 'quiet' }, `Now ${front(i.end).name === i.exercise.name ? '' : `${i.exercise.name}, `}${inWords(i.exercise.targets, unitOf(i.exercise.name, i.exercise.unit))}${skillOf(i.exercise) ? `, and ${named(skillOf(i.exercise))}` : ''}.`),
      h('p', { class: 'quiet' }, next(i)))), skillPath(i.exercise)))];
}

const front = (x) => skillOf(x) ?? x; // the hardest thing in it

const small = (name) => name.toLowerCase().replace(/\b([lv])-sits/, (x) => x[0].toUpperCase() + x.slice(1));
// The road to the big skill, with the version being built in bold
function skillPath(e) {
  const { steps: path, later } = pathOf(e.name);
  if (!path.length) return null;
  const skill = skillOf(e);
  const step = placeOf(e.name).step;
  return h('p', { class: 'quiet path' }, h('b', {}, 'Skill path: '), ...path.flatMap((name, n) => [n ? ', then ' : '', name === skill?.name ? h('strong', {}, name) : n ? small(name) : name]), '. ',
    later.length ? `After that ${later.map(small).join(', then ')}. You keep one set of each. ` : '',
    skill ? '' : `The first one starts as one small extra set when you reach ${Math.max(e.targets.length, mostSets(store.settings.workout_days.length))} sets of ${enough(step)}.`);
}

function graphView(items, about, waiting) {
  return [h('p', { class: 'quiet about' }, `The dates are AI estimates. ${about}`), ...items.map((i) => {
    const { unit, name, targets: now } = i.exercise;
    const foot = h('div');
    const line = i.left == null ? 'AI estimate: this one is very far away, so a smaller goal first may feel better.' : '';
    const closed = () => foot.replaceChildren(...(line ? [h('p', { class: 'quiet' }, line)] : []), ...(waiting ? [] : [h('button', { type: 'button', class: 'link', onclick: opened }, i.reached ? 'Set a new goal' : 'Change goal')]));
    const opened = () => {
      const input = h('input', { type: 'number', inputmode: 'numeric', min: 1, max: 1000, value: i.name === name && !i.skill ? Math.max(...i.goal) : Math.max(...now) + 5 });
      foot.replaceChildren(h('form', { class: 'goal-form', onsubmit: act(() => saveGoal(i, Number(input.value))) },
        h('label', {}, `${name}: ${unitOf(name, unit)} you want in every normal set`, input),
        h('div', { class: 'row' }, h('button', { type: 'button', onclick: closed }, 'Cancel'), h('button', { class: 'main' }, 'Save goal'))));
      input.focus();
    };
    closed();
    const ups = store.events.filter((p) => p.exercise_id === i.exercise.id && p.event_date >= i.since).length;
    const did = store.workouts.filter((w) => w.status === 'done' && w.workout_date >= i.since).length;
    return h('div', { class: 'item' }, h('div', { class: 'plan' }, thumb(name), h('h2', {}, name)),
      chart({ name, reached: i.reached, across: did / (did + (i.left ?? did * 9 + 60)), up: (ups + i.earned) / Math.max(1, ups + (i.ups ?? 60)), moving: did > 0,
        now: skillOf(i.exercise) ? named(skillOf(i.exercise)) : inWords(now, unitOf(name, unit)), title: i.reached ? 'Goal reached' : i.when && !waiting ? `Goal, ${monthOf(i.when)}` : 'Goal',
        goal: front(i.end).name === name ? inWords(i.goal, unitOf(name, unit)) : named(front(i.end)) }), foot);
  })];
}

async function saveGoal(item, reps) {
  if (!Number.isInteger(reps) || reps < 1 || reps > 1000) throw new Error('Use a whole number from 1 to 1000.');
  if (!navigator.onLine) throw new Error('Changing a goal needs internet.');
  const now = item.exercise.targets;
  if (now.every((n) => n >= reps)) throw new Error(`You already do ${inWords(now, unitOf(item.exercise.name, item.exercise.unit))}. Pick a higher number.`);
  const latest = await ok(db.from('goals').select('*').single());
  const items = latest.items.map((i) => (i.exercise_id === item.exercise_id ? { ...i, name: item.exercise.name, goal: ownGoal(now, reps), skill: null, own: true } : i));
  await ok(db.from('goals').update({ items }).eq('user_id', latest.user_id));
  store.goal = { ...latest, items };
  keep();
  show('goal', false);
  say('Goal saved.');
}

// One line from where you started to your goal. Green is what you did: every finished workout moves it right,
// and every good one lifts it towards the next move up. The first step is drawn a little bigger, so it can be seen.
function chart({ name, reached, across, up, moving, now, goal, title }) {
  const W = 340, H = 186, L = 12, R = 314, top = 52, base = 128;
  const first = moving ? 26 : 0, lift = moving && up > 0 ? 7 : 0;
  const make = (tag, props, text) => { const el = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in props) el.setAttribute(k, props[k]); if (text) el.textContent = text; return el; };
  const nowX = reached ? R : L + first + Math.min(1, across) * (R - L - first - 40), goalY = top;
  const nowY = reached ? top : base - lift - Math.min(1, up) * (base - top - lift - 8);
  const svg = make('svg', { class: 'chart', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${name}. Now ${now}. ${title}: ${goal}.` });
  if (!reached) svg.append(make('polyline', { class: 'dashed', points: `${nowX},${nowY} ${R},${goalY}` }));
  svg.append(make('polyline', { points: `${L},${base} ${nowX},${nowY}` }));
  const write = (at, anchor, line, strong, words) => svg.append(
    make('text', { class: 'strong', x: at, y: line, 'text-anchor': anchor }, strong), make('text', { x: at, y: line + 18, 'text-anchor': anchor }, words));
  const nearEnd = nowX > 190;
  // Far to the right the words hang back under the green line, so they move down when that line is steep
  const steep = nearEnd ? (base - nowY) / (nowX - L) : 0;
  const under = Math.min(H - 26, nowY + Math.max(26, steep * 62 + 18, steep * now.length * 7));
  write(nearEnd ? nowX + 7 : Math.max(L, nowX - 7), nearEnd ? 'end' : 'start', under, 'You now', now);
  write(R - 20, 'end', goalY - 28, title, goal);
  if (!reached) svg.append(make('circle', { class: 'now', cx: nowX, cy: nowY, r: 7 }));
  const star = medal();
  for (const [k, v] of Object.entries({ x: R - 14, y: goalY - 23, width: 28, height: 33 })) star.setAttribute(k, v);
  svg.append(star);
  return svg;
}

function settingsScreen() {
  const { settings: current, exercises } = store;
  const days = new Set(current.workout_days);
  const rows = exercises.map((e) => ({ id: e.id, name: e.name, targets: [...e.targets] }));
  const removed = [];
  const box = h('div');
  const leaving = h('div');
  const advice = h('div');
  const dayHint = h('p', { class: 'quiet warn' });
  for (const event of ['input', 'click']) box.addEventListener(event, () => advice.replaceChildren());
  const hintDays = () => { dayHint.textContent = dayProblems([...days].sort()).join(' '); };
  hintDays();

  const draw = () => box.replaceChildren(...rows.map((r) => h('div', { class: 'item' },
    h('label', {}, 'Exercise', h('input', { value: r.name, maxlength: 60, oninput: (e) => { r.name = e.target.value; } })),
    h('div', { class: 'sets' }, r.targets.map((n, i) => h('label', {}, `Set ${i + 1}`, h('input', {
      type: 'number', inputmode: 'numeric', min: 1, max: 1000, value: n, oninput: (e) => { r.targets[i] = Number(e.target.value); },
    })))),
    h('div', { class: 'row' },
      h('button', { type: 'button', disabled: r.targets.length >= 10, onclick: () => { r.targets.push(r.targets.at(-1)); draw(); } }, '+ Set'),
      h('button', { type: 'button', disabled: r.targets.length <= 1, onclick: () => { r.targets.pop(); draw(); } }, '− Set'),
      h('button', { type: 'button', class: 'danger', onclick: () => { rows.splice(rows.indexOf(r), 1); if (r.id) removed.push(r.id); draw(); } }, 'Remove')))));
  draw();

  const save = async (sure) => {
    if (!navigator.onLine) throw new Error('Saving settings needs internet.');
    if (rows.some((r) => !r.name.trim() || r.targets.some((n) => !Number.isInteger(n) || n < 1 || n > 1000))) {
      throw new Error('Every exercise needs a name and whole numbers from 1.');
    }
    const problems = settingsProblems({ days: current.workout_days, exercises }, { days: [...days], exercises: rows });
    if (problems.length && !sure) {
      say('Asking the AI…');
      const { data, error } = await db.functions.invoke('plan', { body: { kind: 'advice', problems }, timeout: 12000 });
      say('');
      advice.replaceChildren(h('div', { class: 'advice' }, h('h2', {}, 'Before you save'), h('p', {}, (!error && data?.advice) || problems.join(' ')),
        h('div', { class: 'row' }, button('Undo', async () => show('settings')), button('Save anyway', () => save(true)))));
      advice.scrollIntoView({ block: 'center' });
      return;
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
      onclick: (e) => { days[days.has(i + 1) ? 'delete' : 'add'](i + 1); e.currentTarget.setAttribute('aria-pressed', String(days.has(i + 1))); hintDays(); advice.replaceChildren(); },
    }, name))), dayHint,
    h('h2', {}, 'Reminders'), reminders(),
    h('h2', {}, 'Full numbers'), h('p', { class: 'quiet' }, 'Reps for each set on a normal day. The app raises these for you. Skill sets are added by the app, next to these.'), box,
    button('Add exercise', async () => { rows.push({ name: '', targets: [5, 5] }); draw(); }),
    advice, button('Save', () => save(false), { class: 'main' }),
    h('div', { class: 'row' }, button('Export my data', exportData), button('Sign out', signOut)),
    leaving, h('div', { class: 'row' }, h('button', { type: 'button', class: 'link danger', onclick: () => deleteAccount(leaving) }, 'Delete my account')), privacyLink()];
}

async function signOut() {
  if (store.workouts.some((w) => w.pending) && !(await sync())) throw new Error('A workout is only saved on this phone. Go online first, then sign out.');
  await forget();
}

async function forget() {
  bell.tries += 1;
  bell.state = 'off';
  localStorage.removeItem(WANTED);
  await stopReminders().catch((e) => console.error('Reminders:', e.message));
  await db.auth.signOut({ scope: 'local' });
  localStorage.removeItem(STORE);
  for (const key of Object.keys(localStorage).filter((k) => k.startsWith(`ticks-${store?.user}`))) localStorage.removeItem(key);
  store = null;
  older = [];
  oldest = false;
}

async function exportData() {
  if (!navigator.onLine) throw new Error('Exporting needs internet.');
  const out = { exported_at: new Date().toISOString() };
  for (const table of ['settings', 'exercises', 'workouts', 'workout_sets', 'progress_events', 'goals']) {
    out[table] = [];
    for (let from = 0; ; from += 1000) {
      const page = await ok(db.from(table).select('*').order(['settings', 'goals'].includes(table) ? 'user_id' : 'id').range(from, from + 999));
      out[table].push(...page);
      if (page.length < 1000) break;
    }
  }
  const url = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }));
  h('a', { href: url, download: `workout-${today()}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// ---- Start ----
for (const b of document.querySelectorAll('[data-tab]')) b.addEventListener('click', () => show(b.dataset.tab));
document.addEventListener('visibilitychange', () => {
  if (document.hidden || tabs.hidden || !store?.settings) return;
  closeOldDays();
  const newDay = shownDate !== today();
  if (shownDate !== today()) show('today');
  if (newDay) refresh().then(dailyBoard);
  else refresh();
});
for (const event of ['online', 'offline']) window.addEventListener(event, () => { showNotice(); if (!tabs.hidden) refresh(); });

// Ticks saved before they had a name on them belong to the person already on this phone
function nameTicks() {
  for (const key of Object.keys(localStorage).filter((k) => /^ticks-\d{4}-\d\d-\d\d$/.test(k))) {
    localStorage.setItem(ticksKey(key.slice(6)), localStorage.getItem(key));
    localStorage.removeItem(key);
  }
}

function enter(id) {
  signedInAs = id;
  if (store?.user === id) nameTicks();
  if (store?.user !== id) older = [];
  if (store?.user !== id) store = { user: id, settings: null, exercises: [], workouts: [], events: [], goal: null };
  if (store.settings) { closeOldDays(); show('today'); } else view.replaceChildren(h('p', {}, 'Loading…'));
  refresh().then(() => {
    if (!store || signedInAs !== id) return;
    if (tabs.hidden || !store.settings) show('today');
    if (store.settings) { dailyBoard(); askOnce(); }
  });
}

// Open straight from the copy on the phone, with or without internet
if (store?.settings && !recovering && localStorage.getItem(TOKEN)) enter(store.user);

db.auth.onAuthStateChange((event, session) => {
  // Supabase asks for no calls inside this callback, so wait a moment
  setTimeout(() => {
    if (session && recovering) {
      if (!view.querySelector('form')) newPasswordScreen(session.user.id);
    } else if (session) {
      if (session.user.id !== signedInAs) enter(session.user.id);
      else if (event === 'TOKEN_REFRESHED') refresh();
    } else if (event === 'SIGNED_OUT' || !signedInAs) {
      signedInAs = null; // unsaved workouts stay on the phone until the same person signs in again
      loginScreen();
      if (link.has('error')) say('That link does not work any more. Ask for a new one.');
    }
  });
});

navigator.serviceWorker?.register('sw.js').catch((e) => console.error('Offline copy:', e.message));
navigator.storage?.persist?.();
