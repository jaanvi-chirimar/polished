/** What each notification says, and who gets it. No Firebase in here, so it's easy to test. */

const TIME_ZONE = 'America/New_York';

/** "Mon, Jan 5 at 2:30 PM" in Ithaca. */
export function when(date) {
  const day = date.toLocaleDateString('en-US', { timeZone: TIME_ZONE, weekday: 'short', month: 'short', day: 'numeric' });
  // Node puts a narrow space before PM, which some phones draw oddly.
  return `${day} at ${timeOf(date)}`;
}

function timeOf(date) {
  return date.toLocaleTimeString('en-US', { timeZone: TIME_ZONE, hour: 'numeric', minute: '2-digit' }).replace(/\s/g, ' ');
}

/**
 * The notification for a change to a booking, or null if there's nothing to say.
 * `names` has `client` and `tech`. Only the other person is told, never whoever made the change.
 */
export function bookingMessage(before, after, names) {
  if (!after) return null;
  const from = before?.status;
  const to = after.status;
  if (from === to) return null;
  const time = when(after.dateTime.toDate());
  const reason = after.closeReason ? ` “${after.closeReason}”` : '';
  const tell = (who, title, body) => ({ to: who === 'client' ? after.clientId : after.techId, title, body });

  if (!before && to === 'pending') {
    return tell('tech', 'New booking request', `${names.client} wants ${time}. You have 48 hours to answer.`);
  }
  if (to === 'confirmed') {
    return from === 'countered'
      ? tell('tech', 'You’re booked!', `${names.client} said yes to ${time}.`)
      : tell('client', 'You’re booked!', `${names.tech} accepted ${time}. Tap for the address and how to pay.`);
  }
  if (to === 'countered') {
    return tell('client', `${names.tech} suggested a change`, 'Take a look. It’s held for you for 24 hours.');
  }
  if (to === 'declined') {
    return tell('client', `${names.tech} can’t do ${time}`, `${reason.trim() || 'Try another time or artist.'}`);
  }
  if (to === 'cancelled') {
    const who = after.closedBy === 'tech' ? 'client' : 'tech';
    const name = after.closedBy === 'tech' ? names.tech : names.client;
    if (from === 'confirmed') return tell(who, 'Booking cancelled', `${name} cancelled ${time}.${reason}`);
    if (from === 'countered') return tell('tech', `${name} said no to your change`, 'That time is open again.');
    return tell('tech', 'Request taken back', `${name} no longer needs ${time}.`);
  }
  if (to === 'expired') {
    return from === 'countered'
      ? tell('client', 'The suggested change ran out', `It’s no longer held. You can ask ${names.tech} again.`)
      : tell('client', 'Your request ran out', `${names.tech} didn’t answer in time. Try another time or artist.`);
  }
  return null;
}

/** A nail artist application was sent (tell the admins) or answered (tell the applicant). Null for anything else. */
export function applicationMessage(before, after, adminIds) {
  if (!after || before?.status === after.status) return null;
  if (after.status === 'pending') {
    return { to: adminIds, title: 'New artist application', body: `${after.name} wants to join.`, url: '/admin' };
  }
  if (after.status === 'approved') {
    return { to: [after.uid], title: 'You’re approved!', body: 'Add your services, hours and prices to go live.', url: '/artist-setup' };
  }
  if (after.status === 'declined') {
    return { to: [after.uid], title: 'Your application needs a change', body: after.declineReason ?? '', url: '/apply' };
  }
  return null;
}

/** Reminders for a confirmed booking: `kind` is "day", "soon" or "review". */
export function reminderMessages(kind, booking, names) {
  const start = booking.dateTime.toDate();
  if (kind === 'review') {
    return [{ to: booking.clientId, title: `How were your nails?`, body: `Leave ${names.tech} a quick review.` }];
  }
  const title = kind === 'day' ? `Nails ${when(start)}` : `Nails at ${timeOf(start)}`;
  return [
    { to: booking.clientId, title, body: `With ${names.tech}. Tap for the address.` },
    { to: booking.techId, title, body: `With ${names.client}.` },
  ];
}
