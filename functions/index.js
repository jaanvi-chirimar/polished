/**
 * Runs on Firebase's servers (Blaze plan). Sends notifications, closes requests nobody answered,
 * sends reminders, deletes and suspends accounts, and signs in Apple's reviewers. Booking itself works without this. Deploy: npx firebase-tools deploy --only functions
 */
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { setGlobalOptions } from 'firebase-functions';
import { onDocumentCreated, onDocumentWritten } from 'firebase-functions/firestore';
import { HttpsError, onCall } from 'firebase-functions/https';
import { defineSecret } from 'firebase-functions/params';
import { onSchedule } from 'firebase-functions/scheduler';
import { deleteAccount, onReport, onSuspendedChange } from './accounts.js';
import { expireOld, onApplicationChange, onBookingChange, onMessage, sendReminders } from './jobs.js';
import { acceptForSample, isReviewer, signInReviewer } from './review.js';

initializeApp();
const db = getFirestore();
setGlobalOptions({ maxInstances: 5 }); // keeps the bill small if something loops

export const bookingChanged = onDocumentWritten('appointments/{id}', async ({ params, data }) => {
  const [before, after] = [data.before.data(), data.after.data()];
  await onBookingChange(db, params.id, before, after);
  if (!before) await acceptForSample(db, params.id, after);
});

export const messageSent = onDocumentCreated('threads/{threadId}/messages/{id}', ({ params, data }) =>
  onMessage(db, params.threadId, data.data())
);

export const applicationChanged = onDocumentWritten('applications/{uid}', ({ data }) =>
  onApplicationChange(db, data.before.data(), data.after.data())
);

export const reportSent = onDocumentCreated('reports/{id}', ({ data }) => onReport(db, data.data()));

export const suspendedChanged = onDocumentWritten('suspended/{uid}', ({ params, data }) =>
  onSuspendedChange(db, getAuth(), params.uid, data.before.data(), data.after.data())
);

/** Called by the app. You can only delete your own account. */
export const deleteMyAccount = onCall(async ({ auth }) => {
  if (!auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  // Or they could delete it and sign straight back up.
  if ((await db.doc(`suspended/${auth.uid}`).get()).exists) throw new HttpsError('permission-denied', 'This account is suspended.');
  await deleteAccount({ db, auth: getAuth(), bucket: getStorage().bucket() }, auth.uid);
});

const REVIEW_PASSWORD = defineSecret('REVIEW_PASSWORD');

/** The sign-in for Apple's reviewers. */
export const reviewerSignIn = onCall({ secrets: [REVIEW_PASSWORD] }, async ({ data }) => {
  if (!isReviewer(data?.username, data?.password, REVIEW_PASSWORD.value())) throw new HttpsError('permission-denied', 'Wrong username or password.');
  return { token: await signInReviewer({ db, auth: getAuth(), bucket: getStorage().bucket() }) };
});

export const everyFifteenMinutes = onSchedule('every 15 minutes', async () => {
  await Promise.all([expireOld(db), sendReminders(db)]);
});
