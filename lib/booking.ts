/**
 * The rules of a booking: what state it's in, when it runs out, and which times are open.
 * No Firebase in here, so it's easy to test. firestore.rules enforces the same limits.
 */
import { APPOINTMENT_MINUTES, ithacaTime, slotsOn, type Availability, type Day } from '@/lib/time';

const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;

/** An artist has this long to answer a request. */
const REQUEST_HOURS = 48;
/** A suggested change keeps its time blocked for the customer this long. */
const HOLD_HOURS = 24;
/** Cancelling this close to the appointment needs a reason. */
const LATE_CANCEL_HOURS = 24;
/** Why everyone else's request closes when the artist picks one. functions/jobs.js has its own copy. */
export const TAKEN_REASON = 'Someone else got this time.';

/** How long an artist can say it takes, for one booking or as their usual length. The rules allow 15–480 minutes. */
export const DURATIONS = [30, 45, 60, 75, 90, 120, 150, 180, 240];

/** Which side of a booking someone is on: the customer or the artist. */
export type Side = 'client' | 'tech';

export type BookingStatus = 'pending' | 'countered' | 'confirmed' | 'declined' | 'cancelled' | 'expired';

/** The artist's suggested change. Everything in it replaces what the customer asked for. */
export type Offer = {
  dateTime: Date;
  duration: number;
  appointmentType: string;
  /** Empty if the artist doesn't use tiers. */
  tierName: string;
  /** The total. Null if the artist didn't give one. */
  price: number | null;
  message: string;
  sentAt: Date;
};

type BookingTimes = { status: BookingStatus; dateTime: Date; createdAt: Date | null; offer?: Offer };

/** When an unanswered request or suggestion runs out. Null if it's not waiting on anyone. */
export function expiresAt(b: BookingTimes): Date | null {
  if (b.status === 'pending') {
    const limit = b.createdAt ? b.createdAt.getTime() + REQUEST_HOURS * HOUR : Infinity;
    return new Date(Math.min(limit, b.dateTime.getTime()));
  }
  if (b.status === 'countered' && b.offer) {
    return new Date(Math.min(b.offer.sentAt.getTime() + HOLD_HOURS * HOUR, b.offer.dateTime.getTime()));
  }
  return null;
}

/** The status to show. A request nobody answered in time still says "pending" in the database. */
export function currentStatus(b: BookingTimes, now = new Date()): BookingStatus {
  const end = expiresAt(b);
  return end && end <= now ? 'expired' : b.status;
}

/** Booked, and hasn't started yet. */
export function isUpcoming(b: BookingTimes, now = new Date()): boolean {
  return b.status === 'confirmed' && b.dateTime > now;
}

/** Still waiting on an answer, or coming up. */
export function isOpen(b: BookingTimes, now = new Date()): boolean {
  return ['pending', 'countered'].includes(currentStatus(b, now)) || isUpcoming(b, now);
}

export function needsCancelReason(dateTime: Date, now = new Date()): boolean {
  return dateTime.getTime() - now.getTime() < LATE_CANCEL_HOURS * HOUR;
}

/** Time an artist can't be booked. `heldAt` is set while a customer decides on a suggested change. */
export type Busy = { id: string; techId: string; start: Date; end: Date; heldAt: Date | null };

export const endOf = (start: Date, minutes: number) => new Date(start.getTime() + minutes * MINUTE);

/** False once a hold has run out. */
export function isBlocking(busy: Busy, now = new Date()): boolean {
  return !busy.heldAt || (busy.heldAt.getTime() + HOLD_HOURS * HOUR > now.getTime() && busy.start > now);
}

/** Back-to-back bookings don't overlap. */
export function overlaps(a: { start: Date; end: Date }, b: { start: Date; end: Date }): boolean {
  return a.start < b.end && b.start < a.end;
}

/** Start times on `day` when the artist is working and their usual length doesn't run into anything already booked. */
export function openSlots(day: Day, availability: Availability | undefined, busy: Busy[], now = new Date()): string[] {
  const minutes = availability?.appointmentMinutes ?? APPOINTMENT_MINUTES;
  const blocking = busy.filter((b) => isBlocking(b, now));
  return slotsOn(day, availability, now).filter((slot) => {
    const start = ithacaTime(day, slot);
    return !blocking.some((b) => overlaps(b, { start, end: endOf(start, minutes) }));
  });
}

/** "45 min", "1 hr", "1 hr 30 min" */
export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h ? `${h} hr` : '', m ? `${m} min` : ''].filter(Boolean).join(' ');
}
