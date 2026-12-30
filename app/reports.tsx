import BookingTerms from '@/components/BookingTerms';
import { BackHeader, Button, CenterMessage, Chip, ui } from '@/components/ui';
import { Polished } from '@/constants/theme';
import { useAuth } from '@/contexts/AuthContext';
import { db } from '@/firebase/config';
import { Appointment, describeSelections, fetchFlaggedBooking, NO_PRICE, priceText } from '@/lib/appointments';
import {
  ChatLine, deleteReview, fetchReportedChat, finishReport, Report, subscribeToNoShows, subscribeToReports, subscribeToSuspended,
  suspendPerson, unsuspendPerson,
} from '@/lib/safety';
import { getUserName } from '@/lib/utils';
import { router } from 'expo-router';
import { doc, getDoc } from 'firebase/firestore';
import React, { useEffect, useState } from 'react';
import { Alert, FlatList, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const TABS = ['New', 'Done', 'No-shows'] as const;
const FROM = { profile: 'their profile', chat: 'a chat', booking: 'a booking', review: 'a review they wrote' };

const run = (action: Promise<unknown>) =>
  action.catch((error) => {
    console.error('Reports error:', error);
    Alert.alert('That didn’t work', 'Please check your connection and try again.');
  });

function useName(uid: string) {
  const [name, setName] = useState('');
  useEffect(() => {
    let mounted = true;
    getUserName(uid).then((n) => { if (mounted) setName(n); });
    return () => { mounted = false; };
  }, [uid]);
  return name;
}

/** Admins only: reports to look at, and who gets marked as a no-show. */
export default function ReportsScreen() {
  const insets = useSafeAreaInsets();
  const { isAdmin } = useAuth();
  const [tab, setTab] = useState<(typeof TABS)[number]>('New');
  const [loaded, setLoaded] = useState<{ tab: string; reports: Report[]; failed?: boolean } | null>(null);
  const [noShows, setNoShows] = useState<Map<string, string[]>>(new Map());
  const [suspended, setSuspended] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!isAdmin || tab === 'No-shows') return;
    return subscribeToReports(
      tab === 'New' ? 'open' : 'done',
      (reports) => setLoaded({ tab, reports }),
      () => setLoaded({ tab, reports: [], failed: true })
    );
  }, [isAdmin, tab]);
  useEffect(() => (isAdmin ? subscribeToNoShows(setNoShows) : undefined), [isAdmin]);
  useEffect(() => (isAdmin ? subscribeToSuspended(setSuspended) : undefined), [isAdmin]);

  const current = loaded?.tab === tab ? loaded : null;
  const people = [...noShows].sort((a, b) => b[1].length - a[1].length);
  const list = { contentContainerStyle: { paddingBottom: insets.bottom + Polished.spacing.xxl }, showsVerticalScrollIndicator: false };

  return (
    <View style={[ui.screen, { paddingTop: insets.top + Polished.spacing.lg, paddingHorizontal: Polished.spacing.xl }]}>
      <BackHeader title="Reports" />
      {!isAdmin ? (
        <CenterMessage icon="lock-closed-outline" title="Admins only" />
      ) : (
        <>
          <View style={ui.chipRow}>
            {TABS.map((t) => <Chip key={t} label={t} selected={t === tab} onPress={() => setTab(t)} />)}
          </View>
          {tab === 'No-shows' ? (
            people.length === 0 ? (
              <CenterMessage icon="checkmark-circle-outline" title="No no-shows" />
            ) : (
              <FlatList
                {...list}
                data={people}
                keyExtractor={([uid]) => uid}
                renderItem={({ item: [uid, bookings] }) => <NoShowCard uid={uid} bookings={bookings} suspended={suspended.has(uid)} />}
              />
            )
          ) : !current ? (
            <CenterMessage loading />
          ) : current.failed ? (
            <CenterMessage icon="alert-circle-outline" title="Couldn’t load reports" subtitle="Check your connection and open this again." />
          ) : current.reports.length === 0 ? (
            <CenterMessage icon="checkmark-circle-outline" title={tab === 'New' ? 'Nothing to look at' : 'Nothing here yet'} />
          ) : (
            <FlatList
              {...list}
              data={current.reports}
              keyExtractor={(r) => r.id}
              renderItem={({ item }) => (
                <ReportCard report={item} open={tab === 'New'} noShows={noShows.get(item.about)?.length ?? 0} suspended={suspended.has(item.about)} />
              )}
            />
          )}
        </>
      )}
    </View>
  );
}

function ReportCard({ report, open, noShows, suspended }: { report: Report; open: boolean; noShows: number; suspended: boolean }) {
  const { user } = useAuth();
  const { about, by, from, refId, reason, details, createdAt } = report;
  const aboutName = useName(about);
  const byName = useName(by);
  const [chat, setChat] = useState<ChatLine[] | null>(null);
  const [review, setReview] = useState<string | null | undefined>(undefined);
  const [showBooking, setShowBooking] = useState(false);
  const aboutMe = about === user?.uid;

  useEffect(() => {
    if (from !== 'review') return;
    let mounted = true;
    getDoc(doc(db, 'reviews', refId))
      .then((snap) => { if (mounted) setReview(snap.exists() ? snap.data().comment || 'No comment, just stars.' : null); })
      .catch((error) => console.error('Review error:', error));
    return () => { mounted = false; };
  }, [from, refId]);

  const handleDeleteReview = () =>
    Alert.alert('Delete this review?', 'It can’t be brought back.', [
      { text: 'Go back', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => run(deleteReview(refId).then(() => setReview(null))) },
    ]);

  return (
    <View style={[ui.card, styles.card]}>
      <Text style={ui.subtitle}>{aboutName}</Text>
      <Text style={ui.caption}>
        {reason} · from {FROM[from]}
      </Text>
      <Text style={ui.muted}>
        Sent{aboutMe ? '' : ` by ${byName}`}
        {createdAt ? ` on ${createdAt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : ''}
        {noShows ? ` · ${noShows} no-show${noShows === 1 ? '' : 's'}` : ''}
      </Text>
      {details ? <Text style={ui.body}>“{details}”</Text> : null}

      {review !== undefined && <Text style={ui.body}>{review === null ? 'The review is gone.' : `The review: “${review}”`}</Text>}
      {chat?.map((line) => (
        <Text key={line.id} style={ui.body}>
          <Text style={{ fontWeight: '600' }}>{line.senderId === about ? aboutName : byName}: </Text>
          {line.text}
        </Text>
      ))}
      {chat?.length === 0 && <Text style={ui.muted}>No messages.</Text>}
      {showBooking && <FlaggedBooking id={refId} />}

      <View style={styles.buttons}>
        {from === 'chat' && !chat && <Button small variant="secondary" title="Read the chat" onPress={() => run(fetchReportedChat(refId).then(setChat))} />}
        {from === 'booking' && !showBooking && <Button small variant="secondary" title="See the booking" onPress={() => setShowBooking(true)} />}
        {from === 'profile' && <Button small variant="secondary" title="Open profile" onPress={() => router.push({ pathname: '/tech/[id]', params: { id: about } })} />}
        {review && !aboutMe && <Button small variant="dangerOutline" title="Delete review" onPress={handleDeleteReview} />}
        {!aboutMe && <SuspendButton uid={about} name={aboutName} suspended={suspended} />}
        {open && !aboutMe && user && <Button small title="Mark done" onPress={() => run(finishReport(report.id, user.uid))} />}
      </View>
      {aboutMe && <Text style={ui.muted}>This one is about you, so another admin has to handle it.</Text>}
    </View>
  );
}

const STATUS = {
  pending: 'Waiting for an answer', countered: 'Waiting for an answer to a suggested change', confirmed: 'Confirmed', declined: 'Declined', cancelled: 'Cancelled', expired: 'Ran out of time',
};

/** A booking someone reported or marked as a no-show. Admins can't open any other, or see the address. */
function FlaggedBooking({ id }: { id: string }) {
  const [booking, setBooking] = useState<Appointment | null | undefined>(undefined);
  useEffect(() => {
    let mounted = true;
    fetchFlaggedBooking(id)
      .then((b) => { if (mounted) setBooking(b); })
      .catch((error) => {
        console.error('Booking error:', error);
        if (mounted) setBooking(null);
      });
    return () => { mounted = false; };
  }, [id]);

  if (booking === undefined) return <Text style={ui.muted}>Loading the booking…</Text>;
  if (booking === null) return <Text style={ui.muted}>Couldn’t open this booking.</Text>;
  return <BookingInfo booking={booking} />;
}

function BookingInfo({ booking }: { booking: Appointment }) {
  const { clientId, techId, status, closedBy, closeReason, note, altTimeRequest, offer } = booking;
  const customer = useName(clientId);
  const artist = useName(techId);
  return (
    <View style={styles.booking}>
      <Text style={[ui.body, { fontWeight: '600' }]}>{customer} booked {artist}</Text>
      <Text style={ui.caption}>
        {STATUS[status]}
        {closedBy ? ` by ${closedBy === 'tech' ? artist : customer}` : ''}
        {closeReason ? `: “${closeReason}”` : ''}
      </Text>
      <BookingTerms
        dateTime={booking.dateTime}
        duration={booking.duration}
        service={[booking.appointmentType, describeSelections(booking)].filter(Boolean).join(' · ')}
        price={priceText(booking) === NO_PRICE ? 'No price set' : priceText(booking)}
      />
      {note ? <Text style={ui.body}>{customer}: “{note}”</Text> : null}
      {altTimeRequest ? <Text style={ui.body}>Other times that work: {altTimeRequest}</Text> : null}
      {offer?.message ? <Text style={ui.body}>{artist}: “{offer.message}”</Text> : null}
    </View>
  );
}

function NoShowCard({ uid, bookings, suspended }: { uid: string; bookings: string[]; suspended: boolean }) {
  const { user } = useAuth();
  const name = useName(uid);
  const [open, setOpen] = useState(false);
  const count = bookings.length;
  return (
    <View style={[ui.card, styles.card]}>
      <Text style={ui.subtitle}>{name}</Text>
      <Text style={ui.caption}>{count === 1 ? 'Marked once' : `Marked ${count} times`}</Text>
      {open && bookings.map((id) => <FlaggedBooking key={id} id={id} />)}
      <View style={styles.buttons}>
        <Button small variant="secondary" title={open ? 'Hide' : count === 1 ? 'See the booking' : 'See the bookings'} onPress={() => setOpen(!open)} />
        {uid !== user?.uid && <SuspendButton uid={uid} name={name} suspended={suspended} />}
      </View>
    </View>
  );
}

/** Suspending needs functions/ to be deployed to sign them out. The rules stop them from posting either way. */
function SuspendButton({ uid, name, suspended }: { uid: string; name: string; suspended: boolean }) {
  const { user } = useAuth();
  if (!user) return null;
  const suspend = () =>
    Alert.alert(`Suspend ${name}?`, 'They’re signed out and can’t use Polished. Their bookings are cancelled, and artists leave the list. You can undo it, but the bookings don’t come back.', [
      { text: 'Go back', style: 'cancel' },
      { text: 'Suspend', style: 'destructive', onPress: () => run(suspendPerson(uid, user.uid)) },
    ]);
  return suspended ? (
    <Button small variant="outline" title="Undo suspension" onPress={() => run(unsuspendPerson(uid))} />
  ) : (
    <Button small variant="dangerOutline" title="Suspend" onPress={suspend} />
  );
}

const styles = StyleSheet.create({
  card: { gap: Polished.spacing.sm, marginBottom: Polished.spacing.lg },
  booking: { gap: 4, paddingTop: Polished.spacing.md, borderTopWidth: 1, borderTopColor: Polished.colors.border },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: Polished.spacing.sm, marginTop: Polished.spacing.sm },
});
