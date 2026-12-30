/** Nail artist applications: sending one, following its status, and reviewing them as an admin. */
import { useAuth } from '@/contexts/AuthContext';
import { auth, db } from '@/firebase/config';
import { toDate } from '@/lib/utils';
import {
  collection, deleteField, doc, DocumentData, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where,
} from 'firebase/firestore';
import { useEffect, useState } from 'react';

export const MIN_PHOTOS = 3;
export const MAX_PHOTOS = 20;
export const MIN_BIO = 40;
export const MAX_BIO = 1000;

/** Set when someone picks "I do nails" at first sign-in, so the auth guard opens /apply after setup. */
export const applyAfterSetup = { current: false };

export type ApplicationStatus = 'pending' | 'approved' | 'declined';

export type Application = {
  uid: string;
  name: string;
  email: string;
  bio: string;
  photos: string[];
  instagramHandle: string | null;
  status: ApplicationStatus;
  declineReason?: string;
  createdAt: Date | null;
};

function toApplication(uid: string, data: DocumentData): Application {
  return {
    uid,
    name: data.name || 'No name',
    email: data.email ?? '',
    bio: data.bio ?? '',
    photos: data.photos ?? [],
    instagramHandle: data.instagramHandle ?? null,
    status: data.status,
    declineReason: data.declineReason,
    createdAt: toDate(data.createdAt),
  };
}

/** Your own application, live. Undefined while loading, null if you haven't applied. */
export function useMyApplication(): Application | null | undefined {
  const { user } = useAuth();
  const uid = user?.uid;
  const [application, setApplication] = useState<Application | null | undefined>(undefined);

  useEffect(() => {
    if (!uid) return;
    return onSnapshot(
      doc(db, 'applications', uid),
      { includeMetadataChanges: true },
      (snap) => {
        // Wait for the server, so the form doesn't close on an application that then gets refused.
        if (snap.metadata.hasPendingWrites) return;
        setApplication(snap.exists() ? toApplication(uid, snap.data()) : null);
      },
      (error) => {
        console.error('Error loading application:', error);
        setApplication(null);
      }
    );
  }, [uid]);

  return application;
}

export type NewApplication = Pick<Application, 'uid' | 'name' | 'email' | 'bio' | 'photos' | 'instagramHandle'>;

/** Sends an application, replacing an earlier declined one. */
export async function sendApplication(application: NewApplication) {
  await setDoc(doc(db, 'applications', application.uid), {
    ...application,
    status: 'pending',
    createdAt: serverTimestamp(),
  });
}

/** Admins only: applications with these statuses, oldest first, live. */
export function subscribeToApplications(
  statuses: ApplicationStatus[],
  onChange: (applications: Application[]) => void,
  onError?: () => void
) {
  return onSnapshot(
    query(collection(db, 'applications'), where('status', 'in', statuses)),
    (snap) =>
      onChange(
        snap.docs
          .map((d) => toApplication(d.id, d.data()))
          .sort((a, b) => (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0))
      ),
    (error) => {
      console.error('Error loading applications:', error);
      onError?.();
    }
  );
}

/** Admins only. A decline needs a reason, which the applicant sees. */
export async function reviewApplication(uid: string, decision: { approve: true } | { approve: false; reason: string }) {
  await updateDoc(doc(db, 'applications', uid), {
    status: decision.approve ? 'approved' : 'declined',
    declineReason: decision.approve ? deleteField() : decision.reason,
    reviewedBy: auth.currentUser?.uid,
    reviewedAt: serverTimestamp(),
  });
}
