/**
 * Bookings: live lists, and every step one can take (request, accept, suggest a change, cancel…).
 *
 * A booking lives in up to three documents, because different people can see each part:
 * - appointments/{id}: the booking. Only the customer and the artist.
 * - busy/{id}: just the artist and the times, while it's booked or held. Any Cornell user, to show open times.
 * - details/{id}: the address and how to pay. The customer can read it once the booking is confirmed.
 */
import { REMOVAL_ONLY } from '@/constants/nailTechOptions';
import { db } from '@/firebase/config';
import {
  TAKEN_REASON,
  currentStatus, endOf, isBlocking, isOpen, needsCancelReason, overlaps, type BookingStatus, type Busy, type Offer, type Side,
} from '@/lib/booking';
import { getUserName, toDate } from '@/lib/utils';
import {
  collection, deleteField, doc, getDocFromServer, getDocsFromServer, onSnapshot, query, runTransaction,
  serverTimestamp, setDoc, Timestamp, updateDoc, where, type DocumentData, type QueryConstraint, type Transaction,
} from 'firebase/firestore';

export type Appointment = {
  id: string;
  clientId: string;
  techId: string;
  dateTime: Date;
  /** Already accounts for requests that ran out of time. */
  status: BookingStatus;
  createdAt: Date | null;
  /** Minutes, set by the artist when they accept. */
  duration?: number;
  appointmentType?: string;
  /** What the client picked, with the price at the time. Older bookings may have only the key. */
  pricingTier?: string;
  tierName?: string;
  tierPrice?: number;
  addOns?: string[];
  removalPrice?: number;
  /** The artist's "from" price at the time, if they don't use tiers. */
  startingPrice?: number;
  /** The agreed total, if it came from a suggested change. Null if the artist didn't give one. */
  price?: number | null;
  note?: string;
  /** Photos of what the client wants. */
  inspo?: string[];
  altTimeRequest?: string;
  offer?: Offer;
  closedBy?: Side;
  closeReason?: string;
  clientCalendarEventId?: string;
  techCalendarEventId?: string;
  /** The other person's name: the tech's for a client, the client's for a tech. */
  otherName: string;
};

/** What a customer sends. */
export type BookingRequest = {
  techId: string;
  clientId: string;
  dateTime: Date;
  appointmentType: string;
  note: string;
  altTimeRequest?: string;
  tier?: { key: string; name: string; price: number };
  startingPrice?: number;
  removalPrice?: number;
  inspo?: string[];
};

/** Where to go and how to pay. The artist fills it in, and it's remembered for next time. */
export type Details = { address: string; payment: string };

/** Shown to the person as is. */
export class BookingError extends Error {}

const CHANGED = 'This booking just changed. Take another look and try again.';

const appointmentRef = (id: string) => doc(db, 'appointments', id);
const busyRef = (id: string) => doc(db, 'busy', id);
const detailsRef = (id: string) => doc(db, 'details', id);
const settingsRef = (uid: string) => doc(db, 'settings', uid);

// ---- Reading ----

function toAppointment(id: string, data: DocumentData, otherName = ''): Appointment {
  const { dateTime, createdAt, offer, status, ...rest } = data;
  const booking = {
    status: (status || 'pending') as BookingStatus,
    dateTime: dateTime.toDate() as Date,
    createdAt: toDate(createdAt),
    offer: offer ? ({ ...offer, dateTime: offer.dateTime.toDate(), sentAt: offer.sentAt.toDate() } as Offer) : undefined,
  };
  return { ...rest, id, ...booking, status: currentStatus(booking), otherName } as Appointment;
}

function toBusy(id: string, data: DocumentData): Busy {
  return { id, techId: data.techId, start: data.start.toDate(), end: data.end.toDate(), heldAt: data.heldAt?.toDate() ?? null };
}

const ESTIMATE = { serverTimestamps: 'estimate' } as const;

/**
 * Live list of the user's appointments, either as the client or as the tech,
 * with the other person's name filled in. Returns the unsubscribe function.
 */
export function subscribeToAppointments(
  as: Side,
  uid: string,
  onChange: (appointments: Appointment[]) => void,
  onError?: (error: Error) => void
) {
  let latest = 0;
  return onSnapshot(
    query(collection(db, 'appointments'), where(as === 'client' ? 'clientId' : 'techId', '==', uid)),
    async (snapshot) => {
      const run = ++latest;
      const appointments = await Promise.all(
        snapshot.docs
          .filter((d) => d.data().dateTime?.toDate)
          .map(async (d) => {
            const data = d.data(ESTIMATE);
            const name = await getUserName(as === 'client' ? data.techId : data.clientId, as === 'client' ? 'Tech' : 'Client');
            return toAppointment(d.id, data, name);
          })
      );
      // Ignore results from an older snapshot that finished after a newer one.
      if (run === latest) onChange(appointments);
    },
    (error) => {
      console.error(`Appointments (${as}) listener:`, error);
      onError?.(error);
    }
  );
}

/** One appointment, live. Null if it doesn't exist or isn't yours. */
export function subscribeToAppointment(id: string, uid: string, onChange: (appointment: Appointment | null) => void) {
  let latest = 0;
  return onSnapshot(
    appointmentRef(id),
    async (snap) => {
      const run = ++latest;
      const data = snap.data(ESTIMATE);
      const name = data ? await getUserName(data.clientId === uid ? data.techId : data.clientId) : '';
      if (run === latest) onChange(data ? toAppointment(id, data, name) : null);
    },
    (error) => {
      console.error('Appointment listener:', error);
      onChange(null);
    }
  );
}

/** For admins, who can only open a booking that was reported or marked as a no-show. Null if it's gone. */
export async function fetchFlaggedBooking(id: string): Promise<Appointment | null> {
  const snap = await getDocFromServer(appointmentRef(id));
  return snap.exists() ? toAppointment(id, snap.data()) : null;
}

function followBusy(filters: QueryConstraint[], onChange: (busy: Busy[]) => void) {
  return onSnapshot(
    query(collection(db, 'busy'), ...filters),
    (snap) => onChange(snap.docs.map((d) => toBusy(d.id, d.data(ESTIMATE)))),
    (error) => console.error('Busy times listener:', error)
  );
}

/** Live times an artist is booked or held. */
export function subscribeToBusy(techId: string, onChange: (busy: Busy[]) => void) {
  return followBusy([where('techId', '==', techId)], onChange);
}

/** Everyone's busy times that end between now and `until`, live. For "Available today". */
export function subscribeToAllBusy(until: Date, onChange: (busy: Busy[]) => void) {
  return followBusy([where('end', '>', new Date()), where('end', '<', until)], onChange);
}

/** Null if there isn't one, or you can't see it yet. */
export async function fetchDetails(id: string): Promise<Details | null> {
  const snap = await getDocFromServer(detailsRef(id));
  return snap.exists() ? { address: snap.data().address, payment: snap.data().payment } : null;
}

/** What the artist typed last time, to start from. */
export async function fetchSavedDetails(uid: string): Promise<Details> {
  const data = (await getDocFromServer(settingsRef(uid))).data();
  return { address: data?.address ?? '', payment: data?.payment ?? '' };
}

// ---- Customers ----

/** Sends a request and returns its ID. Nothing is blocked until the artist accepts. */
export async function requestBooking(request: BookingRequest): Promise<string> {
  const { techId, clientId, dateTime, appointmentType, note, altTimeRequest, tier, startingPrice, removalPrice, inspo } = request;
  const mine = await getDocsFromServer(query(collection(db, 'appointments'), where('clientId', '==', clientId)));
  const already = mine.docs
    .filter((d) => d.data().dateTime?.toDate)
    .map((d) => toAppointment(d.id, d.data()))
    .some(
      (a) =>
        a.techId === techId &&
        a.dateTime.getTime() === dateTime.getTime() &&
        isOpen(a)
    );
  if (already) throw new BookingError('You already asked for this time. It’s in your bookings.');

  const ref = doc(collection(db, 'appointments'));
  await setDoc(ref, {
    techId,
    clientId,
    dateTime: Timestamp.fromDate(dateTime),
    note: note.trim(),
    status: 'pending',
    appointmentType,
    // The name and price are saved too, so later edits to the tier don't change this booking.
    ...(tier ? { pricingTier: tier.key, tierName: tier.name, tierPrice: tier.price } : {}),
    ...(startingPrice ? { startingPrice } : {}),
    ...(altTimeRequest?.trim() ? { altTimeRequest: altTimeRequest.trim() } : {}),
    ...(removalPrice !== undefined ? { addOns: ['removal'], removalPrice } : {}),
    ...(inspo?.length ? { inspo } : {}),
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

/** The customer says yes to the artist's suggested change. Its time is already held for them. */
export async function acceptOffer(appt: Appointment) {
  await runTransaction(db, async (tx) => {
    const current = await readAppointment(tx, appt.id);
    const offer = current.offer;
    if (current.status === 'expired') throw new BookingError('This ran out of time. You can send a new request.');
    if (current.status !== 'countered' || !offer) throw new BookingError(CHANGED);
    // They have to agree to what's on their screen, not to something newer.
    if (offer.sentAt.getTime() !== appt.offer?.sentAt.getTime()) throw new BookingError(CHANGED);
    tx.update(appointmentRef(appt.id), {
      status: 'confirmed',
      dateTime: Timestamp.fromDate(offer.dateTime),
      duration: offer.duration,
      appointmentType: offer.appointmentType,
      tierName: offer.tierName,
      price: offer.price,
    });
    tx.update(busyRef(appt.id), { heldAt: deleteField() });
  });
}

// ---- Artists ----

/** Accepts a request, blocks the time, and tells anyone else who asked for a start time inside it. */
export async function acceptRequest(appt: Appointment, duration: number, details: Details) {
  const time = { start: appt.dateTime, end: endOf(appt.dateTime, duration) };
  await claimTime(appt, time, details, (tx) => tx.update(appointmentRef(appt.id), { status: 'confirmed', duration }));
  // It's booked either way. If this part fails, functions/ does it, and those requests can't be accepted anyway.
  await declineOthers(appt, time).catch((error) => console.warn('Telling the others:', error));
}

async function declineOthers(appt: Appointment, time: { start: Date; end: Date }) {
  const asked = await getDocsFromServer(
    query(collection(db, 'appointments'), where('techId', '==', appt.techId), where('status', '==', 'pending'))
  );
  const others = asked.docs.filter((d) => {
    const at = d.data().dateTime.toDate();
    return d.id !== appt.id && at >= time.start && at < time.end;
  });
  // The rules refuse any that were answered or taken back in the meantime, which is fine.
  await Promise.allSettled(
    others.map((d) => updateDoc(d.ref, { status: 'declined', closedBy: 'tech', closeReason: TAKEN_REASON }))
  );
}

/** Suggests a change instead of accepting. The time is held while the customer decides. */
export async function suggestChange(appt: Appointment, offer: Omit<Offer, 'sentAt'>, details: Details) {
  const time = { start: offer.dateTime, end: endOf(offer.dateTime, offer.duration) };
  await claimTime(appt, time, details, (tx) => {
    tx.update(appointmentRef(appt.id), {
      status: 'countered',
      offer: { ...offer, dateTime: Timestamp.fromDate(offer.dateTime), sentAt: serverTimestamp() },
    });
  }, true);
}

/**
 * Blocks a time for a booking, refusing if it runs into another one.
 *
 * A transaction can't include a search, so two phones signed in as the same artist could both find
 * the time free. `bookingChanges` in the artist's settings goes up by one each time, and the
 * transaction starts over if it moved after the search.
 */
async function claimTime(
  appt: Appointment,
  time: { start: Date; end: Date },
  details: Details,
  write: (tx: Transaction) => void,
  hold = false
) {
  const settings = settingsRef(appt.techId);
  for (let attempt = 0; attempt < 4; attempt++) {
    const changes = (await getDocFromServer(settings)).data()?.bookingChanges ?? 0;
    const busy = await getDocsFromServer(query(collection(db, 'busy'), where('techId', '==', appt.techId)));
    const clashes = busy.docs.map((d) => toBusy(d.id, d.data())).filter((b) => b.id !== appt.id && overlaps(b, time));
    const blocking = clashes.find((b) => isBlocking(b));
    if (blocking) {
      throw new BookingError(
        blocking.heldAt
          ? 'You’re holding this time for someone you suggested a change to. Wait for their answer, or take it back in Bookings.'
          : 'This runs into another booking. Try a shorter length or a different time.'
      );
    }

    const done = await runTransaction(db, async (tx) => {
      const current = await tx.get(settings);
      if ((current.data()?.bookingChanges ?? 0) !== changes) return false;
      if ((await readAppointment(tx, appt.id)).status !== 'pending') throw new BookingError(CHANGED);
      const expired = [];
      for (const clash of clashes) if ((await tx.get(busyRef(clash.id))).exists()) expired.push(clash.id);

      write(tx);
      tx.set(busyRef(appt.id), {
        techId: appt.techId,
        start: Timestamp.fromDate(time.start),
        end: Timestamp.fromDate(time.end),
        ...(hold ? { heldAt: serverTimestamp() } : {}),
      });
      tx.set(detailsRef(appt.id), { techId: appt.techId, ...trimmed(details) });
      tx.set(settings, { ...trimmed(details), bookingChanges: changes + 1 }, { merge: true });
      // Holds that ran out. Closing them stops the customer from saying yes at the last second.
      for (const id of expired) {
        tx.update(appointmentRef(id), { status: 'expired' });
        tx.delete(busyRef(id));
      }
      return true;
    });
    if (done) return;
  }
  throw new BookingError(CHANGED);
}

const trimmed = ({ address, payment }: Details): Details => ({ address: address.trim(), payment: payment.trim() });

async function readAppointment(tx: Transaction, id: string): Promise<Appointment> {
  const snap = await tx.get(appointmentRef(id));
  if (!snap.exists()) throw new BookingError(CHANGED);
  return toAppointment(id, snap.data());
}

// ---- Both ----

/**
 * Ends a booking and frees its time: an artist saying no, or either person cancelling.
 * A confirmed booking within 24 hours needs a reason.
 */
export async function closeBooking(appt: Appointment, by: Side, reason = '') {
  await runTransaction(db, async (tx) => {
    const current = await readAppointment(tx, appt.id);
    // The other person may have answered while this was open.
    if (current.status !== appt.status) throw new BookingError(CHANGED);
    if (current.status === 'confirmed' && needsCancelReason(current.dateTime) && !reason.trim()) {
      throw new BookingError('It’s less than 24 hours away, so please say why.');
    }
    const busy = await tx.get(busyRef(appt.id));
    tx.update(appointmentRef(appt.id), {
      status: by === 'tech' && current.status !== 'confirmed' ? 'declined' : 'cancelled',
      closedBy: by,
      closeReason: reason.trim(),
    });
    if (busy.exists()) tx.delete(busy.ref);
  });
}

/** After a block: ends everything open or coming up between two people. */
export async function closeOpenBookingsWith(me: string, who: string) {
  for (const by of ['client', 'tech'] as const) {
    const [mine, theirs] = by === 'client' ? ['clientId', 'techId'] : ['techId', 'clientId'];
    const found = await getDocsFromServer(query(collection(db, 'appointments'), where(mine, '==', me), where(theirs, '==', who)));
    const open = found.docs
      .map((d) => toAppointment(d.id, d.data()))
      .filter((a) => isOpen(a));
    // Within 24 hours a reason is required, and this one doesn't say they were blocked.
    for (const appt of open) await closeBooking(appt, by, appt.status === 'confirmed' ? 'No reason given.' : '');
  }
}

export async function markInCalendar(id: string, as: Side) {
  await updateDoc(appointmentRef(id), { [as === 'tech' ? 'techCalendarEventId' : 'clientCalendarEventId']: 'added' });
}

// ---- Describing ----

const withPrice = (label: string, price?: number) => (price ? `${label} ($${price})` : label);

/** What was picked, e.g. "Minimal ($40) · Gel removal ($15)". Empty string if nothing was picked. */
export function describeSelections(appt: Appointment): string {
  // With an agreed total, the original prices no longer add up to it.
  const agreed = appt.price !== undefined;
  const tierName = appt.tierName ?? (appt.pricingTier ? `Tier ${appt.pricingTier.slice(-1)}` : '');
  const parts: string[] = [];
  if (tierName) parts.push(withPrice(tierName, agreed ? undefined : appt.tierPrice));
  if (appt.addOns?.includes('removal') && appt.appointmentType !== REMOVAL_ONLY) parts.push(withPrice('Gel removal', agreed ? undefined : appt.removalPrice));
  return parts.join(' · ');
}

/** Everything they're getting, e.g. "Full Set · Minimal ($40)". */
export function describeService(appt: Appointment): string {
  return [appt.appointmentType, describeSelections(appt)].filter(Boolean).join(' · ');
}

/** The exact total, or null if there isn't one yet. */
export function totalPrice(appt: Appointment): number | null {
  if (appt.price !== undefined) return appt.price;
  if (appt.appointmentType === REMOVAL_ONLY && appt.removalPrice) return appt.removalPrice;
  if (!appt.tierPrice) return null;
  return appt.tierPrice + (appt.removalPrice ?? 0);
}

/** "$55 total", or as close as we can get. */
export function priceText(appt: Appointment): string {
  const total = totalPrice(appt);
  if (total !== null) return `$${total} total`;
  // An agreed change with no price replaces the starting price too.
  if (appt.price === undefined && appt.startingPrice) return `From $${appt.startingPrice + (appt.removalPrice ?? 0)}. Agree on the total in Messages.`;
  return NO_PRICE;
}

export const NO_PRICE = 'Price not set. Ask in Messages.';

export const byDateAsc = (a: Appointment, b: Appointment) => a.dateTime.getTime() - b.dateTime.getTime();
export const byDateDesc = (a: Appointment, b: Appointment) => b.dateTime.getTime() - a.dateTime.getTime();
