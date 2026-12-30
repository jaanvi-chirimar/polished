/** Deleting an account, and suspending one. These touch other people's data, so they can't run on a phone. */
import { FieldValue } from 'firebase-admin/firestore';
import { changeIf, push } from './jobs.js';

const GONE_REASON = 'This account is no longer active.';
const OPEN = ['pending', 'countered', 'confirmed'];

const bookingsWith = async (db, uid) => {
  const sides = await Promise.all(['clientId', 'techId'].map((side) => db.collection('appointments').where(side, '==', uid).get()));
  return sides.flatMap((s) => s.docs);
};

/** Ends everything they have open or coming up and frees the times. The other person is told by bookingChanged. */
async function closeOpenBookings(db, uid, bookings, now) {
  const stillOpen = (b) => OPEN.includes(b.status) && !(b.status === 'confirmed' && b.dateTime.toMillis() <= now);
  await Promise.all(
    bookings.filter((d) => stillOpen(d.data())).map((d) => {
      const by = d.data().techId === uid ? 'tech' : 'client';
      const change = (b) => ({ status: by === 'tech' && b.status !== 'confirmed' ? 'declined' : 'cancelled', closedBy: by, closeReason: GONE_REASON });
      return changeIf(db, d.ref, stillOpen, change, db.doc(`busy/${d.id}`));
    })
  );
}

/** An admin suspended someone, or took it back. */
export async function onSuspendedChange(db, auth, uid, before, after, now = Date.now()) {
  if (!!before === !!after) return;
  const user = db.doc(`users/${uid}`);
  // They may have deleted their account already.
  const ignoreMissing = (error) => { if (error.code !== 'auth/user-not-found') throw error; };
  if (after) {
    await auth.updateUser(uid, { disabled: true }).then(() => auth.revokeRefreshTokens(uid)).catch(ignoreMissing);
    if ((await user.get()).data()?.roles?.includes('nailTech')) {
      // Remembered first, so taking it back can undo it.
      await db.doc(`suspended/${uid}`).update({ wasArtist: true });
      await user.update({ roles: FieldValue.arrayRemove('nailTech') });
    }
    await closeOpenBookings(db, uid, await bookingsWith(db, uid), now);
  } else {
    await auth.updateUser(uid, { disabled: false }).catch(ignoreMissing);
    if (before.wasArtist && (await user.get()).exists) await user.update({ roles: FieldValue.arrayUnion('nailTech') });
  }
}

/** Tells the admins about a new report. */
export async function onReport(db, report) {
  const admins = (await db.collection('admins').listDocuments()).map((d) => d.id);
  await Promise.all(admins.map((to) => push(db, { to, title: 'New report', body: report.reason, url: '/reports' })));
}

/**
 * Deletes someone's account and what they wrote. Past bookings stay in the other person's list, without
 * this person's name, notes, photos or address. Reports stay, and so do chats someone reported.
 * The account itself goes last, so if anything fails they can still sign in and try again.
 */
export async function deleteAccount({ db, auth, bucket }, uid, now = Date.now()) {
  const bookings = await bookingsWith(db, uid);
  await Promise.all(
    bookings.map((d) => {
      const b = d.data();
      const mine = b.techId === uid ? 'tech' : 'client';
      const clear = {
        ...(mine === 'client' ? { note: '', inspo: FieldValue.delete(), altTimeRequest: FieldValue.delete() } : {}),
        ...(mine === 'tech' && b.offer ? { 'offer.message': '' } : {}),
        ...(b.closedBy === mine ? { closeReason: '' } : {}),
      };
      return Promise.all([
        Object.keys(clear).length > 0 && d.ref.update(clear), // an empty update is an error
        mine === 'tech' && db.doc(`details/${d.id}`).delete(),
      ]);
    })
  );
  await closeOpenBookings(db, uid, bookings, now);

  const remove = async (collection, field) => {
    const found = await db.collection(collection).where(field, '==', uid).get();
    await Promise.all(found.docs.map((d) => d.ref.delete()));
  };
  const removeThreads = async () => {
    const threads = await db.collection('threads').where('participantIds', 'array-contains', uid).get();
    await Promise.all(threads.docs.map(async (d) => {
      if (!(await db.doc(`reportedChats/${d.id}`).get()).exists) await db.recursiveDelete(d.ref);
    }));
  };
  await Promise.all([
    remove('reviews', 'clientId'), remove('reviews', 'techId'),
    remove('blocks', 'by'), remove('blocks', 'who'), remove('noShows', 'who'),
    removeThreads(),
    ...['portfolios', 'inspo'].map((folder) => bucket.deleteFiles({ prefix: `${folder}/${uid}/` })),
    ...['settings', 'applications', 'admins'].map((c) => db.doc(`${c}/${uid}`).delete()),
  ]);
  await db.doc(`users/${uid}`).delete();
  await auth.deleteUser(uid);
}
