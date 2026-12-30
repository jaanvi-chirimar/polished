/** Reviews of artists. Each one is saved under its booking's ID, so a booking can only be reviewed once. */
import { db } from '@/firebase/config';
import { getUserName } from '@/lib/utils';
import { collection, deleteDoc, doc, getDoc, getDocs, onSnapshot, query, serverTimestamp, setDoc, where } from 'firebase/firestore';

export type Review = { id: string; clientId: string; clientName: string; rating: number; comment: string };

/** An artist's rating, how many reviews they have, and the 10 newest. The average is null without any. */
export type ReviewSummary = { average: number | null; count: number; newest: Review[] };

const reviewRef = (id: string) => doc(db, 'reviews', id);

export async function fetchReviews(techId: string): Promise<ReviewSummary> {
  const { docs } = await getDocs(query(collection(db, 'reviews'), where('techId', '==', techId)));
  const total = docs.reduce((sum, d) => sum + (d.data().rating ?? 0), 0);
  const newest = [...docs]
    .sort((a, b) => (b.data().createdAt?.toMillis?.() ?? 0) - (a.data().createdAt?.toMillis?.() ?? 0))
    .slice(0, 10);
  return {
    average: docs.length ? total / docs.length : null,
    count: docs.length,
    newest: await Promise.all(
      newest.map(async (d) => {
        const { clientId, rating, comment } = d.data();
        return { id: d.id, clientId, clientName: await getUserName(clientId, 'Client'), rating, comment: comment || '' };
      })
    ),
  };
}

/** The review of one booking, live. Null if there isn't one yet. */
export function subscribeToReview(bookingId: string, onChange: (review: Pick<Review, 'rating' | 'comment'> | null) => void) {
  return onSnapshot(
    reviewRef(bookingId),
    (snap) => onChange(snap.exists() ? { rating: snap.data().rating, comment: snap.data().comment } : null),
    (error) => console.error('Review error:', error)
  );
}

export async function sendReview(booking: { id: string; techId: string; clientId: string }, rating: number, comment: string) {
  await setDoc(reviewRef(booking.id), {
    techId: booking.techId,
    clientId: booking.clientId,
    appointmentId: booking.id,
    rating,
    comment: comment.trim(),
    createdAt: serverTimestamp(),
  });
}

/** What a review says. Empty if it's just stars, null if it's gone. */
export async function fetchReviewComment(id: string): Promise<string | null> {
  const snap = await getDoc(reviewRef(id));
  return snap.exists() ? snap.data().comment || '' : null;
}

/** Admins only. */
export const deleteReview = (id: string) => deleteDoc(reviewRef(id));
