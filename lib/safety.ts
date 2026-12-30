/**
 * Blocking, reporting and no-shows, plus what admins do about them.
 *
 * - blocks/{by_who}: stops both people from messaging or booking each other. Only the blocker can see it.
 * - reports/{id}: only admins can read these.
 * - reportedChats/{threadId}: lets admins read that one chat. They can't read any other.
 * - reportedBookings/{bookingId}: the same for a booking. A no-show also lets them see its booking. Never the address.
 * - noShows/{bookingId_by}: only whoever marked it and the admins can see it.
 * - suspended/{uid}: an admin removed this person. functions/ signs them out and hides them.
 */
import { db } from '@/firebase/config';
import { closeOpenBookingsWith } from '@/lib/appointments';
import {
  collection, deleteDoc, doc, getDocsFromServer, limitToLast, onSnapshot, orderBy, query, serverTimestamp, setDoc, updateDoc, where, writeBatch,
} from 'firebase/firestore';

// ---- Blocking ----

const blockRef = (me: string, who: string) => doc(db, 'blocks', `${me}_${who}`);

/** Live list of the people you blocked. */
export function subscribeToBlocks(me: string, onChange: (blocked: string[]) => void) {
  return onSnapshot(
    query(collection(db, 'blocks'), where('by', '==', me)),
    (snap) => onChange(snap.docs.map((d) => d.data().who)),
    (error) => {
      console.error('Blocks listener:', error);
      onChange([]);
    }
  );
}

/** Blocks someone, then cancels anything the two of you have open or coming up. */
export async function blockPerson(me: string, who: string) {
  await setDoc(blockRef(me, who), { by: me, who, createdAt: serverTimestamp() });
  await closeOpenBookingsWith(me, who);
}

/** Bookings that were cancelled stay cancelled. */
export const unblockPerson = (me: string, who: string) => deleteDoc(blockRef(me, who));

// ---- Reporting ----

export const REPORT_REASONS = [
  'Unsafe or threatening', 'Harassment or hate', 'Fake profile or stolen photos', 'Scam or payment problem', 'Inappropriate content', 'Something else',
];

export type ReportSource = 'profile' | 'chat' | 'booking' | 'review';

export type NewReport = {
  by: string;
  about: string;
  from: ReportSource;
  /** The chat, booking or review it's about. Empty for a profile. */
  refId: string;
  reason: string;
  details: string;
};

export type Report = NewReport & { id: string; createdAt: Date | null };

export async function sendReport(report: NewReport) {
  const batch = writeBatch(db);
  batch.set(doc(collection(db, 'reports')), { ...report, details: report.details.trim(), status: 'open', createdAt: serverTimestamp() });
  if (report.from === 'chat') batch.set(doc(db, 'reportedChats', report.refId), { by: report.by, createdAt: serverTimestamp() });
  if (report.from === 'booking') batch.set(doc(db, 'reportedBookings', report.refId), { by: report.by, createdAt: serverTimestamp() });
  await batch.commit();
}

// ---- No-shows ----

const noShowRef = (bookingId: string, me: string) => doc(db, 'noShows', `${bookingId}_${me}`);

/** Whether you marked the other person as a no-show, live. */
export function subscribeToMyNoShow(bookingId: string, me: string, onChange: (marked: boolean) => void) {
  return onSnapshot(noShowRef(bookingId, me), (snap) => onChange(snap.exists()), (error) => console.error('No-show listener:', error));
}

export const markNoShow = (bookingId: string, me: string, who: string) =>
  setDoc(noShowRef(bookingId, me), { appointmentId: bookingId, by: me, who, createdAt: serverTimestamp() });

export const undoNoShow = (bookingId: string, me: string) => deleteDoc(noShowRef(bookingId, me));

// ---- Admins only ----

/** Oldest first while they're open, newest first once they're done. */
export function subscribeToReports(status: 'open' | 'done', onChange: (reports: Report[]) => void, onError: () => void) {
  return onSnapshot(
    query(collection(db, 'reports'), where('status', '==', status)),
    (snap) => {
      const age = (r: Report) => r.createdAt?.getTime() ?? 0;
      const reports = snap.docs.map((d) => ({ ...d.data(), id: d.id, createdAt: d.data().createdAt?.toDate?.() ?? null }) as Report);
      onChange(reports.sort((a, b) => (status === 'open' ? age(a) - age(b) : age(b) - age(a))));
    },
    (error) => {
      console.error('Reports listener:', error);
      onError();
    }
  );
}

export const finishReport = (id: string, me: string) =>
  updateDoc(doc(db, 'reports', id), { status: 'done', reviewedBy: me, reviewedAt: serverTimestamp() });

/** The bookings each person was marked as a no-show for, live. */
export function subscribeToNoShows(onChange: (bookings: Map<string, string[]>) => void) {
  return onSnapshot(
    collection(db, 'noShows'),
    (snap) => {
      const bookings = new Map<string, string[]>();
      snap.docs.forEach((d) => bookings.set(d.data().who, [...(bookings.get(d.data().who) ?? []), d.data().appointmentId]));
      onChange(bookings);
    },
    (error) => console.error('No-shows listener:', error)
  );
}

export type ChatLine = { id: string; senderId: string; text: string };

/** The newest messages in a reported chat, oldest first. */
export async function fetchReportedChat(threadId: string): Promise<ChatLine[]> {
  const snap = await getDocsFromServer(query(collection(db, 'threads', threadId, 'messages'), orderBy('createdAt'), limitToLast(50)));
  return snap.docs.map((d) => ({ id: d.id, senderId: d.data().senderId, text: d.data().text }));
}

export const deleteReview = (id: string) => deleteDoc(doc(db, 'reviews', id));

export function subscribeToSuspended(onChange: (uids: Set<string>) => void) {
  return onSnapshot(
    collection(db, 'suspended'),
    (snap) => onChange(new Set(snap.docs.map((d) => d.id))),
    (error) => console.error('Suspended listener:', error)
  );
}

export const suspendPerson = (uid: string, me: string) => setDoc(doc(db, 'suspended', uid), { by: me, createdAt: serverTimestamp() });
export const unsuspendPerson = (uid: string) => deleteDoc(doc(db, 'suspended', uid));
