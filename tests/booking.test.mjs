// Booking times and deadlines (lib/booking.ts and lib/time.ts). No emulator needed. Run with: npm run test:logic
import assert from 'node:assert/strict';
import { test } from 'node:test';
import './app.mjs';

const { currentStatus, endOf, expiresAt, isBlocking, isOpen, needsCancelReason, openSlots, overlaps } = await import('../lib/booking.ts');
const { formatDaysOff, ithacaTime, nextBlock, overlappingDay } = await import('../lib/time.ts');

const NOW = new Date('2027-02-08T15:00:00Z'); // Monday 10 AM in Ithaca
const hours = (h) => new Date(NOW.getTime() + h * 3_600_000);
const request = (changes) => ({ status: 'pending', dateTime: hours(100), createdAt: NOW, ...changes });
const offer = (changes) => ({ sentAt: NOW, dateTime: hours(100), ...changes });

test('a request runs out after 48 hours, or at the appointment if that’s sooner', () => {
  assert.deepEqual(expiresAt(request()), hours(48));
  assert.deepEqual(expiresAt(request({ dateTime: hours(5) })), hours(5));
  assert.equal(currentStatus(request(), hours(47.9)), 'pending');
  assert.equal(currentStatus(request(), hours(48)), 'expired');
  assert.equal(currentStatus(request({ createdAt: null }), hours(99)), 'pending'); // saved before we kept the date
});

test('a suggested change runs out after 24 hours, or at its own time if that’s sooner', () => {
  const countered = (o) => request({ status: 'countered', offer: offer(o) });
  assert.equal(currentStatus(countered(), hours(23.9)), 'countered');
  assert.equal(currentStatus(countered(), hours(24)), 'expired');
  assert.equal(currentStatus(countered({ dateTime: hours(3) }), hours(3)), 'expired');
  // Suggesting a later day than the one first asked for: the old time passing doesn't end it.
  assert.equal(currentStatus({ ...countered(), dateTime: hours(2) }, hours(5)), 'countered');
});

test('answered bookings never run out', () => {
  for (const status of ['confirmed', 'declined', 'cancelled']) assert.equal(currentStatus(request({ status }), hours(500)), status);
});

test('a hold stops blocking when it runs out, a booking doesn’t', () => {
  const busy = { id: 'a', techId: 't', start: hours(100), end: hours(101), heldAt: NOW };
  assert.equal(isBlocking(busy, hours(23)), true);
  assert.equal(isBlocking(busy, hours(24)), false);
  assert.equal(isBlocking({ ...busy, heldAt: null }, hours(24)), true);
});

test('back-to-back is fine, one minute over isn’t', () => {
  const first = { start: hours(0), end: endOf(hours(0), 90) };
  assert.equal(overlaps(first, { start: hours(1.5), end: hours(3) }), false);
  assert.equal(overlaps(first, { start: endOf(hours(0), 89), end: hours(3) }), true);
  assert.equal(overlaps(first, { start: hours(-1), end: hours(5) }), true);
});

test('cancelling needs a reason under 24 hours', () => {
  assert.equal(needsCancelReason(hours(24), NOW), false);
  assert.equal(needsCancelReason(hours(23.99), NOW), true);
});

test('a booking is open until it’s answered, runs out, ends or starts', () => {
  const open = (changes) => isOpen(request(changes), NOW);
  assert.equal(open(), true);
  assert.equal(open({ createdAt: hours(-48) }), false); // ran out, though the database still says pending
  assert.equal(open({ status: 'countered', offer: offer() }), true);
  assert.equal(open({ status: 'countered', offer: offer({ sentAt: hours(-24) }) }), false);
  assert.equal(open({ status: 'confirmed' }), true);
  assert.equal(open({ status: 'confirmed', dateTime: NOW }), false);
  assert.equal(open({ status: 'declined' }), false);
  assert.equal(open({ status: 'cancelled' }), false);
});

test('open times leave out bookings, holds and the past', () => {
  const hours9to3 = { schedule: { Monday: [{ start: '09:00', end: '15:00' }] } };
  const day = '2027-02-08';
  const at = (hhmm) => ithacaTime(day, hhmm);
  const busy = (start, end, heldAt = null) => ({ id: start, techId: 't', start: at(start), end: at(end), heldAt });
  // It's 10:00, so 9:00–10:00 are gone. The last start that fits 90 minutes is 1:30.
  assert.deepEqual(openSlots(day, hours9to3, [], NOW), ['10:30', '11:00', '11:30', '12:00', '12:30', '13:00', '13:30']);
  assert.deepEqual(openSlots(day, hours9to3, [busy('12:00', '13:00')], NOW), ['10:30', '13:00', '13:30']);
  assert.deepEqual(openSlots(day, hours9to3, [busy('10:30', '15:00', NOW)], NOW), []);
  assert.equal(openSlots(day, hours9to3, [busy('10:30', '15:00', hours(-25))], NOW).length, 7);
  assert.deepEqual(openSlots('2027-02-09', hours9to3, [], NOW), []);
});

test('open times use the artist’s own usual length', () => {
  const day = '2027-02-15'; // a Monday
  const open = (appointmentMinutes, busy = []) =>
    openSlots(day, { schedule: { Monday: [{ start: '14:00', end: '17:00' }] }, appointmentMinutes }, busy, NOW);
  assert.deepEqual(open(180), ['14:00']);
  assert.deepEqual(open(240), []);
  assert.deepEqual(open(60), ['14:00', '14:30', '15:00', '15:30', '16:00']);
  // Someone's booked at 3:30. A 60-minute artist still has 2:30, a 90-minute one only 2:00.
  const booked = [{ id: 'a', techId: 't', start: ithacaTime(day, '15:30'), end: ithacaTime(day, '17:00'), heldAt: null }];
  assert.deepEqual(open(60, booked), ['14:00', '14:30']);
  assert.deepEqual(open(90, booked), ['14:00']);
});

test('nothing is open on days off or while paused', () => {
  const schedule = { Monday: [{ start: '14:00', end: '16:00' }], Tuesday: [{ start: '14:00', end: '16:00' }] };
  const daysOff = [{ from: '2027-02-15', to: '2027-02-22' }]; // Monday to Monday
  const open = (day, more) => openSlots(day, { schedule, daysOff, ...more }, [], NOW).length;
  assert.deepEqual(['2027-02-09', '2027-02-15', '2027-02-16', '2027-02-22', '2027-02-23'].map((d) => open(d)), [2, 0, 0, 0, 2]);
  assert.equal(open('2027-02-09', { paused: true }), 0);
});

test('hours that overlap are caught, back-to-back ones aren’t', () => {
  const block = (start, end) => ({ start, end });
  assert.equal(overlappingDay({ Friday: [block('10:00', '12:00'), block('12:00', '14:00')] }), null);
  assert.equal(overlappingDay({ Monday: [block('10:00', '12:00')], Friday: [block('15:00', '18:00'), block('10:00', '15:01')] }), 'Friday');
  // Saved before this was checked: each start time still shows once, in order.
  const old = { schedule: { Monday: [block('15:00', '17:00'), block('14:00', '17:00')] } };
  assert.deepEqual(openSlots('2027-02-15', old, [], NOW), ['14:00', '14:30', '15:00', '15:30']);
});

test('adding hours never overlaps the ones already there', () => {
  let blocks = [];
  for (let block = nextBlock(blocks); block; block = nextBlock(blocks)) blocks = [...blocks, block];
  assert.deepEqual(blocks, [{ start: '10:00', end: '18:00' }, { start: '19:00', end: '20:30' }, { start: '21:30', end: '23:00' }]);
  assert.equal(overlappingDay({ Monday: blocks }), null);
});

test('days off read well', () => {
  assert.equal(formatDaysOff({ from: '2027-01-05', to: '2027-01-05' }), 'Jan 5');
  assert.equal(formatDaysOff({ from: '2027-01-05', to: '2027-01-09' }), 'Jan 5–9');
  assert.equal(formatDaysOff({ from: '2027-12-20', to: '2028-01-03' }), 'Dec 20 – Jan 3');
});

test('booked times stay right on the days the clocks change', () => {
  // Clocks go forward March 14, 2027 and back November 7, 2027.
  assert.equal(ithacaTime('2027-03-13', '14:00').toISOString(), '2027-03-13T19:00:00.000Z');
  assert.equal(ithacaTime('2027-03-14', '14:00').toISOString(), '2027-03-14T18:00:00.000Z');
  assert.equal(ithacaTime('2027-11-06', '14:00').toISOString(), '2027-11-06T18:00:00.000Z');
  assert.equal(ithacaTime('2027-11-07', '14:00').toISOString(), '2027-11-07T19:00:00.000Z');
});
