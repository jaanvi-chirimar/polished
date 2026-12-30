// Checks firestore.rules and storage.rules on local emulators. Run with: npm run test:rules
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  addDoc, collection, deleteDoc, deleteField, doc, getDoc, getDocs, onSnapshot, orderBy, query,
  serverTimestamp, setDoc, setLogLevel, Timestamp, updateDoc, where, writeBatch,
} from 'firebase/firestore';
import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';

setLogLevel('silent'); // denied requests are expected here

const HOUR = 3_600_000;
const inHours = (h) => Timestamp.fromMillis(Date.now() + h * HOUR);
const ok = assertSucceeds;
const no = assertFails;

let env, client, tech, other, demo, admin, outsiders;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-polished',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8085 },
    storage: { rules: readFileSync('storage.rules', 'utf8'), host: '127.0.0.1', port: 9195 },
  });
  const as = (uid, email, email_verified = true) => env.authenticatedContext(uid, { email, email_verified });
  client = as('client', 'client@cornell.edu');
  tech = as('tech', 'tech@cornell.edu');
  other = as('other', 'other@cornell.edu');
  demo = as('demo', 'polish.app12@gmail.com');
  admin = as('boss', 'boss@cornell.edu');
  outsiders = {
    'signed out': env.unauthenticatedContext(),
    gmail: as('client', 'someone@gmail.com'),
    'unverified Cornell': as('client', 'client@cornell.edu', false),
    'cornell.edu.evil.com': as('client', 'a@cornell.edu.evil.com'),
    'notcornell.edu': as('client', 'a@notcornell.edu'),
  };
});

const booking = (changes) => ({
  techId: 'tech', clientId: 'client', dateTime: inHours(48), note: '', status: 'pending',
  appointmentType: 'Full Set', createdAt: Timestamp.now(), ...changes,
});
const PROFILE = {
  pricingTiers: { tier1: { name: 'Minimal', price: 40, enabled: true }, tier2: { name: 'Art', price: 60, enabled: false } },
  removalAddOn: { enabled: true, price: 10 },
};
const offer = (changes) => ({
  dateTime: inHours(50), duration: 90, appointmentType: 'Full Set', tierName: '', price: 55, message: 'Later ok?', sentAt: Timestamp.now(), ...changes,
});
const plus = (time, minutes) => Timestamp.fromMillis(time.toMillis() + minutes * 60_000);
const busy = (start, minutes = 90, extra) => ({ techId: 'tech', start, end: plus(start, minutes), ...extra });

const application = (uid, changes) => ({
  uid, name: 'Cleo', email: `${uid}@cornell.edu`, bio: 'I have done gel nails for two years, mostly florals.', photos: ['a', 'b', 'c'],
  instagramHandle: null, status: 'pending', createdAt: serverTimestamp(), ...changes,
});
const review = (changes) => ({ status: 'approved', reviewedBy: 'boss', reviewedAt: serverTimestamp(), ...changes });

beforeEach(async () => {
  await env.clearFirestore();
  await env.clearStorage();
  await env.withSecurityRulesDisabled(async (bypass) => {
    const db = bypass.firestore();
    await Promise.all([
      setDoc(doc(db, 'admins/boss'), { name: 'Boss' }),
      setDoc(doc(db, 'users/client'), { roles: ['user'], firstName: 'Cleo', profileCompleted: true }),
      setDoc(doc(db, 'users/tech'), { roles: ['nailTech'], firstName: 'Tia', profileCompleted: true, nailTechProfile: PROFILE }),
      setDoc(doc(db, 'users/other'), { roles: ['user'], email: 'other@cornell.edu', googleCalendar: { accessToken: 'x' } }),
      setDoc(doc(db, 'appointments/pending'), booking()),
      setDoc(doc(db, 'appointments/confirmed'), booking({ status: 'confirmed', duration: 90 })),
      setDoc(doc(db, 'busy/confirmed'), busy(inHours(48))),
      setDoc(doc(db, 'details/confirmed'), { techId: 'tech', address: '1 Main St', payment: 'Venmo' }),
      setDoc(doc(db, 'details/pending'), { techId: 'tech', address: '1 Main St', payment: 'Venmo' }),
      setDoc(doc(db, 'settings/tech'), { address: '1 Main St', payment: 'Venmo', bookingChanges: 1 }),
      setDoc(doc(db, 'appointments/expired'), booking({ dateTime: inHours(-48) })),
      setDoc(doc(db, 'appointments/done'), booking({ status: 'confirmed', dateTime: inHours(-48) })),
      setDoc(doc(db, 'threads/client_tech'), { participantIds: ['client', 'tech'], lastMessage: 'hi' }),
      setDoc(doc(db, 'threads/client_tech/messages/m1'), { text: 'hi', senderId: 'client', createdAt: Timestamp.now() }),
    ]);
  });
});

after(() => env?.cleanup());

test('outsiders are blocked everywhere', async () => {
  for (const [name, ctx] of Object.entries(outsiders)) {
    const db = ctx.firestore();
    for (const path of ['users/tech', 'appointments/pending', 'threads/client_tech', 'applications/client', 'reviews/done', 'admins/client', 'busy/confirmed', 'details/confirmed', 'settings/client', 'noShows/done_client', 'reports/r', 'suspended/client']) {
      await no(getDoc(doc(db, path)), `${name} read ${path}`);
    }
    await no(setDoc(doc(db, 'users/client'), { roles: ['user'] }));
    await no(addDoc(collection(db, 'appointments'), booking()));
    await no(getDownloadURL(ref(ctx.storage(), 'portfolios/tech/a.jpg')));
    await no(uploadBytes(ref(ctx.storage(), 'portfolios/client/a.jpg'), new Uint8Array([1]), { contentType: 'image/jpeg' }));
  }
});

test('the demo account works', async () => {
  await ok(getDoc(doc(demo.firestore(), 'users/tech')));
  await ok(setDoc(doc(demo.firestore(), 'users/demo'), { roles: [], profileCompleted: false, createdAt: new Date() }));
});

test('profiles: read anyone, edit only your own', async () => {
  const db = client.firestore();
  await ok(getDocs(query(collection(db, 'users'), where('roles', 'array-contains', 'nailTech'))));
  await ok(updateDoc(doc(db, 'users/client'), { firstName: 'Clara', roles: ['user'] }));
  await no(updateDoc(doc(db, 'users/tech'), { firstName: 'Hacked' }));
  await no(deleteDoc(doc(db, 'users/tech')));
  await no(updateDoc(doc(db, 'users/client'), { roles: ['admin'] }));
  await no(updateDoc(doc(db, 'users/client'), { isAdmin: true }));
  await no(updateDoc(doc(db, 'users/client'), { email: 'client@cornell.edu' }));
});

test('profiles: saving the way the app does', async () => {
  const save = (ctx, uid, data) => setDoc(doc(ctx.firestore(), 'users', uid), data, { mergeFields: Object.keys(data) });
  const profile = {
    createdAt: new Date(), roles: ['nailTech'], firstName: 'New', lastName: 'Tech', profileCompleted: true,
    preferences: deleteField(), location: 'North Campus', instagramHandle: '@new', nailTechProfile: { bio: 'hi' }, email: deleteField(),
  };
  await env.withSecurityRulesDisabled((admin) => deleteDoc(doc(admin.firestore(), 'users/client')));
  await no(save(client, 'client', profile)); // an artist needs approval, even on a brand new profile
  await env.withSecurityRulesDisabled((a) => setDoc(doc(a.firestore(), 'applications/client'), { status: 'approved' }));
  await ok(save(client, 'client', profile)); // first save
  await ok(save(client, 'client', profile)); // later edit
  // Old profiles still hold an email and calendar tokens: they can be cleaned up, not kept.
  await no(updateDoc(doc(other.firestore(), 'users/other'), { firstName: 'O' }));
  await ok(updateDoc(doc(other.firestore(), 'users/other'), { email: deleteField(), googleCalendar: deleteField() }));
});

test('bookings: only the two people can see one', async () => {
  for (const [ctx, field, uid] of [[client, 'clientId', 'client'], [tech, 'techId', 'tech']]) {
    await ok(getDoc(doc(ctx.firestore(), 'appointments/pending')));
    await ok(getDocs(query(collection(ctx.firestore(), 'appointments'), where(field, '==', uid))));
  }
  await no(getDoc(doc(other.firestore(), 'appointments/pending')));
  await no(getDocs(query(collection(other.firestore(), 'appointments'), where('techId', '==', 'tech'))));
  await no(getDocs(collection(other.firestore(), 'appointments')));
});

test('bookings: requesting', async () => {
  const request = (changes) =>
    addDoc(collection(client.firestore(), 'appointments'), booking({ createdAt: serverTimestamp(), ...changes }));
  const tier = { pricingTier: 'tier1', tierName: 'Minimal', tierPrice: 40 };
  await ok(request());
  await ok(request({ ...tier, altTimeRequest: 'Fri?', addOns: ['removal'], removalPrice: 10 }));
  await no(request({ status: 'confirmed' }));
  await no(request({ clientId: 'other' }));
  await no(request({ techId: 'client' })); // yourself
  await no(request({ techId: 'other' })); // not a nail artist
  await no(request({ techId: 'nobody' }));
  await no(request({ dateTime: inHours(-1) }));
  await no(request({ surprise: true }));
  await no(request({ createdAt: inHours(500) })); // would never run out
  // Prices have to be the artist's own.
  await no(request({ ...tier, tierPrice: 1 }));
  await no(request({ ...tier, tierName: 'Free' }));
  await no(request({ tierPrice: 1 }));
  await no(request({ pricingTier: 'tier2', tierName: 'Art', tierPrice: 60 })); // turned off
  await no(request({ addOns: ['removal'], removalPrice: 0 }));
  await no(request({ startingPrice: 35 })); // they use tiers
  await ok(request({ appointmentType: 'Removal', addOns: ['removal'], removalPrice: 10 }));
  await ok(request({ inspo: ['a', 'b', 'c', 'd', 'e'] }));
  await no(request({ inspo: ['a', 'b', 'c', 'd', 'e', 'f'] }));
  await no(request({ inspo: ['x'.repeat(6000)] }));
  await no(request({ inspo: 'a' }));
});

test('bookings: requesting from an artist with a starting price', async () => {
  const request = (changes) =>
    addDoc(collection(client.firestore(), 'appointments'), booking({ createdAt: serverTimestamp(), ...changes }));
  await seed('users/tech', { roles: ['nailTech'], nailTechProfile: { ...PROFILE, usePricingTiers: false, startingPrice: 35 } });
  await ok(request({ startingPrice: 35, addOns: ['removal'], removalPrice: 10 }));
  await no(request({ startingPrice: 5 }));
  await no(request({ pricingTier: 'tier1', tierName: 'Minimal', tierPrice: 40 })); // they switched away from tiers
});

test('bookings: a paused artist can’t be asked, but can still answer', async () => {
  const request = () => addDoc(collection(client.firestore(), 'appointments'), booking({ createdAt: serverTimestamp() }));
  const pause = (paused) =>
    seed('users/tech', { roles: ['nailTech'], nailTechProfile: { ...PROFILE, availabilities: { schedule: {}, paused } } });
  await pause(true);
  await no(request());
  const { dateTime } = await read('appointments/pending');
  await ok(step(tech, 'pending', { status: 'confirmed', duration: 90 }, { block: busy(dateTime), details: DETAILS }));
  await pause(false);
  await ok(request());
});

/** Writes a booking step the way lib/appointments.ts does: the booking, its busy time and details together. */
const step = (ctx, id, change, { block, unblock, unhold, details } = {}) => {
  const db = ctx.firestore();
  const batch = writeBatch(db);
  batch.update(doc(db, 'appointments', id), change);
  if (block) batch.set(doc(db, 'busy', id), block);
  if (unblock) batch.delete(doc(db, 'busy', id));
  if (unhold) batch.update(doc(db, 'busy', id), { heldAt: deleteField() });
  if (details) batch.set(doc(db, 'details', id), details);
  return batch.commit();
};
const DETAILS = { techId: 'tech', address: '1 Main St', payment: 'Venmo' };
const seed = (path, data) => env.withSecurityRulesDisabled((a) => setDoc(doc(a.firestore(), path), data));
const read = async (path) => {
  let data;
  await env.withSecurityRulesDisabled(async (a) => { data = (await getDoc(doc(a.firestore(), path))).data(); });
  return data;
};

test('bookings: only the artist accepts, once, in time, and has to block the time', async () => {
  const { dateTime } = await read('appointments/pending');
  const yes = { status: 'confirmed', duration: 90 };
  const all = { block: busy(dateTime), details: DETAILS };
  await no(step(client, 'pending', yes, all));
  await no(step(other, 'pending', yes, all));
  await no(step(tech, 'pending', yes)); // time not blocked
  await no(step(tech, 'pending', yes, { ...all, block: busy(dateTime, 30) })); // blocked for less than it takes
  await no(step(tech, 'pending', yes, { ...all, block: busy(inHours(90)) }));
  await no(step(tech, 'pending', yes, { ...all, block: busy(dateTime, 90, { heldAt: serverTimestamp() }) }));
  await no(step(tech, 'pending', { ...yes, duration: 0 }, { ...all, block: busy(dateTime, 0) }));
  await no(step(tech, 'pending', { ...yes, tierPrice: 999 }, all));
  await no(step(tech, 'pending', { ...yes, status: 'free' }, all));

  await seed('appointments/started', booking({ dateTime: inHours(-1) }));
  await no(step(tech, 'started', yes, { block: busy(inHours(-1)), details: DETAILS }));
  const late = inHours(48);
  await seed('appointments/unanswered', booking({ dateTime: late, createdAt: inHours(-49) }));
  await no(step(tech, 'unanswered', yes, { block: busy(late), details: DETAILS }));

  await seed('appointments/noaddress', booking({ dateTime }));
  await no(step(tech, 'noaddress', yes, { block: busy(dateTime) }));

  await ok(step(tech, 'pending', yes, all));
  await no(step(tech, 'pending', yes, all));
  await no(updateDoc(doc(client.firestore(), 'appointments/pending'), { dateTime: inHours(72) }));
  await no(deleteDoc(doc(client.firestore(), 'appointments/pending')));
});

test('bookings: suggesting a change', async () => {
  const suggest = (ctx, changes, block, id = 'pending') => {
    const o = offer({ sentAt: serverTimestamp(), ...changes });
    return step(ctx, id, { status: 'countered', offer: o }, {
      block: { ...busy(o.dateTime, o.duration, { heldAt: serverTimestamp() }), ...block }, details: DETAILS,
    });
  };
  await no(suggest(client));
  await no(suggest(tech, { dateTime: inHours(-1) }));
  await no(suggest(tech, { price: -5 }));
  await no(suggest(tech, { price: 'free' }));
  await no(suggest(tech, { message: 'x'.repeat(501) }));
  await no(suggest(tech, { sentAt: inHours(100) })); // would be held for days
  await no(suggest(tech, {}, { heldAt: inHours(100) }));
  await no(suggest(tech, {}, { start: inHours(10) }));
  await ok(suggest(tech, { price: null }));
  await no(suggest(tech)); // already waiting on the customer
});

test('bookings: the customer answers a suggestion', async () => {
  const o = offer();
  const agreed = (from) => ({
    status: 'confirmed', dateTime: from.dateTime, duration: from.duration, appointmentType: from.appointmentType, tierName: from.tierName, price: from.price,
  });
  const hold = busy(o.dateTime, 90, { heldAt: o.sentAt });
  await seed('appointments/offered', booking({ status: 'countered', offer: o }));
  await seed('busy/offered', hold);
  await no(step(other, 'offered', agreed(o), { unhold: true }));
  await no(step(tech, 'offered', agreed(o), { unhold: true })); // the artist can't say yes for them
  await no(step(client, 'offered', { ...agreed(o), price: 1 }, { unhold: true }));
  await no(step(client, 'offered', { ...agreed(o), dateTime: inHours(60) }, { unhold: true }));
  await no(step(client, 'offered', agreed(o))); // still only held
  await no(updateDoc(doc(client.firestore(), 'busy/offered'), { heldAt: deleteField() })); // blocking without saying yes
  await ok(step(client, 'offered', agreed(o), { unhold: true }));

  const old = offer({ sentAt: inHours(-25) });
  await seed('appointments/late', booking({ status: 'countered', offer: old }));
  await seed('busy/late', busy(old.dateTime, 90, { heldAt: old.sentAt }));
  await no(step(client, 'late', agreed(old), { unhold: true }));
  await ok(step(tech, 'late', { status: 'expired' }, { unblock: true }));

  // The artist can take a suggestion back, but can't call it expired while it's still open.
  await seed('appointments/offered2', booking({ status: 'countered', offer: o }));
  await seed('busy/offered2', hold);
  await no(step(tech, 'offered2', { status: 'expired' }, { unblock: true }));
  await no(step(tech, 'offered2', { status: 'declined', closedBy: 'tech', closeReason: '' })); // time still held
  await ok(step(tech, 'offered2', { status: 'declined', closedBy: 'tech', closeReason: '' }, { unblock: true }));
});

test('bookings: saying no and taking back a request', async () => {
  const end = (ctx, status, closedBy, id = 'pending', closeReason = '') => step(ctx, id, { status, closedBy, closeReason });
  await no(end(client, 'declined', 'tech'));
  await no(end(tech, 'declined', 'client')); // blaming the other person
  await no(end(client, 'cancelled', 'tech'));
  await no(end(other, 'cancelled', 'client'));
  await no(end(tech, 'declined', 'tech', 'pending', 'x'.repeat(501)));
  await ok(end(tech, 'declined', 'tech', 'pending', 'Fully booked'));
  await no(end(client, 'cancelled', 'client')); // already over
  await seed('appointments/second', booking());
  await ok(end(client, 'cancelled', 'client', 'second'));
});

test('bookings: cancelling frees the time, and needs a reason within 24 hours', async () => {
  const cancel = (ctx, id, closedBy, closeReason, more = { unblock: true }) =>
    step(ctx, id, { status: 'cancelled', closedBy, closeReason }, more);
  await no(cancel(client, 'confirmed', 'client', '', {})); // time still blocked
  await no(cancel(other, 'confirmed', 'client', ''));
  await no(cancel(tech, 'confirmed', 'client', ''));
  await no(cancel(client, 'done', 'client', 'Never happened', {})); // already happened
  await ok(cancel(client, 'confirmed', 'client', ''));
  const soon = inHours(23);
  await seed('appointments/soon', booking({ status: 'confirmed', dateTime: soon, duration: 90 }));
  await seed('busy/soon', busy(soon));
  await no(cancel(tech, 'soon', 'tech', ''));
  await ok(cancel(tech, 'soon', 'tech', 'I’m sick, sorry'));
});

test('busy times: anyone can see when, nobody can change them on their own', async () => {
  const at = (ctx, id) => doc(ctx.firestore(), 'busy', id);
  await ok(getDocs(query(collection(other.firestore(), 'busy'), where('techId', '==', 'tech'))));
  await ok(getDocs(query(collection(other.firestore(), 'busy'), where('end', '>', Timestamp.now()), where('end', '<', inHours(24)))));
  await no(setDoc(at(client, 'new'), busy(inHours(5))));
  await no(setDoc(at(tech, 'pending'), busy(inHours(5)))); // not accepted
  await no(deleteDoc(at(client, 'confirmed')));
  await no(deleteDoc(at(tech, 'confirmed')));
  await no(updateDoc(at(tech, 'confirmed'), { end: inHours(100) }));
});

test('address and payment: the customer sees them only while it’s confirmed', async () => {
  const details = (ctx, id) => getDoc(doc(ctx.firestore(), 'details', id));
  await ok(details(tech, 'pending'));
  await no(details(client, 'pending'));
  await no(details(other, 'confirmed'));
  await ok(details(client, 'confirmed'));
  await ok(step(client, 'confirmed', { status: 'cancelled', closedBy: 'client', closeReason: '' }, { unblock: true }));
  await no(details(client, 'confirmed'));
  await no(setDoc(doc(client.firestore(), 'details/confirmed'), DETAILS));
  await no(getDocs(collection(client.firestore(), 'details')));
});

test('settings: private to you', async () => {
  const mine = (ctx) => doc(ctx.firestore(), 'settings/tech');
  await ok(getDoc(mine(tech)));
  await no(getDoc(mine(client)));
  await no(setDoc(mine(client), { pushTokens: ['mine'] }));
  await ok(setDoc(mine(tech), { pushTokens: ['a'] }, { merge: true }));
  await no(setDoc(mine(tech), { surprise: 1 }, { merge: true }));
});

test('bookings: each person marks their own calendar', async () => {
  const set = (ctx, data) => updateDoc(doc(ctx.firestore(), 'appointments/confirmed'), data);
  await no(set(client, { techCalendarEventId: 'added' }));
  await no(set(tech, { clientCalendarEventId: 'added' }));
  await no(set(other, { clientCalendarEventId: 'added' }));
  await ok(set(client, { clientCalendarEventId: 'added' }));
  await ok(set(tech, { techCalendarEventId: 'added' }));
});

test('reviews: one per accepted, past booking, by the customer', async () => {
  const review = (ctx, id, changes) => setDoc(doc(ctx.firestore(), 'reviews', id), {
    techId: 'tech', clientId: 'client', appointmentId: id, rating: 5, comment: 'Great', createdAt: serverTimestamp(), ...changes,
  });
  await no(review(client, 'confirmed')); // hasn't happened yet
  await no(review(client, 'expired')); // never accepted
  await no(review(client, 'made-up'));
  await no(review(other, 'done', { clientId: 'other' }));
  await no(review(tech, 'done'));
  await no(review(client, 'done', { rating: 6 }));
  await no(review(client, 'done', { rating: 0 }));
  await no(review(client, 'done', { techId: 'other' }));
  await no(review(client, 'done', { comment: 'x'.repeat(1001) }));
  await ok(review(client, 'done'));
  await no(review(client, 'done', { rating: 1 })); // second time
  await no(deleteDoc(doc(tech.firestore(), 'reviews/done')));
  await ok(getDocs(query(collection(other.firestore(), 'reviews'), where('techId', '==', 'tech'))));
  await ok(getDocs(query(collection(client.firestore(), 'reviews'), where('clientId', '==', 'client'))));
});

test('becoming an artist needs an approved application', async () => {
  const mine = doc(client.firestore(), 'users/client');
  const goLive = () => updateDoc(mine, { roles: ['user', 'nailTech'] });
  const setStatus = (status) => env.withSecurityRulesDisabled((a) => setDoc(doc(a.firestore(), 'applications/client'), { status }));
  await no(goLive()); // never applied
  await setStatus('pending');
  await no(goLive());
  await setStatus('declined');
  await no(goLive());
  await setStatus('approved');
  await ok(goLive());
  // Artists from before approvals existed can keep editing.
  await ok(updateDoc(doc(tech.firestore(), 'users/tech'), { roles: ['user', 'nailTech'], firstName: 'T' }));
});

test('applications: sending', async () => {
  const mine = doc(client.firestore(), 'applications/client');
  const send = (changes) => setDoc(mine, application('client', changes));
  await ok(getDoc(mine)); // the app checks for one before it exists
  await no(send({ status: 'approved' }));
  await no(send({ photos: ['a', 'b'] }));
  await no(send({ bio: 'hi' }));
  await no(send({ email: 'someone.else@cornell.edu' }));
  await no(send({ surprise: true }));
  await no(setDoc(doc(client.firestore(), 'applications/other'), application('other')));
  await ok(send());
  await no(send({ bio: 'x'.repeat(50) })); // still waiting
  await no(updateDoc(mine, { status: 'approved' }));
  await ok(updateDoc(doc(admin.firestore(), 'applications/client'), review({ status: 'declined', declineReason: 'Clearer photos please' })));
  await no(updateDoc(mine, { status: 'approved' }));
  await ok(send({ instagramHandle: '@cleo' })); // second try
});

test('applications: only admins can see and review them', async () => {
  const waiting = (ctx) => getDocs(query(collection(ctx.firestore(), 'applications'), where('status', 'in', ['pending'])));
  const set = (ctx, data, uid = 'client') => updateDoc(doc(ctx.firestore(), 'applications', uid), data);
  await ok(setDoc(doc(client.firestore(), 'applications/client'), application('client')));
  await no(getDoc(doc(other.firestore(), 'applications/client')));
  await no(waiting(other));
  await no(waiting(client));
  await ok(waiting(admin));
  await no(set(other, review({ reviewedBy: 'other' })));
  await no(set(admin, review({ reviewedBy: 'other' })));
  await no(set(admin, review({ bio: 'changed' })));
  await no(set(admin, review({ status: 'declined' }))); // needs a reason
  await ok(set(admin, review()));
  await no(set(admin, review({ status: 'declined', declineReason: 'Changed my mind' })));
  // Admins can't approve themselves.
  await ok(setDoc(doc(admin.firestore(), 'applications/boss'), application('boss')));
  await no(set(admin, review(), 'boss'));
});

test('admins: you can only check yourself', async () => {
  await ok(getDoc(doc(admin.firestore(), 'admins/boss')));
  await ok(getDoc(doc(client.firestore(), 'admins/client')));
  await no(getDoc(doc(client.firestore(), 'admins/boss')));
  await no(getDocs(collection(admin.firestore(), 'admins')));
  await no(setDoc(doc(client.firestore(), 'admins/client'), { a: 1 }));
  await no(setDoc(doc(admin.firestore(), 'admins/client'), { a: 1 }));
});

test('chats: private to the two people', async () => {
  const messages = (ctx, id) => query(collection(ctx.firestore(), 'threads', id, 'messages'), orderBy('createdAt', 'asc'));
  await ok(getDocs(messages(tech, 'client_tech')));
  await no(getDocs(messages(other, 'client_tech')));
  await no(getDoc(doc(other.firestore(), 'threads/client_tech')));
  await ok(getDocs(query(collection(client.firestore(), 'threads'), where('participantIds', 'array-contains', 'client'))));
  await no(getDocs(query(collection(other.firestore(), 'threads'), where('participantIds', 'array-contains', 'client'))));
});

test('chats: sending', async () => {
  const preview = (ctx, id, changes) => setDoc(doc(ctx.firestore(), 'threads', id), {
    participantIds: id.split('_'), lastMessage: 'yo', lastMessageAt: serverTimestamp(), lastSenderId: 'client', ...changes,
  }, { merge: true });
  const send = (ctx, id, changes) => addDoc(collection(ctx.firestore(), 'threads', id, 'messages'), {
    text: 'yo', senderId: 'client', createdAt: serverTimestamp(), ...changes,
  });
  await ok(preview(client, 'client_tech'));
  await ok(send(client, 'client_tech'));
  await no(send(client, 'client_tech', { senderId: 'tech' }));
  await no(send(client, 'client_tech', { text: '' }));
  await no(send(client, 'client_tech', { text: 'x'.repeat(2001) }));
  await no(send(other, 'client_tech', { senderId: 'other' }));
  await no(preview(other, 'client_tech', { lastSenderId: 'other' }));
  await no(preview(client, 'client_tech', { participantIds: ['client', 'other'] }));
  await no(preview(client, 'other_tech'));
  await no(preview(client, 'client_client'));
  await no(updateDoc(doc(tech.firestore(), 'threads/client_tech/messages/m1'), { text: 'edited' }));
  await no(deleteDoc(doc(client.firestore(), 'threads/client_tech/messages/m1')));
});

test('chats: the first message in a new chat shows up live', async () => {
  const db = client.firestore();
  const arrived = new Promise((resolve, reject) => {
    const stop = onSnapshot(query(collection(db, 'threads/client_other/messages'), orderBy('createdAt', 'asc')), (snap) => {
      if (snap.empty || snap.metadata.hasPendingWrites) return;
      stop();
      resolve();
    }, reject);
  });
  await ok(setDoc(doc(db, 'threads/client_other'), {
    participantIds: ['client', 'other'], lastMessage: 'hi', lastMessageAt: serverTimestamp(), lastSenderId: 'client',
  }, { merge: true }));
  await ok(addDoc(collection(db, 'threads/client_other/messages'), { text: 'hi', senderId: 'client', createdAt: serverTimestamp() }));
  await arrived;
});

test('unknown collections are closed', async () => {
  await no(getDoc(doc(client.firestore(), 'secrets/x')));
  await no(setDoc(doc(client.firestore(), 'secrets/x'), { a: 1 }));
});

test('photos: images only, in your own folder', async () => {
  const photo = (ctx, path) => ref(ctx.storage(), path);
  const bytes = new Uint8Array([1, 2, 3]);
  const image = { contentType: 'image/jpeg' };
  await ok(uploadBytes(photo(tech, 'portfolios/tech/a.jpg'), bytes, image));
  await ok(getDownloadURL(photo(tech, 'portfolios/tech/a.jpg')));
  await ok(getDownloadURL(photo(client, 'portfolios/tech/a.jpg')));
  await no(uploadBytes(photo(client, 'portfolios/tech/b.jpg'), bytes, image));
  await no(uploadBytes(photo(tech, 'portfolios/tech/c.pdf'), bytes, { contentType: 'application/pdf' }));
  await no(uploadBytes(photo(tech, 'portfolios/tech/big.jpg'), new Uint8Array(20 * 1024 * 1024), image));
  await no(uploadBytes(photo(tech, 'elsewhere/a.jpg'), bytes, image));
  await no(deleteObject(photo(client, 'portfolios/tech/a.jpg')));
  // Apple's reviewer: their own folder only.
  const reviewer = env.authenticatedContext('reviewer', { reviewer: true });
  await ok(uploadBytes(photo(reviewer, 'portfolios/reviewer/a.jpg'), bytes, image));
  await ok(getDownloadURL(photo(reviewer, 'portfolios/reviewer/a.jpg')));
  await no(getDownloadURL(photo(reviewer, 'portfolios/tech/a.jpg')));
  await no(uploadBytes(photo(reviewer, 'portfolios/tech/b.jpg'), bytes, image));
  await ok(deleteObject(photo(tech, 'portfolios/tech/a.jpg')));
});

test('inspo photos: only yours, but the link you send works for the artist', async () => {
  const photo = (ctx, path) => ref(ctx.storage(), path);
  const bytes = new Uint8Array([1, 2, 3]);
  const image = { contentType: 'image/jpeg' };
  await ok(uploadBytes(photo(client, 'inspo/client/a.jpg'), bytes, image));
  await no(uploadBytes(photo(tech, 'inspo/client/b.jpg'), bytes, image));
  await no(uploadBytes(photo(client, 'inspo/client/c.pdf'), bytes, { contentType: 'application/pdf' }));
  await no(getDownloadURL(photo(tech, 'inspo/client/a.jpg')));
  await no(deleteObject(photo(tech, 'inspo/client/a.jpg')));
  const link = await ok(getDownloadURL(photo(client, 'inspo/client/a.jpg')));
  assert.equal((await fetch(link)).status, 200);
  assert.notEqual((await fetch(link.replace(/token=[^&]+/, 'token=guess'))).status, 200);
  await ok(deleteObject(photo(client, 'inspo/client/a.jpg')));
});
