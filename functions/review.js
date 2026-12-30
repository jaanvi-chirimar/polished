/**
 * The login for Apple's reviewers. They can't use a Cornell account, so they get a password (kept in
 * Firebase as REVIEW_PASSWORD, never in the code) and only ever see the made-up people below.
 * firestore.rules keeps them away from real students. docs/APPLE-REVIEW.md is the note for Apple.
 */
import { Timestamp } from 'firebase-admin/firestore';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { changeIf } from './jobs.js';

// Same IDs as firestore.rules and lib/review.ts.
const REVIEWER = 'reviewer';
const ARTIST = 'sampleartist';
const CUSTOMER = 'samplecustomer';
const PHOTOS = ['1.jpg', '2.jpg', '3.jpg'];
const LENGTH = 90;
const DETAILS = { techId: ARTIST, address: 'Sample address, Ithaca, NY 14850', payment: 'Cash or Venmo (sample, please don’t send money)' };

/** False unless both match. A short or missing password never works. */
export function isReviewer(username, password, realPassword) {
  if (typeof username !== 'string' || typeof password !== 'string' || !realPassword || realPassword.length < 16) return false;
  const hash = (text) => createHash('sha256').update(text).digest();
  return username.trim().toLowerCase() === REVIEWER && timingSafeEqual(hash(password.trim()), hash(realPassword.trim()));
}

/** Signs a reviewer in, starting over with fresh sample bookings and chats. Works even after they delete the account. */
export async function signInReviewer({ db, auth, bucket }, now = new Date()) {
  await resetSamples({ db, bucket }, now);
  await auth.createUser({ uid: REVIEWER }).catch((error) => { if (error.code !== 'auth/uid-already-exists') throw error; });
  await auth.updateUser(REVIEWER, { disabled: false });
  await auth.setCustomUserClaims(REVIEWER, { reviewer: true });
  return auth.createCustomToken(REVIEWER, { reviewer: true });
}

/** The sample artist says yes to every request, so a reviewer can see a whole booking. */
export async function acceptForSample(db, id, booking) {
  if (booking?.techId !== ARTIST || booking.status !== 'pending') return;
  const start = booking.dateTime;
  const end = Timestamp.fromMillis(start.toMillis() + LENGTH * 60_000);
  await Promise.all([db.doc(`busy/${id}`).set({ techId: ARTIST, start, end }), db.doc(`details/${id}`).set(DETAILS)]);
  const accepted = await changeIf(db, db.doc(`appointments/${id}`), (b) => b.status === 'pending', { status: 'confirmed', duration: LENGTH });
  if (!accepted) await db.doc(`busy/${id}`).delete(); // they took it back first
}

async function resetSamples({ db, bucket }, now) {
  const remove = async (query) => Promise.all((await query.get()).docs.map((d) => db.recursiveDelete(d.ref)));
  const people = [REVIEWER, ARTIST, CUSTOMER];
  const bookings = await Promise.all(['clientId', 'techId'].map((side) => db.collection('appointments').where(side, 'in', people).get()));
  await Promise.all([
    ...bookings.flatMap((s) => s.docs).flatMap((d) => [d.ref.delete(), db.doc(`busy/${d.id}`).delete(), db.doc(`details/${d.id}`).delete()]),
    remove(db.collection('reviews').where('techId', 'in', people)),
    remove(db.collection('threads').where('participantIds', 'array-contains', REVIEWER)),
    remove(db.collection('blocks').where('by', '==', REVIEWER)),
    remove(db.collection('noShows').where('by', '==', REVIEWER)),
    ...people.map((uid) => db.doc(`suspended/${uid}`).delete()),
  ]);

  const photos = await Promise.all(PHOTOS.map((name) => savePhoto(bucket, name)));
  const batch = db.batch();
  for (const [path, data] of Object.entries(sampleDocs(now, photos))) batch.set(db.doc(path), data);
  await batch.commit();
}

async function savePhoto(bucket, name) {
  const path = `portfolios/${ARTIST}/${name}`;
  const token = randomUUID();
  await bucket.file(path).save(await readFile(new URL(`samples/${name}`, import.meta.url)), {
    metadata: { contentType: 'image/jpeg', metadata: { firebaseStorageDownloadTokens: token } },
  });
  const emulator = process.env.FIREBASE_STORAGE_EMULATOR_HOST; // only in tests
  const host = emulator ? `http://${emulator}` : 'https://firebasestorage.googleapis.com';
  return `${host}/v0/b/${bucket.name}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
}

/** A moment `days` from now, at `hour` on Ithaca clocks. */
export function ithaca(now, days, hour) {
  const ithacaDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(now);
  const day = new Date(Date.parse(`${ithacaDate}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
  const hourThere = (ms) => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(ms));
  const summer = Date.parse(`${day}T${String(hour).padStart(2, '0')}:00:00-04:00`);
  return new Date(hourThere(summer) === hour ? summer : summer + 3_600_000);
}

function sampleDocs(now, photos) {
  const at = (days, hour) => Timestamp.fromDate(ithaca(now, days, hour));
  const later = (time) => Timestamp.fromMillis(time.toMillis() + LENGTH * 60_000);
  const minutesAgo = (minutes) => Timestamp.fromMillis(now.getTime() - minutes * 60_000);
  const everyDay = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((day) => [day, [{ start: '10:00', end: '20:00' }]]);
  const nailTechProfile = {
    portfolio: photos,
    bio: 'I do gel sets, French tips and simple nail art. This is a sample artist for app review.',
    tools: ['Gel polish', 'Builder gel'],
    designs: ['French', 'Minimalist', 'Hand-painted designs'],
    location: 'Collegetown',
    availabilities: { schedule: Object.fromEntries(everyDay), appointmentMinutes: LENGTH },
    usePricingTiers: true,
    pricingTiers: {
      tier1: { name: 'Solid Color', description: 'Single color, no design', price: 30, enabled: true },
      tier2: { name: 'Minimal', description: 'Simple design or accent nail', price: 40, enabled: true },
      tier3: { name: 'Full Design', description: 'Custom art, full nail design', price: 55, enabled: true },
    },
    removalAddOn: { enabled: true, price: 10 },
    paymentMethods: ['Cash', 'Venmo'],
    policies: { reschedule: 'Please tell me a day ahead', late: 'Message me if you’re running late' },
  };
  const person = (firstName, lastName, roles, extra) => ({
    firstName, lastName, roles, sample: true, profileCompleted: true, location: 'Collegetown', createdAt: Timestamp.fromDate(now), ...extra,
  });
  const booking = (clientId, techId, dateTime, extra) => ({
    clientId, techId, dateTime, createdAt: minutesAgo(60), status: 'pending', note: '', appointmentType: 'Manicure',
    pricingTier: 'tier2', tierName: 'Minimal', tierPrice: 40, ...extra,
  });
  const chat = (other, lines) => {
    const ids = [REVIEWER, other].sort();
    const thread = `threads/${ids.join('_')}`;
    const messages = lines.map(([senderId, text], i) => ({ senderId, text, createdAt: minutesAgo(30 - i) }));
    const last = messages.at(-1);
    return {
      [thread]: { participantIds: ids, lastMessage: last.text, lastMessageAt: last.createdAt, lastSenderId: last.senderId },
      ...Object.fromEntries(messages.map((m, i) => [`${thread}/messages/sample${i}`, m])),
    };
  };

  return {
    [`users/${ARTIST}`]: person('Sample', 'Artist', ['nailTech'], { nailTechProfile }),
    [`users/${CUSTOMER}`]: person('Sample', 'Customer', ['user']),
    [`users/${REVIEWER}`]: person('App', 'Reviewer', ['user', 'nailTech'], { nailTechProfile: { ...nailTechProfile, portfolio: photos.slice(1) } }),
    // Lets the reviewer turn the artist role off and on again.
    [`applications/${REVIEWER}`]: { uid: REVIEWER, name: 'App Reviewer', email: '', bio: 'Sample application', photos, instagramHandle: null, status: 'approved', createdAt: Timestamp.fromDate(now) },

    'appointments/samplerequest': booking(CUSTOMER, REVIEWER, at(3, 14), { note: 'Could I get a small flower on each ring finger?' }),
    'appointments/samplebooked': booking(REVIEWER, ARTIST, at(2, 15), { status: 'confirmed', duration: LENGTH }),
    'busy/samplebooked': { techId: ARTIST, start: at(2, 15), end: later(at(2, 15)) },
    'details/samplebooked': DETAILS,
    'appointments/samplepast': booking(REVIEWER, ARTIST, at(-3, 15), { status: 'confirmed', duration: LENGTH, createdAt: at(-5, 15) }),
    'details/samplepast': DETAILS,
    'reviews/samplereview': { techId: ARTIST, clientId: CUSTOMER, appointmentId: 'samplereview', rating: 5, comment: 'Sample review: neat, friendly and on time.', createdAt: at(-7, 12) },

    ...chat(ARTIST, [[REVIEWER, 'Hi! Is it okay if I bring a photo of what I want?'], [ARTIST, 'Yes, of course. See you soon!']]),
    ...chat(CUSTOMER, [[CUSTOMER, 'Hi! I just sent you a request.']]),
  };
}
