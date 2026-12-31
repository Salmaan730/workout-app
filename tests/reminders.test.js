import test from 'node:test';
import assert from 'node:assert/strict';
import { nextReminder, secondTime } from '../reminders.js';

const s = { workout_days: [1, 3, 5], remind_at: '16:00:00', remind_again: null, remind_rest: false, remind_from: null };
const THU = '2026-12-31', FRI = '2027-01-01';

test('the next reminder is on the next workout day', () => {
  assert.deepEqual(nextReminder(s, THU, '09:00'), { date: FRI, time: '16:00' });
  assert.deepEqual(nextReminder(s, FRI, '09:00'), { date: FRI, time: '16:00' });
  assert.deepEqual(nextReminder(s, FRI, '16:01'), { date: '2027-01-04', time: '16:00' });
  assert.deepEqual(nextReminder(s, FRI, '09:00', true), { date: '2027-01-04', time: '16:00' });
});
test('second reminder, rest days and a pause count too', () => {
  assert.deepEqual(nextReminder({ ...s, remind_again: '19:00:00' }, FRI, '17:00'), { date: FRI, time: '19:00' });
  assert.deepEqual(nextReminder({ ...s, remind_rest: true }, THU, '09:00'), { date: THU, time: '16:00' });
  assert.deepEqual(nextReminder({ ...s, remind_from: '2027-01-07' }, THU, '09:00'), { date: '2027-01-08', time: '16:00' });
  assert.equal(nextReminder({ ...s, workout_days: [] }, THU, '09:00'), null);
});
test('the second time stays on the same day', () => {
  assert.equal(secondTime('16:00'), '19:00');
  assert.equal(secondTime('22:15'), '23:30');
});
