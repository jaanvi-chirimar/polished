/**
 * Runs on Firebase's servers (Blaze plan). Sends notifications, closes requests nobody answered,
 * and sends reminders. Booking itself works without this. Deploy: npx firebase-tools deploy --only functions
 */
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { setGlobalOptions } from 'firebase-functions';
import { onDocumentCreated, onDocumentWritten } from 'firebase-functions/firestore';
import { onSchedule } from 'firebase-functions/scheduler';
import { expireOld, onApplicationChange, onBookingChange, onMessage, sendReminders } from './jobs.js';

initializeApp();
const db = getFirestore();
setGlobalOptions({ maxInstances: 5 }); // keeps the bill small if something loops

export const bookingChanged = onDocumentWritten('appointments/{id}', ({ params, data }) =>
  onBookingChange(db, params.id, data.before.data(), data.after.data())
);

export const messageSent = onDocumentCreated('threads/{threadId}/messages/{id}', ({ params, data }) =>
  onMessage(db, params.threadId, data.data())
);

export const applicationChanged = onDocumentWritten('applications/{uid}', ({ data }) =>
  onApplicationChange(db, data.before.data(), data.after.data())
);

export const everyFifteenMinutes = onSchedule('every 15 minutes', async () => {
  await Promise.all([expireOld(db), sendReminders(db)]);
});
