import { CenterMessage, Chip, ui } from "@/components/ui";
import { Polished } from "@/constants/theme";
import { useAuth } from "@/contexts/AuthContext";
import { Appointment, byDateAsc, byDateDesc, describeSelections, subscribeToAppointments } from "@/lib/appointments";
import { currentStatus } from "@/lib/booking";
import { StatusText, statusText } from "@/lib/bookingText";
import { useNow } from "@/lib/useNow";
import { formatDateTime } from "@/lib/utils";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import React, { useEffect, useState } from "react";
import { SectionList, StyleSheet, Text, TouchableOpacity, View } from "react-native";

type Side = "client" | "tech";

/** Every booking in a section, in order. Each opens /booking/[id], where you can act on it. */
function sectionsFor(appts: Appointment[], side: Side, now: Date) {
  const is = (a: Appointment, status: string) => currentStatus(a, now) === status;
  const upcoming = (a: Appointment) => is(a, "confirmed") && a.dateTime > now;
  const open = (a: Appointment) => is(a, "pending") || is(a, "countered") || upcoming(a);
  const answer = side === "tech" ? "pending" : "countered";
  const waiting = side === "tech" ? "countered" : "pending";
  return [
    { title: "Needs your answer", data: appts.filter((a) => is(a, answer)).sort(byDateAsc) },
    { title: "Upcoming", data: appts.filter(upcoming).sort(byDateAsc) },
    { title: "Waiting for an answer", data: appts.filter((a) => is(a, waiting)).sort(byDateAsc) },
    { title: "Past and closed", data: appts.filter((a) => !open(a)).sort(byDateDesc) },
  ].filter((section) => section.data.length > 0);
}

export default function BookingsScreen() {
  const { user, isTech, isCustomer } = useAuth();
  const now = useNow();
  const [picked, setPicked] = useState<Side | null>(null);
  const [appts, setAppts] = useState<Record<Side, Appointment[] | null>>({ client: null, tech: null });
  const uid = user?.uid;

  useEffect(() => {
    if (!uid) return;
    const follow = (side: Side) =>
      subscribeToAppointments(
        side,
        uid,
        (list) => setAppts((all) => ({ ...all, [side]: list })),
        () => setAppts((all) => ({ ...all, [side]: all[side] ?? [] }))
      );
    const unsubs = [isCustomer && follow("client"), isTech && follow("tech")];
    return () => unsubs.forEach((stop) => stop && stop());
  }, [uid, isCustomer, isTech]);

  const side: Side = isTech && isCustomer ? (picked ?? "tech") : isTech ? "tech" : "client";
  const list = appts[side];
  const sections = list ? sectionsFor(list, side, now) : [];

  return (
    <View style={[ui.screen, styles.container]}>
      <Text style={[ui.title, styles.gap]}>Bookings</Text>
      {isTech && isCustomer && (
        <View style={ui.chipRow}>
          <Chip label="My clients" selected={side === "tech"} onPress={() => setPicked("tech")} />
          <Chip label="My nails" selected={side === "client"} onPress={() => setPicked("client")} />
        </View>
      )}

      {!list ? (
        <CenterMessage loading />
      ) : sections.length === 0 ? (
        <CenterMessage
          icon="calendar-outline"
          title="No bookings yet"
          subtitle={side === "tech" ? "When clients book with you, they’ll appear here." : "Book with a nail artist from Home to see it here."}
        />
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ paddingBottom: Polished.spacing.xxxl }}
          stickySectionHeadersEnabled={false}
          showsVerticalScrollIndicator={false}
          renderSectionHeader={({ section }) => <Text style={[ui.subtitle, styles.sectionTitle]}>{section.title}</Text>}
          renderItem={({ item }) => (
            <BookingCard
              appt={item}
              status={statusText(item, side, now)}
              hint={side === "client" && currentStatus(item, now) === "confirmed" && item.dateTime > now ? "Tap for the address and how to pay" : undefined}
            />
          )}
        />
      )}
    </View>
  );
}

function BookingCard({ appt, status, hint = status.text }: { appt: Appointment; status: StatusText; hint?: string }) {
  const picked = [appt.appointmentType, describeSelections(appt)].filter(Boolean).join(" · ");
  return (
    <TouchableOpacity
      style={[ui.card, ui.row, styles.card, status.tone === "action" && styles.cardAction]}
      onPress={() => router.push({ pathname: "/booking/[id]", params: { id: appt.id } })}
      activeOpacity={0.85}
    >
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={ui.subtitle} numberOfLines={1}>{appt.otherName}</Text>
        <Text style={ui.body}>{formatDateTime(appt.dateTime)}</Text>
        {picked ? <Text style={ui.caption} numberOfLines={1}>{picked}</Text> : null}
        <Text style={[ui.caption, styles.status, status.tone !== "muted" && { color: status.tone === "good" ? Polished.colors.success : Polished.colors.primary }]}>
          {status.title}
        </Text>
        {hint ? <Text style={ui.muted} numberOfLines={2}>{hint}</Text> : null}
      </View>
      <Ionicons name="chevron-forward" size={18} color={Polished.colors.textMuted} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: Polished.spacing.xl, paddingTop: 56 },
  gap: { marginBottom: Polished.spacing.lg },
  sectionTitle: { marginTop: Polished.spacing.lg, marginBottom: Polished.spacing.sm },
  card: { marginBottom: Polished.spacing.md },
  cardAction: { borderColor: Polished.colors.primary, borderWidth: 1.5 },
  status: { fontWeight: "600" },
});
