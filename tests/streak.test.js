import test from 'node:test';
import assert from 'node:assert/strict';
import { board, lately, missedDays } from '../streak.js';

const w = (workout_date, status = 'done') => ({ workout_date, status });
const states = (b, n) => b.tiles.slice(0, n).map((t) => t.state).join(' ');

test('ticks, crosses, rest and today', () => {
  // 27 Dec 2026 is a Sunday. Workouts on Mon, Wed, Fri.
  const b = board({ start: '2026-12-27', today: '2027-01-01', workoutDays: [1, 3, 5], workouts: [w('2026-12-27'), w('2026-12-28'), w('2027-01-01', 'planned')] });
  assert.equal(states(b, 7), 'done done rest missed rest today future');
  assert.equal(b.day, 6);
  assert.equal(b.inARow, 0);
  assert.equal(b.tiles.length, 35);
});

test('rest days and energy 0 keep the streak, today is never a cross', () => {
  const b = board({ start: '2026-12-28', today: '2027-01-04', workoutDays: [1, 3, 5], workouts: [w('2026-12-28'), w('2026-12-30', 'rest'), w('2027-01-01')] });
  assert.equal(b.inARow, 2);
  assert.equal(states(b, 8), 'done rest rest rest done rest rest today');
});

test('a new board starts after 35 days, and nothing is missed before the first workout', () => {
  assert.equal(board({ start: '2026-12-28', today: '2027-01-31', workoutDays: [1], workouts: [] }).day, 35);
  assert.equal(board({ start: '2026-12-28', today: '2027-02-01', workoutDays: [1], workouts: [] }).day, 1);
  assert.equal(states(board({ start: '2026-12-28', today: '2026-12-31', workoutDays: [1, 2, 3, 4], workouts: [] }), 5), 'rest rest rest today future');
});

test('missed days are listed for History, never today or before the first workout', () => {
  const at = (workouts) => missedDays({ today: '2027-01-04', workoutDays: [1, 3, 5], workouts });
  assert.deepEqual(at([w('2026-12-28'), w('2027-01-01', 'planned')]), ['2026-12-30']);
  assert.deepEqual(at([w('2026-12-30')]), ['2027-01-01']);
  assert.deepEqual(at([]), []);
});

test('how many of the last planned workouts were done', () => {
  const at = (workouts) => lately({ today: '2027-01-04', workoutDays: [1, 3, 5], workouts });
  assert.deepEqual(at([]), { did: 0, of: 0 });
  assert.deepEqual(at([w('2026-12-28'), w('2027-01-01', 'planned'), w('2027-01-04', 'started')]), { did: 1, of: 3 });
  assert.deepEqual(at([w('2026-11-30'), w('2027-01-04')]), { did: 1, of: 10 });
});
