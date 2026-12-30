import DayChips from "@/components/DayChips";
import PhotoEditor from "@/components/PhotoEditor";
import { BackHeader, Button, Chip, ui } from "@/components/ui";
import { APPOINTMENT_TYPES, REMOVAL_ONLY } from "@/constants/nailTechOptions";
import { Polished } from "@/constants/theme";
import { PricingTierKey, useAuth } from "@/contexts/AuthContext";
import { BookingError, requestBooking, subscribeToBusy } from "@/lib/appointments";
import { Busy, openSlots } from "@/lib/booking";
import { checkWords } from "@/lib/checkWords";
import { turnOnNotifications } from "@/lib/notifications";
import { useUploadCleanup } from "@/lib/portfolio";
import { enabledTiers, fetchTech, priceFrom, Tech } from "@/lib/techs";
import { Day, formatTime, isOutsideIthacaTime, ithacaTime } from "@/lib/time";
import { useNow } from "@/lib/useNow";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/** firestore.rules has the same limit. */
const MAX_INSPO = 5;

/** Picking a service, price and time, and sending the request. Nothing is booked until the artist accepts. */
export default function BookScreen() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { id, name } = useLocalSearchParams<{ id?: string; name?: string }>();
  const router = useRouter();

  const [tech, setTech] = useState<Tech | null>(null);
  const [note, setNote] = useState("");
  const [altTimeRequest, setAltTimeRequest] = useState("");
  const [addRemoval, setAddRemoval] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [appointmentType, setAppointmentType] = useState("");
  const [selectedTierKey, setSelectedTierKey] = useState<PricingTierKey | "">("");
  const [selectedDate, setSelectedDate] = useState<Day | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null);

  const [inspo, setInspo] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [noPhotos] = useState<string[]>([]);
  const keepPhotos = useUploadCleanup(inspo, noPhotos);

  const [busy, setBusy] = useState<Busy[]>([]);
  const now = useNow();

  useEffect(() => {
    if (!id) return;
    let mounted = true;
    fetchTech(id)
      .then((t) => { if (mounted) setTech(t); })
      .catch(() => {});
    return () => { mounted = false; };
  }, [id]);

  useEffect(() => (id ? subscribeToBusy(id, setBusy) : undefined), [id]);

  const profile = tech?.profile;
  const availability = profile?.availabilities;
  const techTools = profile?.tools ?? [];
  const techDesigns = profile?.designs ?? [];
  const tiers = enabledTiers(profile);
  const techRemovalAddOn = profile?.removalAddOn?.enabled ? profile.removalAddOn : null;
  const techReschedulePolicy = profile?.policies?.reschedule;
  const techLatePolicy = profile?.policies?.late;

  const slotsFor = (day: Day) => openSlots(day, availability, busy, now);
  const availableSlots = selectedDate ? slotsFor(selectedDate) : [];
  const removalOnly = appointmentType === REMOVAL_ONLY;
  const tier = removalOnly ? undefined : tiers.find((t) => t.key === selectedTierKey)?.tier;
  const startingPrice = removalOnly || tiers.length > 0 ? null : priceFrom(profile);
  const removalPrice = techRemovalAddOn && (removalOnly || addRemoval) ? techRemovalAddOn.price : undefined;
  const services = [...APPOINTMENT_TYPES, ...(techRemovalAddOn ? [REMOVAL_ONLY] : [])];

  const total = removalOnly
    ? `$${removalPrice}`
    : tier
      ? `$${tier.price + (removalPrice ?? 0)}`
      : tiers.length > 0
        ? "Pick a price"
        : startingPrice
          ? `From $${startingPrice + (removalPrice ?? 0)}`
          : "Set by the artist";

  async function handleSend() {
    if (!tech || !user?.uid) return;
    if (user.uid === tech.id) { Alert.alert("That’s you!", "You can’t book an appointment with yourself."); return; }
    if (!appointmentType) { Alert.alert("Choose a service", "Please pick what you want done."); return; }
    if (tiers.length > 0 && !removalOnly && !tier) { Alert.alert("Choose a price", "Please pick one of the prices."); return; }
    if (!selectedDate || !selectedSlot) { Alert.alert("Choose a time", "Please pick a date and time."); return; }
    if (!slotsFor(selectedDate).includes(selectedSlot)) {
      setSelectedSlot(null);
      Alert.alert("That time was just taken", "Please pick another one.");
      return;
    }

    if (!checkWords([note, altTimeRequest])) return;

    setSubmitting(true);
    keepPhotos(inspo); // Before sending: this screen closes as soon as it goes through.
    try {
      const bookingId = await requestBooking({
        techId: tech.id,
        clientId: user.uid,
        dateTime: ithacaTime(selectedDate, selectedSlot),
        appointmentType,
        note,
        altTimeRequest,
        tier: tier && { key: selectedTierKey, name: tier.name, price: tier.price },
        startingPrice: startingPrice ?? undefined,
        removalPrice,
        inspo,
      });
      router.replace({ pathname: "/booking/[id]", params: { id: bookingId } });
      turnOnNotifications(user.uid, { ask: true });
    } catch (error) {
      setSubmitting(false);
      keepPhotos(noPhotos);
      if (error instanceof BookingError) { Alert.alert("Already sent", error.message); return; }
      console.error("Error requesting a booking:", error);
      // The rules refuse old prices and paused artists, so get the latest before they try again.
      fetchTech(tech.id).then(setTech).catch(() => {});
      Alert.alert("Couldn’t send your request", "The artist may have just changed something, or your connection dropped. Check it over and try again.");
    }
  }

  const hasSchedule = Object.keys(availability?.schedule ?? {}).length > 0;

  return (
    <View style={[ui.screen, { paddingTop: insets.top + 24, paddingHorizontal: Polished.spacing.xl }]}>
      <BackHeader title={`Book with ${tech?.name ?? name ?? "Nail Tech"}`} />
      <ScrollView contentContainerStyle={{ paddingBottom: Polished.spacing.xxxl }} showsVerticalScrollIndicator={false} automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled">
        {(techTools.length > 0 || techDesigns.length > 0) && (
          <Section label="What they do">
            {techTools.length > 0 && <Text style={ui.body}>{techTools.join(" · ")}</Text>}
            {techDesigns.length > 0 && <Text style={[ui.body, { marginTop: Polished.spacing.sm }]}>{techDesigns.join(" · ")}</Text>}
          </Section>
        )}

        <Section label="What do you want done?">
          <View style={ui.chipRow}>
            {services.map((type) => (
              <Chip key={type} label={type} selected={appointmentType === type} onPress={() => setAppointmentType(type)} />
            ))}
          </View>
        </Section>

        {tiers.length > 0 && !removalOnly && (
          <Section label="Pick a price">
            {tiers.map(({ key, tier }) => {
              const on = selectedTierKey === key;
              return (
                <TouchableOpacity
                  key={key}
                  style={[ui.card, ui.row, styles.option, on && styles.optionSelected]}
                  onPress={() => setSelectedTierKey(on ? "" : key)}
                  activeOpacity={0.8}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[ui.label, { marginBottom: 0 }, on && styles.selectedText]}>{tier.name}</Text>
                    {tier.description ? <Text style={ui.muted}>{tier.description}</Text> : null}
                  </View>
                  <Text style={[styles.price, on && styles.selectedText]}>${tier.price}</Text>
                </TouchableOpacity>
              );
            })}
          </Section>
        )}
        {startingPrice ? (
          <Section label={`Prices start at $${startingPrice}`}>
            {profile?.pricingDescription ? <Text style={ui.body}>{profile.pricingDescription}</Text> : null}
            <Text style={ui.muted}>You and the artist agree on the total.</Text>
          </Section>
        ) : null}

        {techRemovalAddOn && !removalOnly && (
          <Section>
            <TouchableOpacity style={ui.row} onPress={() => setAddRemoval(!addRemoval)} activeOpacity={0.8}>
              <Ionicons name={addRemoval ? "checkbox" : "square-outline"} size={22} color={Polished.colors.primary} />
              <Text style={[ui.body, { flex: 1, color: Polished.colors.text }]}>Add gel removal</Text>
              <Text style={styles.price}>+${techRemovalAddOn.price}</Text>
            </TouchableOpacity>
          </Section>
        )}

        <Section label="Select a date">
          {availability?.paused ? (
            <Text style={ui.body}>They aren’t taking bookings right now.</Text>
          ) : !hasSchedule ? (
            <Text style={ui.body}>They haven’t set their hours yet.</Text>
          ) : (
            <DayChips
              selected={selectedDate}
              onSelect={(day) => {
                setSelectedDate(day);
                setSelectedSlot(null);
              }}
              isOpen={(day) => slotsFor(day).length > 0}
            />
          )}
          {selectedDate && availableSlots.length > 0 && (
            <>
              <Text style={[ui.label, ui.spaced]}>Select a time</Text>
              {isOutsideIthacaTime(ithacaTime(selectedDate, "12:00")) && (
                <Text style={ui.hint}>Times are in Ithaca time (ET), not your phone’s time zone.</Text>
              )}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={ui.row}>
                {availableSlots.map((slot) => (
                  <Chip key={slot} label={formatTime(slot)} selected={selectedSlot === slot} onPress={() => setSelectedSlot(slot)} />
                ))}
              </ScrollView>
            </>
          )}
        </Section>

        <Section label="Notes (optional)">
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="Design, color, length…"
            placeholderTextColor={Polished.colors.textMuted}
            maxLength={1000}
            style={[ui.input, ui.textArea]}
            multiline
          />
        </Section>

        {user && (
          <Section label="Inspo photos (optional)">
            <PhotoEditor uid={user.uid} photos={inspo} onChange={setInspo} folder="inspo" max={MAX_INSPO} onUploading={setUploading} />
          </Section>
        )}

        <Section label="Can’t find the right time?">
          <TextInput
            value={altTimeRequest}
            onChangeText={setAltTimeRequest}
            maxLength={500}
            placeholder="Describe when you're free (e.g. 'weekday evenings after 6pm')"
            placeholderTextColor={Polished.colors.textMuted}
            style={[ui.input, ui.textArea]}
            multiline
          />
        </Section>

        {techReschedulePolicy || techLatePolicy ? (
          <View style={[ui.card, { marginBottom: Polished.spacing.xxl }]}>
            <Text style={ui.label}>Policies</Text>
            {techReschedulePolicy ? <Text style={ui.caption}>Reschedule: {techReschedulePolicy}</Text> : null}
            {techLatePolicy ? <Text style={ui.caption}>Late: {techLatePolicy}</Text> : null}
          </View>
        ) : null}

        <View style={[ui.row, styles.total]}>
          <Text style={[ui.subtitle, { flex: 1 }]}>Total</Text>
          <Text style={ui.subtitle}>{total}</Text>
        </View>
        <Text style={ui.hint}>You pay the artist directly. They have 48 hours to answer.</Text>
        <Button title="Send request" loading={submitting} disabled={!tech || uploading || availability?.paused} onPress={handleSend} />
      </ScrollView>
    </View>
  );
}

function Section({ label, children }: { label?: string; children: React.ReactNode }) {
  return (
    <View style={{ marginBottom: Polished.spacing.xxl }}>
      {label ? <Text style={ui.label}>{label}</Text> : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  option: { marginBottom: Polished.spacing.sm },
  optionSelected: { borderColor: Polished.colors.primary, borderWidth: 2 },
  selectedText: { color: Polished.colors.primary },
  price: { ...Polished.typography.bodyMedium, color: Polished.colors.primary, fontWeight: "700" },
  total: { marginBottom: Polished.spacing.sm },
});
