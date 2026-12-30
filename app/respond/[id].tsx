import DayChips from '@/components/DayChips';
import { BackHeader, Button, CenterMessage, Chip, ui } from '@/components/ui';
import { APPOINTMENT_TYPES, REMOVAL_ONLY } from '@/constants/nailTechOptions';
import { Polished } from '@/constants/theme';
import { useAuth } from '@/contexts/AuthContext';
import {
  acceptRequest, Appointment, BookingError, Details, fetchSavedDetails, subscribeToAppointment, subscribeToAppointments,
  subscribeToBusy, suggestChange, totalPrice,
} from '@/lib/appointments';
import { Busy, DURATIONS, endOf, formatDuration, isBlocking, overlaps } from '@/lib/booking';
import { checkWords } from '@/lib/checkWords';
import { enabledTiers } from '@/lib/techs';
import { APPOINTMENT_MINUTES, formatDay, formatTime, fromMinutes, isOutsideIthacaTime, ithacaDay, ithacaHHMM, ithacaTime, mondayOf } from '@/lib/time';
import { useNow } from '@/lib/useNow';
import { formatDateTime } from '@/lib/utils';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** Every half hour from 7 AM to 10 PM. Artists can suggest times outside their usual hours. */
const TIMES = Array.from({ length: 31 }, (_, i) => fromMinutes(7 * 60 + i * 30));

/** Where an artist accepts a request (`mode=accept`) or suggests a change (`mode=suggest`). */
export default function RespondScreen() {
  const insets = useSafeAreaInsets();
  const { id, mode } = useLocalSearchParams<{ id: string; mode: 'accept' | 'suggest' }>();
  const { user, userProfile } = useAuth();
  const uid = user?.uid;
  const [appt, setAppt] = useState<Appointment | null | undefined>(undefined);
  const [saved, setSaved] = useState<Details | null>(null);

  useEffect(() => {
    if (!uid || !id) return;
    return subscribeToAppointment(id, uid, setAppt);
  }, [id, uid]);

  useEffect(() => {
    if (!uid) return;
    let mounted = true;
    const start = (d: Details) => { if (mounted) setSaved(d); };
    fetchSavedDetails(uid).then(start).catch(() => start({ address: '', payment: '' }));
    return () => { mounted = false; };
  }, [uid]);

  return (
    <View style={[ui.screen, styles.page, { paddingTop: insets.top + Polished.spacing.lg }]}>
      <BackHeader title={mode === 'suggest' ? 'Suggest a change' : 'Accept request'} />
      {appt === undefined || !saved ? (
        <CenterMessage loading />
      ) : !appt || appt.techId !== uid || appt.status !== 'pending' ? (
        <CenterMessage icon="calendar-outline" title="This request was already answered" subtitle="Go back to see where it stands." />
      ) : (
        <RespondForm
          appt={appt}
          suggesting={mode === 'suggest'}
          start={{ address: saved.address, payment: saved.payment || (userProfile?.nailTechProfile?.paymentMethods ?? []).join(', ') }}
        />
      )}
    </View>
  );
}

function RespondForm({ appt, suggesting, start }: { appt: Appointment; suggesting: boolean; start: Details }) {
  const { userProfile } = useAuth();
  const now = useNow();
  const profile = userProfile?.nailTechProfile;
  const tiers = enabledTiers(profile);
  const services = [...APPOINTMENT_TYPES, ...(profile?.removalAddOn?.enabled || appt.appointmentType === REMOVAL_ONLY ? [REMOVAL_ONLY] : [])];
  const limit = profile?.maxAppointmentsPerWeek ?? 0; // 0 = unlimited

  const [duration, setDuration] = useState(profile?.availabilities?.appointmentMinutes ?? APPOINTMENT_MINUTES);
  const [day, setDay] = useState(ithacaDay(appt.dateTime));
  const [time, setTime] = useState(ithacaHHMM(appt.dateTime));
  const [service, setService] = useState(appt.appointmentType ?? '');
  const [tierName, setTierName] = useState(appt.tierName ?? '');
  const [price, setPrice] = useState(String(totalPrice(appt) ?? ''));
  const [message, setMessage] = useState('');
  const [address, setAddress] = useState(start.address);
  const [payment, setPayment] = useState(start.payment);
  const [busy, setBusy] = useState<Busy[]>([]);
  const [mine, setMine] = useState<Appointment[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => subscribeToBusy(appt.techId, setBusy), [appt.techId]);
  useEffect(() => subscribeToAppointments('tech', appt.techId, setMine), [appt.techId]);

  const startsAt = suggesting ? ithacaTime(day, time) : appt.dateTime;
  const isTaken = (from: Date) =>
    busy.some((b) => b.id !== appt.id && isBlocking(b, now) && overlaps(b, { start: from, end: endOf(from, duration) }));
  const taken = isTaken(startsAt);

  const send = async () => {
    setSaving(true);
    try {
      const details = { address, payment };
      if (suggesting) {
        const amount = price.trim() ? Number(price) : null;
        await suggestChange(appt, { dateTime: startsAt, duration, appointmentType: service, tierName, price: amount, message: message.trim() }, details);
      } else {
        await acceptRequest(appt, duration, details);
      }
      router.back();
    } catch (error) {
      if (!(error instanceof BookingError)) console.error('Respond error:', error);
      Alert.alert('That didn’t work', error instanceof BookingError ? error.message : 'Please check your connection and try again.');
      setSaving(false);
    }
  };

  const handleSend = () => {
    if (!address.trim()) return Alert.alert('Add an address', 'They only see it once the booking is confirmed.');
    if (!checkWords([address, payment, suggesting ? message : ''])) return;
    if (suggesting) {
      if (startsAt <= new Date()) return Alert.alert('Time has passed', 'Please choose a later time.');
      if (price.trim() && !(Number(price) >= 0 && Number(price) <= 1000)) return Alert.alert('Check the price', 'Use a number up to 1000.');
    }
    const week = mondayOf(ithacaDay(startsAt));
    const accepted = mine.filter((a) => a.status === 'confirmed' && mondayOf(ithacaDay(a.dateTime)) === week).length;
    if (!limit || accepted < limit) return send();
    Alert.alert('Weekly limit reached', `You already have ${accepted} for the week of ${formatDay(week)}. Your limit is ${limit}.`, [
      { text: 'Go back', style: 'cancel' },
      { text: 'Continue anyway', onPress: send },
    ]);
  };

  const times = TIMES.includes(time) ? TIMES : [...TIMES, time].sort();

  return (
    <ScrollView contentContainerStyle={styles.content} automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <Text style={[ui.body, styles.gap]}>
        {appt.otherName} asked for {formatDateTime(appt.dateTime)}.
        {suggesting ? ' Change what you need. It’s held for them for 24 hours.' : ''}
      </Text>
      {!suggesting && totalPrice(appt) === null && (
        <Text style={[ui.body, styles.gap]}>There’s no exact price yet. To agree on one first, go back and suggest a change.</Text>
      )}

      {suggesting && (
        <View style={styles.gap}>
          <Text style={ui.label}>Day and time: {formatDateTime(startsAt)}</Text>
          <DayChips selected={day} onSelect={setDay} />
          <View style={{ height: Polished.spacing.md }} />
          {isOutsideIthacaTime(startsAt) && <Text style={ui.hint}>Times are in Ithaca time (ET), not your phone’s time zone.</Text>}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={ui.row}>
            {times.map((t) => (
              <Chip
                key={t}
                label={formatTime(t)}
                selected={time === t}
                disabled={ithacaTime(day, t) <= now || isTaken(ithacaTime(day, t))}
                onPress={() => setTime(t)}
              />
            ))}
          </ScrollView>
        </View>
      )}

      <Text style={ui.label}>How long will it take?</Text>
      <View style={ui.chipRow}>
        {DURATIONS.map((d) => (
          <Chip key={d} label={formatDuration(d)} selected={duration === d} onPress={() => setDuration(d)} />
        ))}
      </View>
      {taken && <Text style={[ui.errorText, { marginTop: 0 }]}>This runs into another booking. Try a shorter length{suggesting ? ' or a different time' : ''}.</Text>}

      {suggesting && (
        <>
          <Text style={ui.label}>Service</Text>
          <View style={ui.chipRow}>
            {services.map((type) => (
              <Chip key={type} label={type} selected={service === type} onPress={() => setService(type)} />
            ))}
          </View>
          {tiers.length > 0 && (
            <View style={ui.chipRow}>
              {tiers.map(({ key, tier }) => (
                <Chip
                  key={key}
                  label={`${tier.name} $${tier.price}`}
                  selected={tierName === tier.name}
                  onPress={() => {
                    setTierName(tier.name);
                    setPrice(String(tier.price + (appt.removalPrice ?? 0)));
                  }}
                />
              ))}
            </View>
          )}
          <Text style={ui.label}>Total price ($)</Text>
          <TextInput
            style={ui.input}
            placeholder="55"
            placeholderTextColor={Polished.colors.textMuted}
            value={price}
            onChangeText={setPrice}
            keyboardType="decimal-pad"
            maxLength={7}
          />
          <Text style={ui.label}>Message (optional)</Text>
          <TextInput
            style={[ui.input, ui.textArea]}
            placeholder="I have class until 5. Would 5:30 work?"
            placeholderTextColor={Polished.colors.textMuted}
            value={message}
            onChangeText={setMessage}
            maxLength={500}
            multiline
          />
        </>
      )}

      <Text style={ui.label}>Address *</Text>
      <Text style={ui.hint}>{appt.otherName} only sees this once the booking is confirmed.</Text>
      <TextInput
        style={ui.input}
        placeholder="Building, room, and how to get in"
        placeholderTextColor={Polished.colors.textMuted}
        value={address}
        onChangeText={setAddress}
        maxLength={300}
      />
      <Text style={ui.label}>How to pay you</Text>
      <TextInput
        style={ui.input}
        placeholder="Venmo @yourname, or cash"
        placeholderTextColor={Polished.colors.textMuted}
        value={payment}
        onChangeText={setPayment}
        maxLength={300}
      />

      <Button title={suggesting ? 'Send suggestion' : 'Accept'} loading={saving} disabled={taken} onPress={handleSend} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: Polished.spacing.xl },
  content: { paddingBottom: 48 },
  gap: { marginBottom: Polished.spacing.xl },
});
