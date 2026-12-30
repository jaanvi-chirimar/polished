// Runs the real server code against the Firestore emulator, with a stand-in for Expo's push service.
// Run with: npm run test:rules (from the project root)
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import { expireOld, onApplicationChange, onBookingChange, onMessage, sendReminders } from './jobs.js';

const HOUR = 3_600_000;
const NOW = Date.parse('2027-02-08T15:00:00Z'); // Monday 10 AM in Ithaca
const at = (h) => Timestamp.fromMillis(NOW + h * HOUR);
let app, db, server, sent, gone;

before(async () => {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST, 'needs the emulator, so it can never touch real data');
  app = initializeApp({ projectId: 'demo-polished-jobs' });
  db = getFirestore(app);
  server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const messages = JSON.parse(body);
    sent.push(...messages);
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({
      data: messages.map((m) => (gone.includes(m.to) ? { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } } : { status: 'ok' })),
    }));
  });
  await new Promise((resolve) => server.listen(0, resolve));
  process.env.EXPO_PUSH_URL = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(async () => {
  sent = [];
  gone = [];
  for (const { id } of await db.listCollections()) await db.recursiveDelete(db.collection(id));
  await Promise.all([
    db.doc('users/cleo').set({ firstName: 'Cleo' }),
    db.doc('users/tia').set({ firstName: 'Tia' }),
    db.doc('settings/cleo').set({ pushTokens: ['cleo-phone'] }),
    db.doc('settings/tia').set({ pushTokens: ['tia-phone', 'tia-ipad'] }),
  ]);
});

after(async () => {
  server.close();
  await deleteApp(app);
});

const booking = (changes) => ({ clientId: 'cleo', techId: 'tia', dateTime: at(100), createdAt: at(0), status: 'pending', ...changes });
const offer = (changes) => ({ dateTime: at(110), sentAt: at(0), duration: 90, ...changes });
const status = async (id) => (await db.doc(`appointments/${id}`).get()).data().status;
const phones = () => [...new Set(sent.map((m) => m.to))].sort();

test('each step tells the other person, and only them', async () => {
  const TIA = ['tia-ipad', 'tia-phone'];
  const CLEO = ['cleo-phone'];
  const time = /Fri, Feb 12 at 2:00 PM/; // 100 hours after Monday 10 AM
  const steps = [
    [null, booking(), TIA, /request/, time],
    [booking(), booking({ status: 'confirmed', duration: 90 }), CLEO, /booked/, time],
    [booking(), booking({ status: 'countered', offer: offer() }), CLEO, /Tia suggested a change/, /24 hours/],
    [booking({ status: 'countered' }), booking({ status: 'confirmed', duration: 90 }), TIA, /booked/, /Cleo said yes/],
    [booking({ status: 'countered' }), booking({ status: 'cancelled', closedBy: 'client' }), TIA, /Cleo said no/, /open again/],
    [booking({ status: 'countered' }), booking({ status: 'declined', closedBy: 'tech', closeReason: '' }), CLEO, /Tia can’t/, /another time/],
    [booking(), booking({ status: 'declined', closedBy: 'tech', closeReason: 'Exam week' }), CLEO, time, /Exam week/],
    [booking(), booking({ status: 'cancelled', closedBy: 'client' }), TIA, /taken back/, time],
    [booking({ status: 'confirmed' }), booking({ status: 'cancelled', closedBy: 'client', closeReason: 'Sick' }), TIA, /cancelled/, /Cleo.*Sick/],
    [booking({ status: 'confirmed' }), booking({ status: 'cancelled', closedBy: 'tech', closeReason: 'Sick' }), CLEO, /cancelled/, /Tia.*Sick/],
    [booking(), booking({ status: 'expired' }), CLEO, /ran out/, /Tia didn’t answer/],
    [booking({ status: 'countered' }), booking({ status: 'expired' }), CLEO, /ran out/, /no longer held/],
  ];
  for (const [before, after, who, title, body] of steps) {
    sent = [];
    await onBookingChange(db, 'b1', before, after);
    const step = `${before?.status} → ${after.status} by ${after.closedBy}`;
    assert.deepEqual(phones(), who, step);
    assert.match(sent[0].title, title, step);
    assert.match(sent[0].body, body, step);
    assert.equal(sent[0].data.url, '/booking/b1');
  }
});

test('other changes stay quiet: a calendar mark, a reminder mark, a deleted booking', async () => {
  await onBookingChange(db, 'b1', booking({ status: 'confirmed' }), booking({ status: 'confirmed', techCalendarEventId: 'added' }));
  await onBookingChange(db, 'b1', booking({ status: 'confirmed' }), booking({ status: 'confirmed', reminded: ['day'] }));
  await onBookingChange(db, 'b1', booking(), undefined);
  assert.deepEqual(sent, []);
});

test('a chat message goes to the other person', async () => {
  await onMessage(db, 'cleo_tia', { senderId: 'cleo', text: 'Do you do chrome?' });
  assert.deepEqual(phones(), ['tia-ipad', 'tia-phone']);
  assert.deepEqual([sent[0].title, sent[0].body, sent[0].data.url], ['Cleo', 'Do you do chrome?', '/inbox/chat/cleo_tia']);
});

test('applications: the admins hear about new ones, the applicant hears the answer', async () => {
  await Promise.all([
    db.doc('admins/boss').set({}),
    db.doc('settings/boss').set({ pushTokens: ['boss-phone'] }),
    db.doc('settings/nina').set({ pushTokens: ['nina-phone'] }),
  ]);
  const application = (status, more) => ({ uid: 'nina', name: 'Nina Lee', status, ...more });
  await onApplicationChange(db, undefined, application('pending'));
  await onApplicationChange(db, application('pending'), application('declined', { declineReason: 'Clearer photos please' }));
  await onApplicationChange(db, application('declined'), application('pending'));
  await onApplicationChange(db, application('pending'), application('approved'));
  assert.deepEqual(sent.map((m) => [m.to, m.data.url]), [
    ['boss-phone', '/admin'], ['nina-phone', '/apply'], ['boss-phone', '/admin'], ['nina-phone', '/artist-setup'],
  ]);
  assert.equal(sent[1].body, 'Clearer photos please');
});

test('phones that deleted the app are forgotten, and no phones is fine', async () => {
  gone = ['tia-ipad'];
  await onMessage(db, 'cleo_tia', { senderId: 'cleo', text: 'hi' });
  assert.deepEqual((await db.doc('settings/tia').get()).data().pushTokens, ['tia-phone']);
  await db.doc('settings/cleo').delete();
  sent = [];
  await onMessage(db, 'cleo_tia', { senderId: 'tia', text: 'hi' });
  assert.deepEqual(sent, []);
});

test('when a customer accepts a change, others who asked for that time are told', async () => {
  const booked = booking({ status: 'confirmed', dateTime: at(110), duration: 90 });
  await Promise.all([
    db.doc('appointments/b1').set(booked),
    db.doc('appointments/same').set(booking({ clientId: 'bea', dateTime: at(110) })),
    db.doc('appointments/during').set(booking({ clientId: 'bea', dateTime: at(111) })),
    db.doc('appointments/before').set(booking({ clientId: 'bea', dateTime: at(109) })),
    db.doc('appointments/right-after').set(booking({ clientId: 'bea', dateTime: at(111.5) })),
    db.doc('appointments/other-artist').set(booking({ techId: 'mia', dateTime: at(110) })),
  ]);
  await onBookingChange(db, 'b1', booking({ status: 'countered' }), booked);
  assert.deepEqual(
    await Promise.all(['b1', 'same', 'during', 'before', 'right-after', 'other-artist'].map(status)),
    ['confirmed', 'declined', 'declined', 'pending', 'pending', 'pending']
  );
});

test('requests and holds nobody answered are closed, and holds free their time', async () => {
  const all = {
    fresh: booking({ createdAt: at(-47) }),
    old: booking({ createdAt: at(-48) }),
    started: booking({ createdAt: at(-1), dateTime: at(0) }),
    held: booking({ status: 'countered', createdAt: at(-70), offer: offer({ sentAt: at(-23) }) }),
    dropped: booking({ status: 'countered', offer: offer({ sentAt: at(-24) }) }),
    booked: booking({ status: 'confirmed', createdAt: at(-90) }),
  };
  for (const [id, data] of Object.entries(all)) await db.doc(`appointments/${id}`).set(data);
  for (const id of ['held', 'dropped', 'booked']) await db.doc(`busy/${id}`).set({ techId: 'tia' });
  await expireOld(db, NOW);
  assert.deepEqual(await Promise.all(Object.keys(all).map(status)), ['pending', 'expired', 'expired', 'countered', 'expired', 'confirmed']);
  assert.deepEqual((await db.collection('busy').get()).docs.map((d) => d.id).sort(), ['booked', 'held']);
});

test('reminders: a day before, 2 hours before, then a review, once each', async () => {
  await db.doc('appointments/b1').set(booking({ status: 'confirmed', duration: 90, dateTime: at(30) }));
  const got = [];
  // Every 15 minutes, like the real thing, for three days. Two runs at once, in case one is slow.
  for (let h = 0; h < 72; h += 0.25) {
    sent = [];
    await Promise.all([sendReminders(db, NOW + h * HOUR), sendReminders(db, NOW + h * HOUR)]);
    if (sent.length) got.push([h, sent.map((m) => m.to).sort().join(' '), sent[0].title]);
  }
  assert.deepEqual(got, [
    [6, 'cleo-phone tia-ipad tia-phone', 'Nails Tue, Feb 9 at 4:00 PM'],
    [28, 'cleo-phone tia-ipad tia-phone', 'Nails at 4:00 PM'],
    [32.5, 'cleo-phone', 'How were your nails?'],
  ]);
});

test('no reminders for bookings that aren’t happening, and no review nudge after a review', async () => {
  await Promise.all([
    db.doc('appointments/cancelled').set(booking({ status: 'cancelled', dateTime: at(24) })),
    db.doc('appointments/waiting').set(booking({ dateTime: at(2) })),
    db.doc('appointments/reviewed').set(booking({ status: 'confirmed', duration: 60, dateTime: at(-3) })),
    db.doc('reviews/reviewed').set({ rating: 5 }),
  ]);
  await sendReminders(db, NOW);
  assert.deepEqual(sent, []);
});
