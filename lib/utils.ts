import { db } from '@/firebase/config';
import { isOutsideIthacaTime, TIME_ZONE } from '@/lib/time';
import { doc, getDoc } from 'firebase/firestore';

/** Build a display name from first/last, with a fallback */
export function buildFullName(firstName?: string, lastName?: string, fallback = 'Unknown'): string {
  return [firstName, lastName].filter(Boolean).join(' ') || fallback;
}

// Names rarely change, so each user's name is fetched once per app session.
const nameCache = new Map<string, Promise<{ firstName?: string; lastName?: string } | null | undefined>>();

/** What everyone else sees in place of the name. */
export const DELETED_ACCOUNT = 'Deleted account';

/** Someone's name. The fallback is for a bad connection, or a profile without a name. */
export async function getUserName(uid: string, fallback = 'Unknown'): Promise<string> {
  if (!nameCache.has(uid)) {
    const request = getDoc(doc(db, 'users', uid))
      .then((snap) => (snap.exists() ? (snap.data() as { firstName?: string; lastName?: string }) : null))
      .catch(() => {
        nameCache.delete(uid); // let a later call retry
        return undefined;
      });
    nameCache.set(uid, request);
  }
  const data = await nameCache.get(uid);
  if (data === null) return DELETED_ACCOUNT;
  return buildFullName(data?.firstName, data?.lastName, fallback);
}

/** "Mon, Jan 5 at 2:30 PM" in Ithaca time. Adds "ET" if the phone is in another time zone. */
export function formatDateTime(dt: Date): string {
  return `${dt.toLocaleDateString(undefined, {
    timeZone: TIME_ZONE,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })} at ${dt.toLocaleTimeString([], { timeZone: TIME_ZONE, hour: 'numeric', minute: '2-digit' })}${isOutsideIthacaTime(dt) ? ' ET' : ''}`;
}

/** "Jan 5" */
export function formatShortDate(date: Date): string {
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** A Firestore time as a Date. Null if it's missing, or was only just written. */
export function toDate(time: { toDate?: () => Date } | null | undefined): Date | null {
  return time?.toDate?.() ?? null;
}

/** An Instagram name as typed, with exactly one @ in front. */
export function toHandle(text: string): string {
  const name = text.replace(/^@+/, '');
  return name ? `@${name}` : '';
}

/** Adds the item if missing, removes it if present. */
export function toggleInList<T>(list: T[], item: T): T[] {
  return list.includes(item) ? list.filter((i) => i !== item) : [...list, item];
}
