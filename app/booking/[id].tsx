import BookingTerms from '@/components/BookingTerms';
import FormScroll from '@/components/FormScroll';
import PhotoRow from '@/components/PhotoRow';
import SafetyMenu from '@/components/SafetyMenu';
import { Button, CenterMessage, Input, Screen, Stars, ui } from '@/components/ui';
import { REMOVAL_ONLY } from '@/constants/nailTechOptions';
import { Polished } from '@/constants/theme';
import { useAuth } from '@/contexts/AuthContext';
import {
  acceptOffer, Appointment, closeBooking, describeService, Details, fetchDetails, markInCalendar,
  NO_PRICE, priceText, subscribeToAppointment,
} from '@/lib/appointments';
import { currentStatus, isUpcoming, needsCancelReason, Side } from '@/lib/booking';
import { statusText } from '@/lib/bookingText';
import { addAppointmentToCalendar } from '@/lib/calendar';
import { getThreadId } from '@/lib/chat';
import { checkWords } from '@/lib/checkWords';
import { Review, sendReview, subscribeToReview } from '@/lib/reviews';
import { markNoShow, subscribeToMyNoShow, undoNoShow } from '@/lib/safety';
import { showError } from '@/lib/showError';
import { useNow } from '@/lib/useNow';
import { buildFullName, DELETED_ACCOUNT } from '@/lib/utils';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

const failed = (error: unknown) => showError('Booking', error);

/** One booking: where it stands, and what you can do about it. Notifications open this. */
export default function BookingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const uid = user?.uid;
  const [appt, setAppt] = useState<Appointment | null | undefined>(undefined);

  useEffect(() => {
    if (!uid || !id) return;
    return subscribeToAppointment(id, uid, setAppt);
  }, [id, uid]);

  return (
    <Screen
      title="Booking"
      right={appt && uid && appt.otherName !== DELETED_ACCOUNT ? <SafetyMenu who={appt.techId === uid ? appt.clientId : appt.techId} name={appt.otherName} from="booking" refId={appt.id} /> : null}
    >
      {appt === undefined || !uid ? (
        <CenterMessage loading />
      ) : appt === null ? (
        <CenterMessage icon="calendar-outline" title="Couldn’t open this booking" subtitle="Please check your connection and try again." />
      ) : (
        <BookingDetails appt={appt} as={appt.techId === uid ? 'tech' : 'client'} uid={uid} />
      )}
    </Screen>
  );
}

function BookingDetails({ appt, as, uid }: { appt: Appointment; as: Side; uid: string }) {
  const now = useNow();
  const status = currentStatus(appt, now);
  const { title, text, tone } = statusText(appt, as, now);
  const [accepting, setAccepting] = useState(false);
  const [closing, setClosing] = useState(false);

  const upcoming = isUpcoming(appt, now);
  const answering = as === 'tech' && status === 'pending';
  const offered = status === 'countered' ? appt.offer : undefined;

  const handleAcceptOffer = async () => {
    setAccepting(true);
    try {
      await acceptOffer(appt);
    } catch (error) {
      failed(error);
    } finally {
      setAccepting(false);
    }
  };

  const closeLabel = upcoming
    ? 'Cancel booking'
    : answering
      ? 'Say no'
      : status === 'pending'
        ? 'Take back request'
        : status === 'countered'
          ? as === 'tech' ? 'Take back suggestion' : 'Say no'
          : null;
  const gone = appt.otherName === DELETED_ACCOUNT;

  return (
    <FormScroll contentContainerStyle={ui.scrollEnd}>
      <Text style={[ui.subtitle, { color: tone === 'good' ? Polished.colors.success : tone === 'action' ? Polished.colors.primary : Polished.colors.text }]}>
        {title}
      </Text>
      {text ? <Text style={[ui.body, { marginTop: 4 }]}>{text}</Text> : null}

      {offered && (
        <View style={[ui.card, styles.gap, styles.highlight]}>
          <Text style={ui.label}>{as === 'client' ? 'The suggestion' : 'What you suggested'}</Text>
          <BookingTerms
            dateTime={offered.dateTime}
            duration={offered.duration}
            service={[offered.appointmentType, offered.tierName, appt.addOns?.includes('removal') && offered.appointmentType !== REMOVAL_ONLY && 'Gel removal'].filter(Boolean).join(' · ')}
            price={offered.price === null ? NO_PRICE : `$${offered.price} total`}
          />
          {offered.message ? <Text style={[ui.body, styles.quote]}>“{offered.message}”</Text> : null}
        </View>
      )}

      <View style={[ui.card, styles.gap]}>
        <Text style={ui.label}>{offered ? (as === 'client' ? 'What you asked for' : 'What they asked for') : `With ${appt.otherName}`}</Text>
        <BookingTerms
          dateTime={appt.dateTime}
          duration={appt.duration}
          service={describeService(appt)}
          price={priceText(appt)}
        />
        {appt.note ? <Text style={[ui.body, styles.quote]}>“{appt.note}”</Text> : null}
        {appt.altTimeRequest ? <Text style={[ui.caption, styles.quote]}>Other times that work: {appt.altTimeRequest}</Text> : null}
        {appt.inspo?.length ? <PhotoRow photos={appt.inspo} style={{ marginTop: Polished.spacing.md }} /> : null}
      </View>

      {status === 'confirmed' && <WhereAndHowToPay appt={appt} as={as} upcoming={upcoming} />}
      {status === 'confirmed' && !upcoming && as === 'client' && !gone && <YourReview appt={appt} />}

      <View style={[styles.gap, { gap: Polished.spacing.md }]}>
        {answering && !closing && (
          <>
            <Button title="Accept" onPress={() => router.push({ pathname: '/respond/[id]', params: { id: appt.id, mode: 'accept' } })} />
            <Button
              variant="outline"
              title="Suggest a change"
              onPress={() => router.push({ pathname: '/respond/[id]', params: { id: appt.id, mode: 'suggest' } })}
            />
          </>
        )}
        {offered && as === 'client' && !closing && <Button title="Say yes" loading={accepting} onPress={handleAcceptOffer} />}
        {!gone && (
          <Button
            variant="outline"
            icon="chatbubble-outline"
            title={`Message ${appt.otherName}`}
            onPress={() => router.push(`/(tabs)/inbox/chat/${getThreadId(appt.clientId, appt.techId)}`)}
          />
        )}
        {closeLabel &&
          (closing ? (
            <CloseForm appt={appt} as={as} label={closeLabel} askWhy={upcoming || answering} onDone={() => setClosing(false)} />
          ) : (
            <Button variant="dangerOutline" title={closeLabel} onPress={() => setClosing(true)} />
          ))}
      </View>
      {status === 'confirmed' && !upcoming && !gone && <NoShow appt={appt} as={as} uid={uid} />}
    </FormScroll>
  );
}

/** Marking that the other person never came. Only the admins and whoever marked it can see it. */
function NoShow({ appt, as, uid }: { appt: Appointment; as: Side; uid: string }) {
  const [marked, setMarked] = useState<boolean | null>(null);
  useEffect(() => subscribeToMyNoShow(appt.id, uid, setMarked), [appt.id, uid]);
  if (marked === null) return null;

  const mark = () => markNoShow(appt.id, uid, as === 'tech' ? appt.clientId : appt.techId).catch(failed);
  const confirm = () =>
    Alert.alert(`${appt.otherName} didn’t show up?`, `Only the Polished team sees this, and they’ll be able to see this booking. We don’t tell ${appt.otherName}.`, [
      { text: 'Go back', style: 'cancel' },
      { text: 'Yes', onPress: () => { mark(); } },
    ]);

  return (
    <View style={[styles.gap, { alignItems: 'center' }]}>
      {marked && <Text style={[ui.muted, { textAlign: 'center' }]}>You marked {appt.otherName} as a no-show. Only the Polished team sees this.</Text>}
      <TouchableOpacity
        onPress={marked ? () => { undoNoShow(appt.id, uid).catch(failed); } : confirm}
        hitSlop={10}
        style={{ paddingVertical: Polished.spacing.sm }}
      >
        <Text style={[ui.caption, ui.link]}>
          {marked ? 'Undo' : `${appt.otherName} didn’t show up`}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

/** Confirming a no or a cancellation. Asks why, and requires it within 24 hours of a confirmed booking. */
function CloseForm({ appt, as, label, askWhy, onDone }: { appt: Appointment; as: Side; label: string; askWhy: boolean; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const late = appt.status === 'confirmed' && needsCancelReason(appt.dateTime);

  const handleClose = async () => {
    if (!checkWords([reason])) return;
    setSaving(true);
    try {
      await closeBooking(appt, as, reason);
      onDone();
    } catch (error) {
      failed(error);
      setSaving(false);
    }
  };

  return (
    <View style={ui.card}>
      <Text style={ui.label}>{label}?</Text>
      {late && <Text style={[ui.caption, { marginBottom: Polished.spacing.md }]}>It’s less than 24 hours away, so please tell {appt.otherName} why.</Text>}
      {askWhy && (
        <Input
          placeholder={late ? 'Reason' : 'Reason (optional)'}
          value={reason}
          onChangeText={setReason}
          maxLength={500}
          multiline
        />
      )}
      <View style={ui.row}>
        <Button variant="secondary" title="Go back" onPress={onDone} style={{ flex: 1 }} />
        <Button variant="danger" title="Yes" loading={saving} disabled={late && !reason.trim()} onPress={handleClose} style={{ flex: 1 }} />
      </View>
    </View>
  );
}

function WhereAndHowToPay({ appt, as, upcoming }: { appt: Appointment; as: Side; upcoming: boolean }) {
  const { userProfile } = useAuth();
  const [details, setDetails] = useState<Details | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let mounted = true;
    fetchDetails(appt.id)
      .then((d) => { if (mounted) setDetails(d); })
      .catch((error) => {
        console.error('Address error:', error);
        if (mounted) setFailed(true);
      });
    return () => { mounted = false; };
  }, [appt.id]);

  const inCalendar = !!(as === 'tech' ? appt.techCalendarEventId : appt.clientCalendarEventId);
  const handleCalendar = async () => {
    const me = buildFullName(userProfile?.firstName, userProfile?.lastName, as === 'tech' ? 'Nail Tech' : 'Client');
    const [techName, clientName] = as === 'tech' ? [me, appt.otherName] : [appt.otherName, me];
    if (await addAppointmentToCalendar(appt, techName, clientName, details?.address)) {
      markInCalendar(appt.id, as).catch((error) => console.error('Save calendar status error:', error));
    }
  };

  return (
    <>
      {details && (
        <View style={[ui.card, styles.gap]}>
          <Text style={ui.label}>Address</Text>
          <Text style={ui.body} selectable>{details.address}</Text>
          {details.payment ? (
            <>
              <Text style={[ui.label, ui.spaced]}>How to pay</Text>
              <Text style={ui.body} selectable>{details.payment}</Text>
              <Text style={ui.muted}>{as === 'client' ? `You pay ${appt.otherName} directly.` : 'They pay you directly.'}</Text>
            </>
          ) : null}
        </View>
      )}
      {failed && <Text style={[ui.body, styles.gap]}>Couldn’t load the address. Check your connection and open this booking again.</Text>}
      {upcoming &&
        (inCalendar ? (
          <View style={[ui.row, styles.gap, { gap: 4 }]}>
            <Ionicons name="checkmark-circle" size={16} color={Polished.colors.success} />
            <Text style={[ui.caption, { color: Polished.colors.success, fontWeight: '600' }]}>In your calendar</Text>
          </View>
        ) : (
          <Button variant="outline" icon="calendar-outline" title="Add to calendar" onPress={handleCalendar} style={styles.gap} />
        ))}
    </>
  );
}

/** Rating the artist afterwards, or the review they already left. */
function YourReview({ appt }: { appt: Appointment }) {
  const [saved, setSaved] = useState<Pick<Review, 'rating' | 'comment'> | null | undefined>(undefined);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => subscribeToReview(appt.id, setSaved), [appt.id]);

  const handleSend = async () => {
    if (!checkWords([comment], { isPublic: true })) return;
    setSending(true);
    try {
      await sendReview(appt, rating, comment);
    } catch (error) {
      failed(error);
    } finally {
      setSending(false);
    }
  };

  if (saved === undefined) return null;
  return (
    <View style={[ui.card, styles.gap]}>
      <Text style={ui.label}>{saved ? 'Your review' : `How was ${appt.otherName}?`}</Text>
      <Stars rating={saved?.rating ?? rating} size={saved ? 18 : 32} onChange={saved ? undefined : setRating} />
      {saved ? (
        saved.comment ? <Text style={[ui.body, { marginTop: Polished.spacing.sm }]}>{saved.comment}</Text> : null
      ) : (
        <>
          <Input
            style={{ marginTop: Polished.spacing.lg }}
            placeholder="Add a comment (optional)"
            value={comment}
            onChangeText={setComment}
            maxLength={1000}
            multiline
          />
          <Button title="Send review" loading={sending} onPress={handleSend} />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { marginTop: Polished.spacing.lg },
  highlight: { borderColor: Polished.colors.primary, borderWidth: 1.5 },
  quote: { marginTop: Polished.spacing.md, fontStyle: 'italic' },
});
