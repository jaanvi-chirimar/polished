import PhotoRow from '@/components/PhotoRow';
import SafetyMenu from '@/components/SafetyMenu';
import { BackHeader, Button, CenterMessage, Stars, ui } from '@/components/ui';
import { REMOVAL_ONLY } from '@/constants/nailTechOptions';
import { Polished } from '@/constants/theme';
import { useAuth } from '@/contexts/AuthContext';
import { db } from '@/firebase/config';
import {
  acceptOffer, Appointment, BookingError, closeBooking, describeSelections, Details, fetchDetails, markInCalendar,
  NO_PRICE, priceText, subscribeToAppointment,
} from '@/lib/appointments';
import { currentStatus, formatDuration, needsCancelReason } from '@/lib/booking';
import { statusText } from '@/lib/bookingText';
import { addAppointmentToCalendar } from '@/lib/calendar';
import { checkWords } from '@/lib/checkWords';
import { markNoShow, subscribeToMyNoShow, undoNoShow } from '@/lib/safety';
import { useNow } from '@/lib/useNow';
import { buildFullName, DELETED_ACCOUNT, formatDateTime, getThreadId } from '@/lib/utils';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import React, { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const showError = (error: unknown) => {
  if (error instanceof BookingError) return Alert.alert('That didn’t work', error.message);
  console.error('Booking error:', error);
  Alert.alert('That didn’t work', 'Please check your connection and try again.');
};

/** One booking: where it stands, and what you can do about it. Notifications open this. */
export default function BookingScreen() {
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const uid = user?.uid;
  const [appt, setAppt] = useState<Appointment | null | undefined>(undefined);

  useEffect(() => {
    if (!uid || !id) return;
    return subscribeToAppointment(id, uid, setAppt);
  }, [id, uid]);

  return (
    <View style={[ui.screen, styles.page, { paddingTop: insets.top + Polished.spacing.lg }]}>
      <BackHeader
        title="Booking"
        right={appt && uid && appt.otherName !== DELETED_ACCOUNT ? <SafetyMenu who={appt.techId === uid ? appt.clientId : appt.techId} name={appt.otherName} from="booking" refId={appt.id} /> : null}
      />
      {appt === undefined || !uid ? (
        <CenterMessage loading />
      ) : appt === null ? (
        <CenterMessage icon="calendar-outline" title="Couldn’t open this booking" subtitle="Please check your connection and try again." />
      ) : (
        <BookingDetails appt={appt} as={appt.techId === uid ? 'tech' : 'client'} uid={uid} />
      )}
    </View>
  );
}

function BookingDetails({ appt, as, uid }: { appt: Appointment; as: 'client' | 'tech'; uid: string }) {
  const now = useNow();
  const status = currentStatus(appt, now);
  const { title, text, tone } = statusText(appt, as, now);
  const [accepting, setAccepting] = useState(false);
  const [closing, setClosing] = useState(false);

  const upcoming = status === 'confirmed' && appt.dateTime > now;
  const answering = as === 'tech' && status === 'pending';
  const offered = status === 'countered' ? appt.offer : undefined;

  const handleAcceptOffer = async () => {
    setAccepting(true);
    try {
      await acceptOffer(appt);
    } catch (error) {
      showError(error);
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
    <ScrollView contentContainerStyle={styles.content} automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <Text style={[ui.subtitle, { color: tone === 'good' ? Polished.colors.success : tone === 'action' ? Polished.colors.primary : Polished.colors.text }]}>
        {title}
      </Text>
      {text ? <Text style={[ui.body, { marginTop: 4 }]}>{text}</Text> : null}

      {offered && (
        <View style={[ui.card, styles.gap, styles.highlight]}>
          <Text style={ui.label}>{as === 'client' ? 'The suggestion' : 'What you suggested'}</Text>
          <Terms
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
        <Terms
          dateTime={appt.dateTime}
          duration={appt.duration}
          service={[appt.appointmentType, describeSelections(appt)].filter(Boolean).join(' · ')}
          price={priceText(appt)}
        />
        {appt.note ? <Text style={[ui.body, styles.quote]}>“{appt.note}”</Text> : null}
        {appt.altTimeRequest ? <Text style={[ui.caption, styles.quote]}>Other times that work: {appt.altTimeRequest}</Text> : null}
        {appt.inspo?.length ? <PhotoRow photos={appt.inspo} /> : null}
      </View>

      {status === 'confirmed' && <WhereAndHowToPay appt={appt} as={as} upcoming={upcoming} />}
      {status === 'confirmed' && !upcoming && as === 'client' && !gone && <Review appt={appt} uid={uid} />}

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
    </ScrollView>
  );
}

/** Marking that the other person never came. Only the admins and whoever marked it can see it. */
function NoShow({ appt, as, uid }: { appt: Appointment; as: 'client' | 'tech'; uid: string }) {
  const [marked, setMarked] = useState<boolean | null>(null);
  useEffect(() => subscribeToMyNoShow(appt.id, uid, setMarked), [appt.id, uid]);
  if (marked === null) return null;

  const mark = () => markNoShow(appt.id, uid, as === 'tech' ? appt.clientId : appt.techId).catch(showError);
  const confirm = () =>
    Alert.alert(`${appt.otherName} didn’t show up?`, 'Only the Polished team sees this. We don’t tell them.', [
      { text: 'Go back', style: 'cancel' },
      { text: 'Yes', onPress: () => { mark(); } },
    ]);

  return (
    <View style={[styles.gap, { alignItems: 'center' }]}>
      {marked && <Text style={[ui.muted, { textAlign: 'center' }]}>You marked {appt.otherName} as a no-show. Only the Polished team sees this.</Text>}
      <TouchableOpacity
        onPress={marked ? () => { undoNoShow(appt.id, uid).catch(showError); } : confirm}
        hitSlop={10}
        style={{ paddingVertical: Polished.spacing.sm }}
      >
        <Text style={[ui.caption, { color: Polished.colors.primaryDark, fontWeight: '600' }]}>
          {marked ? 'Undo' : `${appt.otherName} didn’t show up`}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

function Terms({ dateTime, duration, service, price }: { dateTime: Date; duration?: number; service: string; price: string }) {
  return (
    <View style={{ gap: 4 }}>
      <Line icon="calendar-outline" text={formatDateTime(dateTime)} />
      {duration ? <Line icon="time-outline" text={formatDuration(duration)} /> : null}
      {service ? <Line icon="sparkles-outline" text={service} /> : null}
      <Line icon="cash-outline" text={price} />
    </View>
  );
}

function Line({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  return (
    <View style={[ui.row, { alignItems: 'flex-start' }]}>
      <Ionicons name={icon} size={16} color={Polished.colors.textMuted} style={{ marginTop: 3 }} />
      <Text style={[ui.body, { flex: 1 }]} selectable>{text}</Text>
    </View>
  );
}

/** Confirming a no or a cancellation. Asks why, and requires it within 24 hours of a confirmed booking. */
function CloseForm({ appt, as, label, askWhy, onDone }: { appt: Appointment; as: 'client' | 'tech'; label: string; askWhy: boolean; onDone: () => void }) {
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
      showError(error);
      setSaving(false);
    }
  };

  return (
    <View style={ui.card}>
      <Text style={ui.label}>{label}?</Text>
      {late && <Text style={[ui.caption, { marginBottom: Polished.spacing.md }]}>It’s less than 24 hours away, so please tell {appt.otherName} why.</Text>}
      {askWhy && (
        <TextInput
          style={[ui.input, ui.textArea]}
          placeholder={late ? 'Reason' : 'Reason (optional)'}
          placeholderTextColor={Polished.colors.textMuted}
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

function WhereAndHowToPay({ appt, as, upcoming }: { appt: Appointment; as: 'client' | 'tech'; upcoming: boolean }) {
  const { userProfile } = useAuth();
  const [details, setDetails] = useState<Details | null>(null);

  useEffect(() => {
    let mounted = true;
    fetchDetails(appt.id)
      .then((d) => { if (mounted) setDetails(d); })
      .catch((error) => console.error('Address error:', error));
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

function Review({ appt, uid }: { appt: Appointment; uid: string }) {
  const [saved, setSaved] = useState<{ rating: number; comment: string } | null | undefined>(undefined);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(
    () =>
      onSnapshot(
        doc(db, 'reviews', appt.id),
        (snap) => setSaved(snap.exists() ? { rating: snap.data().rating, comment: snap.data().comment } : null),
        (error) => console.error('Review error:', error)
      ),
    [appt.id]
  );

  const handleSend = async () => {
    if (!checkWords([comment], { isPublic: true })) return;
    setSending(true);
    try {
      // Using the booking's ID means each booking can only be reviewed once.
      await setDoc(doc(db, 'reviews', appt.id), {
        techId: appt.techId,
        clientId: uid,
        appointmentId: appt.id,
        rating,
        comment: comment.trim(),
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      showError(error);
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
          <TextInput
            style={[ui.input, ui.textArea, { marginTop: Polished.spacing.lg }]}
            placeholder="Add a comment (optional)"
            placeholderTextColor={Polished.colors.textMuted}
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
  page: { paddingHorizontal: Polished.spacing.xl },
  content: { paddingBottom: 48 },
  gap: { marginTop: Polished.spacing.lg },
  highlight: { borderColor: Polished.colors.primary, borderWidth: 1.5 },
  quote: { marginTop: Polished.spacing.md, fontStyle: 'italic' },
});
