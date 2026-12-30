/** How a booking's status reads to each person. */
import type { Appointment } from '@/lib/appointments';
import { TAKEN_REASON, currentStatus, expiresAt, isUpcoming, type Side } from '@/lib/booking';
import { formatDateTime } from '@/lib/utils';

export type StatusText = {
  title: string;
  /** What happens next, or why it ended. */
  text?: string;
  tone: 'action' | 'good' | 'muted';
};

export function statusText(appt: Appointment, as: Side, now: Date): StatusText {
  const name = appt.otherName;
  const mine = appt.closedBy === as;
  const reason = appt.closeReason ? `“${appt.closeReason}”` : undefined;
  const deadline = expiresAt(appt);
  const until = deadline ? formatDateTime(deadline) : '';

  switch (currentStatus(appt, now)) {
    case 'pending':
      return as === 'client'
        ? { title: `Waiting for ${name}`, text: `They have until ${until} to answer.`, tone: 'muted' }
        : { title: 'New request', text: `Answer by ${until}.`, tone: 'action' };
    case 'countered':
      return as === 'client'
        ? { title: `${name} suggested a change`, text: `It’s held for you until ${until}.`, tone: 'action' }
        : { title: `Waiting for ${name}`, text: `This time is held for them until ${until}.`, tone: 'muted' };
    case 'confirmed':
      return isUpcoming(appt, now) ? { title: 'Booked', tone: 'good' } : { title: 'Done', tone: 'muted' };
    case 'declined':
      // Only artists decline.
      if (as === 'tech' && appt.closeReason === TAKEN_REASON) return { title: 'You booked someone else for this time', tone: 'muted' };
      return { title: as === 'tech' ? 'You said no' : `${name} can’t do this time`, text: reason, tone: 'muted' };
    case 'cancelled':
      // The length is only set once a booking is confirmed.
      if (appt.duration) return { title: mine ? 'You cancelled' : `${name} cancelled`, text: reason, tone: 'muted' };
      if (appt.offer) return { title: mine ? 'You said no to the change' : `${name} said no to your change`, tone: 'muted' };
      return { title: mine ? 'You took this back' : `${name} took this back`, tone: 'muted' };
    case 'expired':
      return { title: 'Ran out of time', text: 'Nobody answered in time.', tone: 'muted' };
  }
}
