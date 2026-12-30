/** What the server does with bookings and messages. index.js says when each one runs. */
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { applicationMessage, bookingMessage, reminderMessages } from './messages.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
// Same limits as lib/booking.ts and firestore.rules.
const REQUEST_HOURS = 48;
const HOLD_HOURS = 24;
const DEFAULT_MINUTES = 90;
const TAKEN_REASON = 'Someone else got this time.';

/** Only for tests: set EXPO_PUSH_URL to catch notifications instead of sending them. */
const pushUrl = () => process.env.EXPO_PUSH_URL || 'https://exp.host/--/api/v2/push/send';

async function nameOf(db, uid) {
  const user = (await db.doc(`users/${uid}`).get()).data();
  return user?.firstName || 'Someone';
}

async function namesFor(db, booking) {
  const [client, tech] = await Promise.all([nameOf(db, booking.clientId), nameOf(db, booking.techId)]);
  return { client, tech };
}

/** Sends to every phone the person is signed in on, and forgets phones that no longer have the app. */
export async function push(db, { to, title, body, url }) {
  const settings = db.doc(`settings/${to}`);
  const tokens = (await settings.get()).data()?.pushTokens ?? [];
  if (tokens.length === 0) return;
  const response = await fetch(pushUrl(), {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(tokens.map((token) => ({ to: token, title, body, sound: 'default', data: { url } }))),
  });
  if (!response.ok) throw new Error(`Expo push: ${response.status} ${await response.text()}`);
  const results = (await response.json()).data ?? [];
  const gone = tokens.filter((_, i) => results[i]?.details?.error === 'DeviceNotRegistered');
  if (gone.length) await settings.update({ pushTokens: FieldValue.arrayRemove(...gone) });
  results.forEach((r) => {
    if (r.status === 'error' && r.details?.error !== 'DeviceNotRegistered') console.error('Expo push:', r.message);
  });
}

/** A booking was created or changed. */
export async function onBookingChange(db, id, before, after) {
  if (!after || before?.status === after.status) return;
  const message = bookingMessage(before, after, await namesFor(db, after));
  await Promise.all([
    message && push(db, { ...message, url: `/booking/${id}` }),
    // The artist's phone already does this when they accept. A customer's phone can't when they accept a change.
    after.status === 'confirmed' && declineOthers(db, id, after),
  ]);
}

/** Tells everyone else who asked for a start time inside this booking. */
async function declineOthers(db, id, booking) {
  const start = booking.dateTime.toMillis();
  const end = start + booking.duration * MINUTE;
  const pending = await db.collection('appointments').where('techId', '==', booking.techId).where('status', '==', 'pending').get();
  await Promise.all(
    pending.docs
      .filter((d) => d.id !== id && d.data().dateTime.toMillis() >= start && d.data().dateTime.toMillis() < end)
      .map((d) => changeIf(db, d.ref, (b) => b.status === 'pending', { status: 'declined', closedBy: 'tech', closeReason: TAKEN_REASON }))
  );
}

/**
 * Updates a booking only if it still matches, in case someone just answered it. True if it did.
 * `change` can be a function of the booking.
 */
export function changeIf(db, ref, matches, change, free) {
  return db.runTransaction(async (tx) => {
    const booking = (await tx.get(ref)).data();
    if (!booking || !matches(booking)) return false;
    tx.update(ref, typeof change === 'function' ? change(booking) : change);
    if (free) tx.delete(free);
    return true;
  });
}

export async function onMessage(db, threadId, message) {
  const to = threadId.split('_').find((uid) => uid !== message.senderId);
  if (!to) return;
  await push(db, { to, title: await nameOf(db, message.senderId), body: message.text.slice(0, 180), url: `/inbox/chat/${threadId}` });
}

export async function onApplicationChange(db, before, after) {
  const admins = (await db.collection('admins').listDocuments()).map((d) => d.id);
  const message = applicationMessage(before, after, admins);
  if (message) await Promise.all(message.to.map((to) => push(db, { ...message, to })));
}

const requestRanOut = (now) => (b) =>
  b.status === 'pending' && ((b.createdAt && b.createdAt.toMillis() + REQUEST_HOURS * HOUR <= now) || b.dateTime.toMillis() <= now);
const holdRanOut = (now) => (b) =>
  b.status === 'countered' && (b.offer.sentAt.toMillis() + HOLD_HOURS * HOUR <= now || b.offer.dateTime.toMillis() <= now);

/** Closes requests and holds nobody answered. Changing the status is what sends the notification. */
export async function expireOld(db, now = Date.now()) {
  const waiting = await db.collection('appointments').where('status', 'in', ['pending', 'countered']).get();
  await Promise.all(
    waiting.docs.map((d) => {
      const ranOut = d.data().status === 'pending' ? requestRanOut(now) : holdRanOut(now);
      if (!ranOut(d.data())) return null;
      return changeIf(db, d.ref, ranOut, { status: 'expired' }, d.data().status === 'countered' && db.doc(`busy/${d.id}`));
    })
  );
}

/** Which reminder is due. Each window is an hour wide, so a run or two can fail and it still goes out. */
function reminderDue(booking, now) {
  const start = booking.dateTime.toMillis();
  const end = start + (booking.duration ?? DEFAULT_MINUTES) * MINUTE;
  if (start > now + 23 * HOUR && start <= now + 24 * HOUR) return 'day';
  if (start > now + HOUR && start <= now + 2 * HOUR) return 'soon';
  if (end + HOUR <= now && end + 24 * HOUR > now) return 'review';
  return null;
}

/** Sends the day-before, 2-hour and leave-a-review reminders that are due. */
export async function sendReminders(db, now = Date.now()) {
  const near = await db
    .collection('appointments')
    .where('dateTime', '>', Timestamp.fromMillis(now - 36 * HOUR))
    .where('dateTime', '<=', Timestamp.fromMillis(now + 24 * HOUR))
    .get();
  await Promise.all(
    near.docs.map(async (d) => {
      const booking = d.data();
      const kind = booking.status === 'confirmed' ? reminderDue(booking, now) : null;
      if (!kind || booking.reminded?.includes(kind)) return;
      // Marked first, so two runs at once can't both send it.
      const mine = await changeIf(db, d.ref, (b) => b.status === 'confirmed' && !b.reminded?.includes(kind), {
        reminded: FieldValue.arrayUnion(kind),
      });
      if (!mine) return;
      if (kind === 'review' && (await db.doc(`reviews/${d.id}`).get()).exists) return;
      const messages = reminderMessages(kind, booking, await namesFor(db, booking));
      await Promise.all(messages.map((m) => push(db, { ...m, url: `/booking/${d.id}` })));
    })
  );
}
