import { Button, CenterMessage, Stars, ui } from "@/components/ui";
import { Polished } from "@/constants/theme";
import { useAuth } from "@/contexts/AuthContext";
import { db } from "@/firebase/config";
import { Appointment, byDateAsc, byDateDesc, describeSelections, subscribeToAppointments } from "@/lib/appointments";
import { addAppointmentToCalendar } from "@/lib/calendar";
import { formatDay, ithacaDay, mondayOf } from "@/lib/time";
import { buildFullName, formatDateTime, getThreadId } from "@/lib/utils";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { collection, doc, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where } from "firebase/firestore";
import React, { useEffect, useMemo, useState } from "react";
import { Alert, Modal, SectionList, StyleSheet, Text, TextInput, View } from "react-native";

type BookingsSection = {
  title: string;
  data: Appointment[];
  type: "client" | "tech";
  isPast?: boolean;
};

export default function BookingsScreen() {
  const { user, userProfile, isTech, isCustomer: isClient } = useAuth();
  const [clientAppts, setClientAppts] = useState<Appointment[]>([]);
  const [techAppts, setTechAppts] = useState<Appointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [reviewedMap, setReviewedMap] = useState<Map<string, number>>(new Map());
  const [reviewModal, setReviewModal] = useState<{
    appointmentId: string;
    techId: string;
    techName: string;
  } | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [reviewSubmitting, setReviewSubmitting] = useState(false);

  const myName = buildFullName(userProfile?.firstName, userProfile?.lastName, "");

  /** Accepts or declines a request. */
  async function respond(appt: Appointment, status: "confirmed" | "declined") {
    try {
      await updateDoc(doc(db, "appointments", appt.id), { status });
    } catch (error) {
      console.error("Respond to request error:", error);
      Alert.alert("Couldn’t update the request", "Please check your connection and try again.");
    }
  }

  /** Accepts a request, checking first if it goes over the tech's own weekly limit. */
  function accept(appt: Appointment) {
    const limit = userProfile?.nailTechProfile?.maxAppointmentsPerWeek ?? 0; // 0 = unlimited
    const week = mondayOf(ithacaDay(appt.dateTime));
    const accepted = techAppts.filter((a) => a.status === "confirmed" && mondayOf(ithacaDay(a.dateTime)) === week).length;
    if (limit === 0 || accepted < limit) return respond(appt, "confirmed");
    Alert.alert("Weekly limit reached", `You’ve already accepted ${accepted} for the week of ${formatDay(week)}. Your limit is ${limit}.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Accept anyway", onPress: () => respond(appt, "confirmed") },
    ]);
  }

  /** Opens the phone's new-event screen. Once saved, the button shows "In your calendar". */
  async function handleAddToCalendar(appt: Appointment, asTech: boolean) {
    const techName = asTech ? myName || "Nail Tech" : appt.otherName;
    const clientName = asTech ? appt.otherName : myName || "Client";
    const added = await addAppointmentToCalendar(appt, techName, clientName);
    if (added) {
      const field = asTech ? "techCalendarEventId" : "clientCalendarEventId";
      updateDoc(doc(db, "appointments", appt.id), { [field]: "added" }).catch((error) =>
        console.error("Save calendar status error:", error)
      );
    }
  }

  function handleMessage(clientId: string) {
    if (!user?.uid) return;
    router.push(`/(tabs)/inbox/chat/${getThreadId(user.uid, clientId)}`);
  }

  async function handleSubmitReview() {
    if (!reviewModal || !user?.uid) return;
    setReviewSubmitting(true);
    try {
      // Using the booking's ID means each booking can only be reviewed once.
      await setDoc(doc(db, "reviews", reviewModal.appointmentId), {
        techId: reviewModal.techId,
        clientId: user.uid,
        appointmentId: reviewModal.appointmentId,
        rating: reviewRating,
        comment: reviewComment.trim(),
        createdAt: serverTimestamp(),
      });
      setReviewModal(null);
    } catch {
      Alert.alert("Error", "Failed to submit review. Please try again.");
    } finally {
      setReviewSubmitting(false);
    }
  }

  // Live appointment lists (as client and/or as tech)
  useEffect(() => {
    if (!user?.uid) return;
    const done = () => setLoading(false);
    const unsubs: (() => void)[] = [];
    if (isClient) unsubs.push(subscribeToAppointments("client", user.uid, (a) => { setClientAppts(a); done(); }, done));
    if (isTech) unsubs.push(subscribeToAppointments("tech", user.uid, (a) => { setTechAppts(a); done(); }, done));
    if (!isClient && !isTech) done();
    return () => unsubs.forEach((u) => u());
  }, [user?.uid, isClient, isTech]);

  // Which appointments the client has already reviewed
  useEffect(() => {
    if (!user?.uid || !isClient) return;
    const q = query(collection(db, "reviews"), where("clientId", "==", user.uid));
    return onSnapshot(q, (snap) => {
      const map = new Map<string, number>();
      snap.docs.forEach((d) => {
        const data = d.data();
        if (data.appointmentId) map.set(data.appointmentId, data.rating);
      });
      setReviewedMap(map);
    });
  }, [user?.uid, isClient]);

  const { clientUpcoming, clientPast, techRequests, techUpcoming } = useMemo(() => {
    const now = new Date();
    return {
      clientUpcoming: clientAppts.filter((a) => a.dateTime >= now && a.status !== "declined").sort(byDateAsc),
      clientPast: clientAppts.filter((a) => a.dateTime < now).sort(byDateDesc),
      techRequests: techAppts.filter((a) => a.dateTime >= now && a.status === "pending").sort(byDateAsc),
      techUpcoming: techAppts.filter((a) => a.dateTime >= now && a.status === "confirmed").sort(byDateAsc),
    };
  }, [clientAppts, techAppts]);

  if (!user) return null;

  const sections: BookingsSection[] = [];
  if (isClient) {
    if (clientUpcoming.length > 0)
      sections.push({ title: "Upcoming (as client)", data: clientUpcoming, type: "client" });
    if (clientPast.length > 0)
      sections.push({ title: "Past bookings", data: clientPast, type: "client", isPast: true });
  }
  if (isTech) {
    if (techRequests.length > 0)
      sections.push({ title: "Incoming requests", data: techRequests, type: "tech" });
    if (techUpcoming.length > 0)
      sections.push({ title: "Upcoming (as tech)", data: techUpcoming, type: "tech" });
  }

  return (
    <View style={[ui.screen, styles.container]}>
      <Text style={ui.title}>Bookings</Text>
      <Text style={[ui.caption, styles.subtitle]}>
        {isClient && isTech
          ? "Your bookings and requests"
          : isTech
            ? "Incoming requests and appointments"
            : "Your upcoming and past bookings"}
      </Text>

      {loading ? (
        <CenterMessage loading />
      ) : sections.length === 0 ? (
        <CenterMessage
          icon="calendar-outline"
          title="No bookings yet"
          subtitle={isTech ? "When clients book with you, they’ll appear here." : "Book with a nail tech from Home to see them here."}
        />
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ paddingBottom: Polished.spacing.xxxl }}
          stickySectionHeadersEnabled={false}
          renderSectionHeader={({ section }) => <Text style={[ui.subtitle, styles.sectionTitle]}>{section.title}</Text>}
          renderItem={({ item, section }) => {
            const isRequest = section.type === "tech" && item.status === "pending";
            const canReview = section.isPast && item.status === "confirmed";
            const status = section.isPast && item.status === "pending" ? "expired" : item.status;
            const selections = describeSelections(item, section.type === "tech" ? userProfile?.nailTechProfile : undefined);
            const rating = reviewedMap.get(item.id);
            const asTech = section.type === "tech";
            const canAddToCalendar = !section.isPast && item.status === "confirmed";
            const inCalendar = !!(asTech ? item.techCalendarEventId : item.clientCalendarEventId);
            return (
              <View style={[ui.card, styles.card, isRequest && styles.cardPending]}>
                <View style={ui.row}>
                  <Text style={[ui.subtitle, { flex: 1 }]}>{item.otherName}</Text>
                  {!isRequest && (
                    <Text style={[styles.badge, item.status === "confirmed" && styles.badgeConfirmed]}>{status}</Text>
                  )}
                </View>
                <View style={[ui.row, { gap: 4 }]}>
                  <Ionicons name="calendar-outline" size={14} color={Polished.colors.textMuted} />
                  <Text style={ui.body}>{formatDateTime(item.dateTime)}</Text>
                </View>
                {item.appointmentType ? <Text style={[ui.caption, { fontWeight: "600" }]}>{item.appointmentType}</Text> : null}
                {selections ? <Text style={ui.caption}>{selections}</Text> : null}
                {item.note ? <Text style={[ui.muted, styles.note]} numberOfLines={2}>“{item.note}”</Text> : null}

                {canReview && (
                  <View style={styles.actions}>
                    {rating !== undefined ? (
                      <Stars rating={rating} size={16} />
                    ) : (
                      <Button
                        small
                        variant="outline"
                        icon="star-outline"
                        title="Leave a review"
                        onPress={() => {
                          setReviewRating(5);
                          setReviewComment("");
                          setReviewModal({ appointmentId: item.id, techId: item.techId, techName: item.otherName });
                        }}
                      />
                    )}
                  </View>
                )}

                {canAddToCalendar && (
                  <View style={styles.actions}>
                    {inCalendar ? (
                      <View style={[ui.row, { gap: 4 }]}>
                        <Ionicons name="checkmark-circle" size={16} color={Polished.colors.success} />
                        <Text style={[ui.caption, { color: Polished.colors.success, fontWeight: "600" }]}>In your calendar</Text>
                      </View>
                    ) : (
                      <Button
                        small
                        variant="outline"
                        icon="calendar-outline"
                        title="Add to calendar"
                        onPress={() => handleAddToCalendar(item, asTech)}
                      />
                    )}
                  </View>
                )}

                {isRequest && item.altTimeRequest ? (
                  <View style={[ui.row, styles.note]}>
                    <Ionicons name="time-outline" size={13} color={Polished.colors.primary} />
                    <Text style={[ui.caption, { color: Polished.colors.primary, flex: 1 }]}>Requested: {item.altTimeRequest}</Text>
                  </View>
                ) : null}

                {isRequest && (
                  <View style={styles.actions}>
                    <Button small title="Accept" onPress={() => accept(item)} style={{ flex: 1 }} />
                    <Button small variant="outline" icon="chatbubble-outline" title="Message" onPress={() => handleMessage(item.clientId)} style={{ flex: 1 }} />
                    <Button small variant="dangerOutline" title="Decline" onPress={() => respond(item, "declined")} style={{ flex: 1 }} />
                  </View>
                )}
              </View>
            );
          }}
        />
      )}

      <Modal visible={!!reviewModal} transparent animationType="fade" onRequestClose={() => setReviewModal(null)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={[ui.subtitle, { textAlign: "center" }]}>Rate {reviewModal?.techName}</Text>
            <View style={{ alignItems: "center", marginVertical: Polished.spacing.xl }}>
              <Stars rating={reviewRating} size={40} onChange={setReviewRating} />
            </View>
            <TextInput
              style={[ui.input, ui.textArea]}
              placeholder="Add a comment (optional)"
              placeholderTextColor={Polished.colors.textMuted}
              value={reviewComment}
              onChangeText={setReviewComment}
              multiline
              maxLength={1000}
            />
            <View style={styles.actions}>
              <Button variant="secondary" title="Cancel" onPress={() => setReviewModal(null)} style={{ flex: 1 }} />
              <Button title="Submit" loading={reviewSubmitting} onPress={handleSubmitReview} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: Polished.spacing.xl, paddingTop: 56 },
  subtitle: { marginTop: 4, marginBottom: Polished.spacing.lg },
  sectionTitle: { marginTop: Polished.spacing.lg, marginBottom: Polished.spacing.sm },
  card: { marginBottom: Polished.spacing.md, gap: 4 },
  cardPending: { borderColor: Polished.colors.primary + "40", borderWidth: 1.5 },
  note: { marginTop: Polished.spacing.sm, fontStyle: "italic" },
  actions: { flexDirection: "row", gap: Polished.spacing.sm, marginTop: Polished.spacing.md },
  badge: {
    ...Polished.typography.caption,
    fontWeight: "600",
    textTransform: "capitalize",
    color: Polished.colors.textMuted,
    backgroundColor: Polished.colors.textMuted + "20",
    paddingHorizontal: Polished.spacing.md,
    paddingVertical: 3,
    borderRadius: Polished.radius.xl,
    overflow: "hidden",
  },
  badgeConfirmed: { color: Polished.colors.success, backgroundColor: Polished.colors.success + "20" },
  modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "center", padding: Polished.spacing.xl },
  modalContent: { backgroundColor: Polished.colors.background, borderRadius: Polished.radius.lg, padding: Polished.spacing.xxl, ...Polished.shadow },
});
