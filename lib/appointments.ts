import { db } from '@/firebase/config';
import type { NailTechProfile, PricingTierKey } from '@/contexts/AuthContext';
import { getUserName } from '@/lib/utils';
import { collection, onSnapshot, query, where } from 'firebase/firestore';

type AppointmentStatus = 'pending' | 'confirmed' | 'declined';

export type Appointment = {
  id: string;
  clientId: string;
  techId: string;
  dateTime: Date;
  status: AppointmentStatus;
  appointmentType?: string;
  /** The tier the client picked. Older bookings have the key but no saved name or price. */
  pricingTier?: PricingTierKey;
  tierName?: string;
  tierPrice?: number;
  addOns?: string[];
  removalPrice?: number;
  note?: string;
  altTimeRequest?: string;
  clientCalendarEventId?: string;
  techCalendarEventId?: string;
  /** The other person's name: the tech's for a client, the client's for a tech. */
  otherName: string;
};

/**
 * Live list of the user's appointments, either as the client or as the tech,
 * with the other person's name filled in. Returns the unsubscribe function.
 */
export function subscribeToAppointments(
  as: 'client' | 'tech',
  uid: string,
  onChange: (appointments: Appointment[]) => void,
  onError?: (error: Error) => void
) {
  const field = as === 'client' ? 'clientId' : 'techId';
  let latest = 0;

  return onSnapshot(
    query(collection(db, 'appointments'), where(field, '==', uid)),
    async (snapshot) => {
      const run = ++latest;
      const appointments = await Promise.all(
        snapshot.docs
          .filter((d) => d.data().dateTime?.toDate)
          .map(async (d) => {
            const data = d.data();
            const otherId = as === 'client' ? data.techId : data.clientId;
            return {
              id: d.id,
              clientId: data.clientId,
              techId: data.techId,
              dateTime: data.dateTime.toDate(),
              status: data.status || 'pending',
              appointmentType: data.appointmentType,
              pricingTier: data.pricingTier,
              tierName: data.tierName,
              tierPrice: data.tierPrice,
              addOns: data.addOns,
              removalPrice: data.removalPrice,
              note: data.note,
              altTimeRequest: data.altTimeRequest,
              clientCalendarEventId: data.clientCalendarEventId,
              techCalendarEventId: data.techCalendarEventId,
              otherName: await getUserName(otherId, as === 'client' ? 'Tech' : 'Client'),
            } as Appointment;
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

const withPrice = (label: string, price?: number) => (price ? `${label} ($${price})` : label);

/**
 * What the client picked, e.g. "Minimal ($40) · Gel removal ($15)". Empty string if nothing was picked.
 * Pass the tech's own profile to fill in tier names on older bookings.
 */
export function describeSelections(appt: Appointment, techProfile?: NailTechProfile): string {
  const tier = appt.pricingTier ? techProfile?.pricingTiers?.[appt.pricingTier] : undefined;
  const tierName = appt.tierName || tier?.name || (appt.pricingTier ? `Tier ${appt.pricingTier.slice(-1)}` : '');
  const parts: string[] = [];
  if (tierName) parts.push(withPrice(tierName, appt.tierPrice ?? tier?.price));
  if (appt.addOns?.includes('removal')) parts.push(withPrice('Gel removal', appt.removalPrice));
  return parts.join(' · ');
}

export const byDateAsc = (a: Appointment, b: Appointment) => a.dateTime.getTime() - b.dateTime.getTime();
export const byDateDesc = (a: Appointment, b: Appointment) => b.dateTime.getTime() - a.dateTime.getTime();
