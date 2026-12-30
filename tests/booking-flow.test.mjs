// Runs the app's real booking code (lib/appointments.ts) against the real rules, as different people.
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocFromServer, getDocs, setDoc, setLogLevel, Timestamp } from 'firebase/firestore';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import './app.mjs';

const { signInAs } = await import('./firebase.mjs');
const { lineUp } = await import('./firestore.mjs');
const {
  acceptOffer, acceptRequest, BookingError, closeBooking, fetchDetails, fetchSavedDetails, requestBooking,
  describeSelections, priceText, subscribeToAppointment, suggestChange, totalPrice,
} = await import('../lib/appointments.ts');
const { TAKEN_REASON } = await import('../lib/booking.ts');

setLogLevel('silent');

const HOUR = 3_600_000;
const START = Math.floor(Date.now() / 1000) * 1000; // fixed, so the same hours always mean the same time
const inHours = (h) => new Date(START + h * HOUR);
const DETAILS = { address: ' 1 Main St ', payment: 'Venmo @tia' };
const TIER = { key: 'tier1', name: 'Minimal', price: 40 };
let env, people;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-polished-flow', // its own project, so it can run next to rules.test.mjs
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8085 },
  });
  const as = (uid) => env.authenticatedContext(uid, { email: `${uid}@cornell.edu`, email_verified: true });
  people = { cleo: as('cleo'), bea: as('bea'), tia: as('tia') };
});

beforeEach(async () => {
  await env.clearFirestore();
  await admin((db) => setDoc(doc(db, 'users/tia'), {
    roles: ['nailTech'], firstName: 'Tia',
    nailTechProfile: { pricingTiers: { tier1: { name: 'Minimal', price: 40, enabled: true } }, removalAddOn: { enabled: true, price: 15 } },
  }));
});

after(() => env?.cleanup());

async function admin(run) {
  let result;
  await env.withSecurityRulesDisabled(async (a) => { result = await run(a.firestore()); });
  return result;
}
const raw = (path) => admin(async (db) => (await getDoc(doc(db, path))).data());
const busyIds = () => admin(async (db) => (await getDocs(collection(db, 'busy'))).docs.map((d) => d.id).sort());

/** What the app shows this person for a booking. */
async function see(who, uid, id) {
  signInAs(people[who]);
  await getDocFromServer(doc(people[who].firestore(), 'appointments', id)); // not a copy from earlier
  return new Promise((resolve) => {
    let stop = () => {};
    stop = subscribeToAppointment(id, uid, (appt) => { resolve(appt); setTimeout(() => stop()); });
  });
}
const ask = (who, dateTime, more) => {
  signInAs(people[who]);
  return requestBooking({ techId: 'tia', clientId: who, dateTime, appointmentType: 'Full Set', note: '', ...more });
};
const change = (dateTime, more) => ({ dateTime, duration: 90, appointmentType: 'Full Set', tierName: '', price: 55, message: '', ...more });

test('ask, accept: the time is blocked and only then can the customer see the address', async () => {
  const id = await ask('cleo', inHours(50), { tier: TIER, removalPrice: 15 });
  const waiting = await see('cleo', 'cleo', id);
  assert.equal(waiting.status, 'pending');
  assert.equal(waiting.otherName, 'Tia');
  assert.equal(totalPrice(waiting), 55);
  await assert.rejects(fetchDetails(id));
  assert.deepEqual(await busyIds(), []);

  await acceptRequest(await see('tia', 'tia', id), 120, DETAILS);
  assert.deepEqual(await fetchSavedDetails('tia'), { address: '1 Main St', payment: 'Venmo @tia' });

  const booked = await see('cleo', 'cleo', id);
  assert.equal(booked.status, 'confirmed');
  assert.equal(booked.duration, 120);
  assert.equal((await fetchDetails(id)).address, '1 Main St');
  assert.equal((await raw(`busy/${id}`)).end.toMillis(), inHours(52).getTime());
});

test('starting price: shown as “from” until they agree on a total', async () => {
  await admin((db) => setDoc(doc(db, 'users/tia'), {
    nailTechProfile: { usePricingTiers: false, startingPrice: 35 },
  }, { merge: true }));
  const id = await ask('cleo', inHours(50), { startingPrice: 35, removalPrice: 15, inspo: ['https://x/1.jpg'] });
  const asked = await see('tia', 'tia', id);
  assert.equal(totalPrice(asked), null);
  assert.match(priceText(asked), /^From \$50/);
  assert.deepEqual(asked.inspo, ['https://x/1.jpg']);

  await suggestChange(asked, change(inHours(50), { price: 65 }), DETAILS);
  await acceptOffer(await see('cleo', 'cleo', id));
  assert.equal(priceText(await see('cleo', 'cleo', id)), '$65 total');

  // If the artist leaves the price out, "from $50" no longer counts either.
  const other = await ask('cleo', inHours(60), { startingPrice: 35 });
  await suggestChange(await see('tia', 'tia', other), change(inHours(60), { price: null }), DETAILS);
  await acceptOffer(await see('cleo', 'cleo', other));
  assert.match(priceText(await see('cleo', 'cleo', other)), /not set/);
});

test('just a removal: costs the removal price and isn’t listed twice', async () => {
  const booked = await see('cleo', 'cleo', await ask('cleo', inHours(50), { appointmentType: 'Removal', removalPrice: 15 }));
  assert.equal(priceText(booked), '$15 total');
  assert.equal(describeSelections(booked), '');
});

test('several ask for one time: accepting one tells the others', async () => {
  const time = inHours(50);
  const cleo = await ask('cleo', time);
  const bea = await ask('bea', inHours(51)); // starts in the middle
  const earlier = await ask('bea', inHours(49)); // starts before, so a short one could still fit
  const later = await ask('bea', inHours(51.5)); // starts right as it ends
  await acceptRequest(await see('tia', 'tia', cleo), 90, DETAILS);

  const told = await see('bea', 'bea', bea);
  assert.equal(told.status, 'declined');
  assert.equal(told.closeReason, TAKEN_REASON);
  signInAs(people.tia);
  await assert.rejects(async () => acceptRequest(await see('tia', 'tia', earlier), 90, DETAILS), BookingError);
  await acceptRequest(await see('tia', 'tia', earlier), 60, DETAILS);
  await acceptRequest(await see('tia', 'tia', later), 90, DETAILS);
  assert.equal((await busyIds()).length, 3);
});

/** Runs two steps as if from two phones signed in as Tia, both checking the calendar before either writes. */
async function atTheSameMoment(first, second) {
  signInAs(people.tia);
  lineUp(2);
  const results = await Promise.allSettled([first(), second()]);
  const refused = results.filter((r) => r.status === 'rejected').map((r) => r.reason);
  assert.equal(refused.length, 1, `refused: ${refused}`);
  assert.ok(refused[0] instanceof BookingError, String(refused[0])); // turned down by us, not a crash
}

test('a popular time: accepting one of a dozen works, and all the others are told', async () => {
  await admin((db) => Promise.all(Array.from({ length: 11 }, (_, i) => setDoc(doc(db, `appointments/fan${i}`), {
    techId: 'tia', clientId: 'bea', dateTime: Timestamp.fromDate(inHours(50)), status: 'pending', createdAt: Timestamp.now(),
  }))));
  const id = await ask('cleo', inHours(50));
  await acceptRequest(await see('tia', 'tia', id), 90, DETAILS);
  assert.equal((await raw(`appointments/${id}`)).status, 'confirmed');
  for (let i = 0; i < 11; i++) assert.equal((await raw(`appointments/fan${i}`)).status, 'declined');
});

test('booking over several holds that ran out', async () => {
  const past = Timestamp.fromDate(inHours(-25));
  await admin((db) => Promise.all([0, 1, 2].flatMap((i) => [
    setDoc(doc(db, `appointments/old${i}`), {
      techId: 'tia', clientId: 'bea', dateTime: Timestamp.fromDate(inHours(50)), status: 'countered', createdAt: past,
      offer: { dateTime: Timestamp.fromDate(inHours(50)), sentAt: past, duration: 90 },
    }),
    setDoc(doc(db, `busy/old${i}`), { techId: 'tia', start: Timestamp.fromDate(inHours(50)), end: Timestamp.fromDate(inHours(51.5)), heldAt: past }),
  ])));
  const id = await ask('cleo', inHours(50));
  await acceptRequest(await see('tia', 'tia', id), 90, DETAILS);
  assert.deepEqual(await busyIds(), [id]);
});

test('two phones accepting overlapping requests at the same moment: only one goes through', async () => {
  for (let round = 0; round < 5; round++) {
    const start = 40 + round * 5;
    const a = await ask('cleo', inHours(start));
    const b = await ask('bea', inHours(start + 0.5)); // both fit alone, never together
    const [forA, forB] = [await see('tia', 'tia', a), await see('tia', 'tia', b)];
    await atTheSameMoment(() => acceptRequest(forA, 90, DETAILS), () => acceptRequest(forB, 90, DETAILS));
    const statuses = [(await raw(`appointments/${a}`)).status, (await raw(`appointments/${b}`)).status];
    assert.equal(statuses.filter((s) => s === 'confirmed').length, 1, `round ${round}: ${statuses}`);
    assert.equal((await busyIds()).length, round + 1);
  }
});

test('one phone suggesting a time while another accepts someone for it: only one gets it', async () => {
  for (let round = 0; round < 5; round++) {
    const start = 40 + round * 5;
    const a = await ask('cleo', inHours(200 + round));
    const b = await ask('bea', inHours(start));
    const [forA, forB] = [await see('tia', 'tia', a), await see('tia', 'tia', b)];
    await atTheSameMoment(() => suggestChange(forA, change(inHours(start + 1)), DETAILS), () => acceptRequest(forB, 90, DETAILS));
    assert.equal((await busyIds()).length, round + 1);
  }
});

test('suggesting a change: held for the customer, and yes books exactly what was suggested', async () => {
  const id = await ask('cleo', inHours(50), { tier: TIER });
  await suggestChange(await see('tia', 'tia', id), change(inHours(60), { duration: 120, tierName: 'Custom', message: 'Class until 5' }), DETAILS);
  assert.deepEqual(await busyIds(), [id]);

  // Held, so nobody else can be accepted for it.
  const rival = await ask('bea', inHours(61));
  await assert.rejects(async () => acceptRequest(await see('tia', 'tia', rival), 90, DETAILS), /holding this time/);

  const offered = await see('cleo', 'cleo', id);
  assert.equal(offered.status, 'countered');
  assert.equal(offered.offer.message, 'Class until 5');
  await assert.rejects(fetchDetails(id));
  await acceptOffer(offered);

  const booked = await see('cleo', 'cleo', id);
  assert.equal(booked.status, 'confirmed');
  assert.deepEqual([booked.dateTime, booked.duration, booked.tierName, totalPrice(booked)], [inHours(60), 120, 'Custom', 55]);
  assert.equal((await raw(`busy/${id}`)).heldAt, undefined);
  assert.equal((await fetchDetails(id)).payment, 'Venmo @tia');
});

test('a no to the change frees the time', async () => {
  const id = await ask('cleo', inHours(50));
  await suggestChange(await see('tia', 'tia', id), change(inHours(60)), DETAILS);
  await closeBooking(await see('cleo', 'cleo', id), 'client');
  assert.deepEqual(await busyIds(), []);
  assert.equal((await see('tia', 'tia', id)).status, 'cancelled');
});

test('a hold that ran out can be booked over, and can’t be accepted after', async () => {
  const id = await ask('cleo', inHours(50));
  await suggestChange(await see('tia', 'tia', id), change(inHours(60)), DETAILS);
  const stale = await see('cleo', 'cleo', id);
  await admin(async (db) => {
    const past = Timestamp.fromDate(inHours(-25));
    await setDoc(doc(db, 'appointments', id), { offer: { sentAt: past } }, { merge: true });
    await setDoc(doc(db, 'busy', id), { heldAt: past }, { merge: true });
  });
  signInAs(people.cleo);
  await assert.rejects(acceptOffer(stale), /ran out of time/);

  const next = await ask('bea', inHours(60));
  await acceptRequest(await see('tia', 'tia', next), 90, DETAILS);
  assert.deepEqual(await busyIds(), [next]);
  assert.equal((await raw(`appointments/${id}`)).status, 'expired');
});

test('cancelling: frees the time, and close to it needs a reason', async () => {
  const far = await ask('cleo', inHours(50));
  await acceptRequest(await see('tia', 'tia', far), 90, DETAILS);
  await closeBooking(await see('cleo', 'cleo', far), 'client');
  assert.deepEqual(await busyIds(), []);
  await assert.rejects(fetchDetails(far));

  const near = await ask('cleo', inHours(10));
  await acceptRequest(await see('tia', 'tia', near), 90, DETAILS);
  await assert.rejects(async () => closeBooking(await see('tia', 'tia', near), 'tech', '  '), BookingError);
  await closeBooking(await see('tia', 'tia', near), 'tech', 'I’m sick');
  const seen = await see('cleo', 'cleo', near);
  assert.deepEqual([seen.status, seen.closedBy, seen.closeReason], ['cancelled', 'tech', 'I’m sick']);
});

test('acting on an old screen is refused instead of undoing what the other person did', async () => {
  const id = await ask('cleo', inHours(50));
  const oldClient = await see('cleo', 'cleo', id);
  const oldTech = await see('tia', 'tia', id);
  await acceptRequest(oldTech, 90, DETAILS);
  signInAs(people.cleo);
  await assert.rejects(closeBooking(oldClient, 'client'), /just changed/);
  signInAs(people.tia);
  await assert.rejects(suggestChange(oldTech, change(inHours(60)), DETAILS), BookingError);
  assert.equal((await raw(`appointments/${id}`)).status, 'confirmed');
});

test('asking twice for the same time is caught, asking again after a no isn’t', async () => {
  const id = await ask('cleo', inHours(50));
  await assert.rejects(ask('cleo', inHours(50)), /already asked/);
  await closeBooking(await see('tia', 'tia', id), 'tech', 'Exam week');
  await ask('cleo', inHours(50));
});
