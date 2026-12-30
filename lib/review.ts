/** The login for Apple's reviewers, who can't use a Cornell account. functions/review.js has the rest. */
import { auth, functions } from '@/firebase/config';
import { signInWithCustomToken } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';

/** Reviewers only see people marked `sample`, and nobody else sees those. firestore.rules enforces the first part. */
export const REVIEWER_ID = 'reviewer';

export async function signInAsReviewer(username: string, password: string) {
  const { data } = await httpsCallable<{ username: string; password: string }, { token: string }>(functions, 'reviewerSignIn')({ username, password });
  await signInWithCustomToken(auth, data.token);
}
