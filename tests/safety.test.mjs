// Blocking, reports, no-shows and suspending: the app's real code (lib/safety.ts) against the real rules, as different people.
import { assertFails as no, assertSucceeds as ok, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  addDoc, collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, setLogLevel, Timestamp, updateDoc, where,
} from 'firebase/firestore';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import './app.mjs';

const { signInAs } = await import('./firebase.mjs');
const { fetchDetails, fetchFlaggedBooking, requestBooking } = await import('../lib/appointments.ts');
const {
  blockPerson, fetchReportedChat, finishReport, markNoShow, sendReport, subscribeToBlocks, subscribeToMyNoShow,
  subscribeToNoShows, subscribeToReports, suspendPerson, unblockPerson, undoNoShow, unsuspendPerson,
} = await import('../lib/safety.ts');
const { deleteReview } = await import('../lib/reviews.ts');

setLogLevel('silent');

const inHours = (h) => Timestamp.fromMillis(Date.now() + h * 3_600_000);
let env, people;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-polished-safety', // its own project, so it can run next to the other tests
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8085 },
  });
  const as = (uid) => env.authenticatedContext(uid, { email: `${uid}@cornell.edu`, email_verified: true });
  people = Object.fromEntries(['cleo', 'bea', 'tia', 'boss', 'boss2'].map((uid) => [uid, as(uid)]));
});

const booking = (changes) => ({
  clientId: 'cleo', techId: 'tia', dateTime: inHours(50), note: '', status: 'pending', appointmentType: 'Full Set', createdAt: Timestamp.now(), ...changes,
});

beforeEach(async () => {
  await env.clearFirestore();
  await seed({
    'admins/boss': { name: 'Boss' },
    'admins/boss2': { name: 'Boss 2' },
    'users/cleo': { roles: ['user'], firstName: 'Cleo' },
    'users/tia': { roles: ['nailTech'], firstName: 'Tia' },
    'appointments/past': booking({ status: 'confirmed', dateTime: inHours(-2), duration: 90 }),
    'reviews/old': { techId: 'tia', clientId: 'cleo', appointmentId: 'old', rating: 1, comment: 'Mean', createdAt: Timestamp.now() },
  });
});

after(() => env?.cleanup());

const seed = (docs) =>
  env.withSecurityRulesDisabled((a) => Promise.all(Object.entries(docs).map(([path, data]) => setDoc(doc(a.firestore(), path), data))));
async function raw(path) {
  let data;
  await env.withSecurityRulesDisabled(async (a) => { data = (await getDoc(doc(a.firestore(), path))).data(); });
  return data;
}
const db = (who) => people[who].firestore();
const phone = (who) => signInAs(people[who]);
/** The first thing a live listener shows. */
const first = (subscribe) => new Promise((resolve, reject) => {
  const stop = subscribe((value) => { resolve(value); setTimeout(() => stop()); }, reject);
});

/** What the chat screen saves when you press send. */
async function message(from, to, text = 'hi') {
  const id = [from, to].sort().join('_');
  const thread = doc(db(from), 'threads', id);
  const preview = { lastMessage: text, lastMessageAt: serverTimestamp(), lastSenderId: from };
  await setDoc(thread, { participantIds: id.split('_'), ...preview }, { merge: true });
  await addDoc(collection(thread, 'messages'), { text, senderId: from, createdAt: serverTimestamp() });
}
const ask = (who) => {
  phone(who);
  return requestBooking({ techId: 'tia', clientId: who, dateTime: inHours(60).toDate(), appointmentType: 'Full Set', note: '' });
};

test('blocking stops messages and bookings both ways, whoever did it, and unblocking undoes it', async () => {
  await message('cleo', 'tia');
  for (const [blocker, blocked] of [['tia', 'cleo'], ['cleo', 'tia']]) {
    phone(blocker);
    await blockPerson(blocker, blocked);
    await no(message('cleo', 'tia'));
    await no(message('tia', 'cleo'));
    await no(addDoc(collection(db('cleo'), 'threads/cleo_tia/messages'), { text: 'hi', senderId: 'cleo', createdAt: serverTimestamp() }));
    await no(ask('cleo'));

    phone(blocker);
    await unblockPerson(blocker, blocked);
    await ok(message('cleo', 'tia'));
    await ok(message('tia', 'cleo'));
  }
  await ok(ask('cleo'));
});

test('blocking someone doesn’t affect anyone else', async () => {
  phone('tia');
  await blockPerson('tia', 'cleo');
  await ok(message('bea', 'tia'));
  await ok(ask('bea'));
});

test('only the blocker can see a block, and nobody can block for someone else', async () => {
  phone('tia');
  await blockPerson('tia', 'cleo');
  assert.deepEqual(await first((done) => subscribeToBlocks('tia', done)), ['cleo']);
  await no(getDoc(doc(db('cleo'), 'blocks/tia_cleo')));
  await no(getDocs(query(collection(db('cleo'), 'blocks'), where('who', '==', 'cleo'))));
  await no(deleteDoc(doc(db('cleo'), 'blocks/tia_cleo')));
  await no(setDoc(doc(db('cleo'), 'blocks/bea_tia'), { by: 'bea', who: 'tia', createdAt: serverTimestamp() }));
  await no(setDoc(doc(db('cleo'), 'blocks/bea_tia'), { by: 'cleo', who: 'tia', createdAt: serverTimestamp() }));
});

for (const [who, other] of [['tia', 'cleo'], ['cleo', 'tia']]) {
  test(`when ${who} blocks, open and upcoming bookings end and the times open up; the rest stays`, async () => {
    const held = { techId: 'tia', start: inHours(20), end: inHours(21.5) };
    await seed({
      'appointments/asked': booking(),
      'appointments/suggested': booking({ status: 'countered', offer: { dateTime: inHours(30), duration: 90, sentAt: Timestamp.now() } }),
      'busy/suggested': { ...held, heldAt: Timestamp.now() },
      'appointments/soon': booking({ status: 'confirmed', dateTime: inHours(20), duration: 90 }), // inside 24 hours, so it needs a reason
      'busy/soon': held,
      'appointments/beas': booking({ clientId: 'bea', status: 'confirmed', duration: 90 }),
      'busy/beas': held,
    });
    phone(who);
    await blockPerson(who, other);

    const ended = who === 'tia' ? 'declined' : 'cancelled';
    const status = async (id) => (await raw(`appointments/${id}`)).status;
    assert.deepEqual(await Promise.all(['asked', 'suggested', 'soon', 'past', 'beas'].map(status)), [ended, ended, 'cancelled', 'confirmed', 'confirmed']);
    assert.equal(await raw('busy/suggested'), undefined);
    assert.equal(await raw('busy/soon'), undefined);
    assert.ok(await raw('busy/beas'));
    assert.doesNotMatch((await raw('appointments/soon')).closeReason, /block/i);
  });
}

const report = (changes) => ({ by: 'cleo', about: 'tia', from: 'profile', refId: '', reason: 'Something else', details: ' Rude ', ...changes });

test('a report reaches the admins and nobody else, and can be marked done', async () => {
  phone('cleo');
  await sendReport(report());
  for (const who of ['cleo', 'tia']) await no(getDocs(collection(db(who), 'reports')));

  phone('boss');
  const [found] = await first((done, fail) => subscribeToReports('open', done, fail));
  assert.equal(found.details, 'Rude');
  await no(updateDoc(doc(db('tia'), 'reports', found.id), { status: 'done' }));
  await finishReport(found.id, 'boss');
  assert.deepEqual(await first((done, fail) => subscribeToReports('open', done, fail)), []);
  assert.equal((await first((done, fail) => subscribeToReports('done', done, fail)))[0].id, found.id);
});

test('reports can’t be faked, and an admin can’t close one about themselves', async () => {
  phone('cleo');
  await no(sendReport(report({ by: 'bea' })));
  await no(sendReport(report({ about: 'cleo' })));
  await no(sendReport(report({ from: 'chat', refId: 'bea_tia' }))); // a chat they aren’t in
  await sendReport(report({ about: 'boss' }));
  phone('boss2');
  const [found] = await first((done, fail) => subscribeToReports('open', done, fail));
  phone('boss');
  await no(finishReport(found.id, 'boss'));
  phone('boss2');
  await ok(finishReport(found.id, 'boss2'));
});

test('admins can read a reported chat, and no other', async () => {
  await message('cleo', 'tia', 'first');
  await message('tia', 'cleo', 'second');
  await message('bea', 'tia');
  phone('boss');
  await no(fetchReportedChat('cleo_tia'));
  phone('cleo');
  await sendReport(report({ from: 'chat', refId: 'cleo_tia' }));
  phone('boss');
  assert.deepEqual((await fetchReportedChat('cleo_tia')).map((m) => m.text), ['first', 'second']);
  await no(fetchReportedChat('bea_tia'));
  await no(setDoc(doc(db('boss'), 'reportedChats/bea_tia'), { by: 'boss', createdAt: serverTimestamp() })); // can’t open one themselves
  phone('bea');
  await no(fetchReportedChat('cleo_tia'));
});

test('admins can see a reported booking without the address, and no other', async () => {
  await seed({
    'appointments/asked': booking({ note: 'Short please' }),
    'appointments/beas': booking({ clientId: 'bea' }),
    'details/past': { techId: 'tia', address: '1 Main St', payment: 'Venmo' },
  });
  phone('boss');
  for (const id of ['asked', 'past', 'beas']) await no(fetchFlaggedBooking(id));

  for (const [who, about, id] of [['cleo', 'tia', 'asked'], ['tia', 'cleo', 'past']]) {
    phone(who);
    await sendReport(report({ by: who, about, from: 'booking', refId: id }));
  }
  phone('boss');
  const found = await fetchFlaggedBooking('asked');
  assert.deepEqual([found.clientId, found.techId, found.note], ['cleo', 'tia', 'Short please']);
  assert.equal((await fetchFlaggedBooking('past')).status, 'confirmed');
  await no(fetchDetails('past'));
  await no(fetchFlaggedBooking('beas'));
  await no(getDocs(collection(db('boss'), 'appointments')));
  await no(updateDoc(doc(db('boss'), 'appointments/asked'), { status: 'cancelled' }));
  phone('bea');
  await no(fetchFlaggedBooking('asked')); // it doesn’t open up to anyone else
});

test('a booking can only be reported by someone in it, about the other person', async () => {
  phone('bea');
  await no(sendReport(report({ by: 'bea', from: 'booking', refId: 'past' })));
  await no(setDoc(doc(db('bea'), 'reportedBookings/past'), { by: 'bea', createdAt: serverTimestamp() }));
  await no(setDoc(doc(db('boss'), 'reportedBookings/past'), { by: 'boss', createdAt: serverTimestamp() })); // admins can’t open one themselves
  phone('cleo');
  await no(sendReport(report({ about: 'bea', from: 'booking', refId: 'past' })));
});

for (const [who, other] of [['tia', 'cleo'], ['cleo', 'tia']]) {
  test(`when ${who} marks a no-show, admins can see that booking until it’s undone`, async () => {
    phone(who);
    await markNoShow('past', who, other);
    phone('boss');
    assert.equal((await fetchFlaggedBooking('past')).clientId, 'cleo');
    phone(who);
    await undoNoShow('past', who);
    phone('boss');
    await no(fetchFlaggedBooking('past'));
  });
}

test('either person can mark a no-show once it has started; the other can’t see it, admins can', async () => {
  phone('tia');
  await markNoShow('past', 'tia', 'cleo');
  assert.equal(await first((done) => subscribeToMyNoShow('past', 'tia', done)), true);
  phone('cleo');
  assert.equal(await first((done) => subscribeToMyNoShow('past', 'cleo', done)), false);
  await markNoShow('past', 'cleo', 'tia');
  await no(getDoc(doc(db('cleo'), 'noShows/past_tia')));
  await no(getDocs(query(collection(db('cleo'), 'noShows'), where('who', '==', 'cleo'))));
  await no(deleteDoc(doc(db('cleo'), 'noShows/past_tia')));

  phone('boss');
  assert.deepEqual(await first(subscribeToNoShows), new Map([['cleo', ['past']], ['tia', ['past']]]));
  phone('tia');
  await undoNoShow('past', 'tia');
  assert.equal(await raw('noShows/past_tia'), undefined);
});

test('no no-shows for bookings that haven’t happened, were cancelled, or aren’t yours', async () => {
  await seed({
    'appointments/upcoming': booking({ status: 'confirmed', duration: 90 }),
    'appointments/off': booking({ status: 'cancelled', dateTime: inHours(-2) }),
  });
  phone('tia');
  await no(markNoShow('upcoming', 'tia', 'cleo'));
  await no(markNoShow('off', 'tia', 'cleo'));
  await no(markNoShow('past', 'tia', 'bea'));
  phone('bea');
  await no(markNoShow('past', 'bea', 'cleo'));
});

test('someone suspended can’t post anything until it’s undone', async () => {
  phone('boss');
  await suspendPerson('cleo', 'boss');
  await no(getDoc(doc(db('cleo'), 'suspended/cleo')));
  await no(deleteDoc(doc(db('cleo'), 'suspended/cleo')));
  await no(message('cleo', 'tia'));
  await no(ask('cleo'));
  await no(updateDoc(doc(db('cleo'), 'users/cleo'), { firstName: 'New' }));
  const comment = { techId: 'tia', clientId: 'cleo', appointmentId: 'past', rating: 1, comment: '', createdAt: serverTimestamp() };
  await no(setDoc(doc(db('cleo'), 'reviews/past'), comment));
  phone('boss');
  await unsuspendPerson('cleo');
  await ok(message('cleo', 'tia'));
  await ok(setDoc(doc(db('cleo'), 'reviews/past'), comment));
});

test('only admins can suspend people or delete reviews, and never another admin', async () => {
  phone('tia');
  await no(suspendPerson('cleo', 'tia'));
  await no(deleteReview('old'));
  phone('cleo');
  await no(deleteReview('old')); // not even their own
  phone('boss');
  await no(suspendPerson('boss2', 'boss'));
  await no(suspendPerson('boss', 'boss'));
  await ok(deleteReview('old'));
});
