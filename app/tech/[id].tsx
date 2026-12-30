import SafetyMenu, { BlockedNote } from "@/components/SafetyMenu";
import { BackHeader, Button, CenterMessage, Chip, Stars, ui } from "@/components/ui";
import { Polished } from "@/constants/theme";
import { useAuth } from "@/contexts/AuthContext";
import { db } from "@/firebase/config";
import { enabledTiers, fetchTech, priceFrom, Tech } from "@/lib/techs";
import { useBlocks } from "@/lib/useBlocks";
import { formatSchedule } from "@/lib/time";
import { getThreadId, getUserName } from "@/lib/utils";
import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { collection, getDocs, query, where } from "firebase/firestore";
import { useEffect, useState } from "react";
import { Dimensions, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const SCREEN_WIDTH = Dimensions.get("window").width;

type Review = { id: string; clientId: string; clientName: string; rating: number; comment: string };

export default function TechProfile() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { id, name } = useLocalSearchParams<{ id?: string; name?: string }>();
  const router = useRouter();

  const [tech, setTech] = useState<Tech | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [avgRating, setAvgRating] = useState<number | null>(null);
  const [reviewCount, setReviewCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    async function load() {
      if (!id) {
        setError("No ID provided");
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const loaded = await fetchTech(id);
        if (!mounted) return;
        if (!loaded) return setError("Tech not found");
        if (!loaded.isTech) return setError("User is not a nail tech");
        setTech(loaded);

        const reviewsSnap = await getDocs(query(collection(db, "reviews"), where("techId", "==", id)));
        if (!mounted) return;
        const all = reviewsSnap.docs.map((d) => d.data());
        setReviewCount(all.length);
        if (all.length > 0) setAvgRating(all.reduce((sum, r) => sum + (r.rating ?? 0), 0) / all.length);

        // Show the 10 newest, with reviewer names
        const newest = reviewsSnap.docs
          .sort((a, b) => (b.data().createdAt?.toMillis?.() ?? 0) - (a.data().createdAt?.toMillis?.() ?? 0))
          .slice(0, 10);
        const withNames = await Promise.all(
          newest.map(async (d) => {
            const r = d.data();
            return {
              id: d.id,
              clientId: r.clientId,
              clientName: await getUserName(r.clientId, "Client"),
              rating: r.rating,
              comment: r.comment || "",
            };
          })
        );
        if (mounted) setReviews(withNames);
      } catch (e: any) {
        if (mounted) setError(String(e));
      } finally {
        if (mounted) setLoading(false);
      }
    }
    load();
    return () => { mounted = false; };
  }, [id]);

  const techName = tech?.name ?? name ?? "Nail Tech";
  const isOwnProfile = user?.uid === id;
  const profile = tech?.profile;
  const blocked = useBlocks();
  const isBlocked = !!id && !!blocked?.includes(id);

  function handleBookPress() {
    if (!id) return;
    router.push({ pathname: "/book/[id]", params: { id, name: techName } });
  }

  function handleMessagePress() {
    if (!id || !user?.uid) return;
    router.push(`/(tabs)/inbox/chat/${getThreadId(user.uid, id)}`);
  }

  const schedule = formatSchedule(profile?.availabilities?.schedule);
  const tiers = enabledTiers(profile);
  const startingPrice = tiers.length === 0 ? priceFrom(profile) : null;
  const paused = !!profile?.availabilities?.paused;
  const policies = profile?.policies;

  return (
    <View style={[ui.screen, { paddingTop: insets.top + 24, paddingHorizontal: Polished.spacing.xl }]}>
      <BackHeader
        title="Profile"
        right={isOwnProfile ? <Button small variant="outline" title="Edit" onPress={() => router.push("/(tabs)/profile")} /> : tech ? <SafetyMenu who={tech.id} name={tech.name} from="profile" /> : null}
      />
      {loading ? (
        <CenterMessage loading />
      ) : error ? (
        <CenterMessage icon="alert-circle-outline" title={error} />
      ) : (
        <ScrollView contentContainerStyle={{ paddingBottom: Polished.spacing.xxxl }} showsVerticalScrollIndicator={false}>
          <Text style={[ui.title, styles.center]}>{techName}</Text>
          {avgRating !== null && (
            <View style={[ui.row, styles.ratingRow]}>
              <Stars rating={avgRating} size={16} />
              <Text style={ui.caption}>
                {avgRating.toFixed(1)} ({reviewCount} review{reviewCount !== 1 ? "s" : ""})
              </Text>
            </View>
          )}

          {profile?.portfolio?.length ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.section}>
              {profile.portfolio.map((url) => (
                <Image key={url} source={{ uri: url }} style={styles.photo} contentFit="cover" />
              ))}
            </ScrollView>
          ) : null}

          <View style={[ui.card, styles.section]}>
            {tech?.location ? (
              <View style={ui.row}>
                <Ionicons name="location-outline" size={20} color={Polished.colors.textSecondary} />
                <Text style={ui.body}>{tech.location}</Text>
              </View>
            ) : null}
            <Info label="About" text={profile?.bio} />
            <Info label="Tools / Techniques" text={profile?.tools?.join(", ") || "Not specified"} />
            <Info label="Designs" text={profile?.designs?.join(", ") || "Not specified"} />
            <Info label="Available" text={schedule} />
          </View>

          {tiers.length > 0 && (
            <View style={[ui.card, styles.section]}>
              <Text style={ui.label}>Prices</Text>
              {tiers.map(({ key, tier }) => (
                <View key={key} style={[ui.row, styles.tierRow]}>
                  <View style={{ flex: 1 }}>
                    <Text style={[ui.body, { color: Polished.colors.text }]}>{tier.name}</Text>
                    {tier.description ? <Text style={ui.muted}>{tier.description}</Text> : null}
                  </View>
                  <Text style={styles.price}>${tier.price}</Text>
                </View>
              ))}
            </View>
          )}
          {startingPrice ? (
            <View style={[ui.card, styles.section]}>
              <Text style={ui.label}>Prices</Text>
              <Text style={styles.price}>From ${startingPrice}</Text>
              {profile?.pricingDescription ? <Text style={ui.body}>{profile.pricingDescription}</Text> : null}
            </View>
          ) : null}

          {profile?.paymentMethods?.length ? (
            <View style={[ui.card, styles.section]}>
              <Text style={ui.label}>Accepted Payment</Text>
              <View style={[ui.chipRow, { marginBottom: 0 }]}>
                {profile.paymentMethods.map((m) => <Chip key={m} label={m} />)}
              </View>
            </View>
          ) : null}

          {policies?.reschedule || policies?.late ? (
            <View style={[ui.card, styles.section]}>
              <Text style={ui.label}>Policies</Text>
              <Info label="Reschedule" text={policies.reschedule} />
              <Info label="Late" text={policies.late} />
            </View>
          ) : null}

          <View style={[ui.card, styles.section]}>
            <Text style={ui.label}>Reviews</Text>
            {reviews.length === 0 && <Text style={ui.body}>No reviews yet.</Text>}
            {reviews.filter((r) => !blocked?.includes(r.clientId)).map((r) => (
              <View key={r.id} style={styles.review}>
                <View style={[ui.row, { justifyContent: "space-between" }]}>
                  <Text style={[ui.caption, { fontWeight: "600" }]}>{r.clientName}</Text>
                  <Stars rating={r.rating} size={13} />
                </View>
                {r.comment ? <Text style={ui.body}>{r.comment}</Text> : null}
                {r.clientId !== user?.uid && (
                  <TouchableOpacity
                    onPress={() => router.push({ pathname: "/report", params: { about: r.clientId, name: r.clientName, from: "review", refId: r.id } })}
                    hitSlop={8}
                    style={{ alignSelf: "flex-start" }}
                  >
                    <Text style={ui.muted}>Report</Text>
                  </TouchableOpacity>
                )}
              </View>
            ))}
          </View>

          {!isOwnProfile && !isBlocked && paused && (
            <Text style={[ui.body, styles.center, styles.section]}>{techName} isn’t taking bookings right now.</Text>
          )}
          {isBlocked && tech && <View style={styles.section}><BlockedNote who={tech.id} name={tech.name} /></View>}
          {!isOwnProfile && !isBlocked && (
            <View style={styles.buttons}>
              <Button icon="calendar-outline" title="Book" disabled={paused} onPress={handleBookPress} style={{ flex: 1 }} />
              <Button variant="outline" icon="chatbubble-outline" title="Message" onPress={handleMessagePress} disabled={!user?.uid} style={{ flex: 1 }} />
            </View>
          )}
        </ScrollView>
      )}
    </View>
  );
}

/** A small label with text under it. Renders nothing if there's no text. */
function Info({ label, text }: { label: string; text?: string }) {
  if (!text) return null;
  return (
    <View style={{ marginTop: Polished.spacing.md }}>
      <Text style={[ui.muted, { fontWeight: "600" }]}>{label}</Text>
      <Text style={ui.body}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: "center" },
  ratingRow: { justifyContent: "center", marginTop: Polished.spacing.sm },
  section: { marginTop: Polished.spacing.lg },
  photo: { width: SCREEN_WIDTH * 0.55, height: 220, borderRadius: Polished.radius.lg, marginRight: Polished.spacing.md },
  tierRow: { paddingVertical: Polished.spacing.sm },
  price: { ...Polished.typography.bodyMedium, color: Polished.colors.primary, fontWeight: "700" },
  review: { paddingVertical: Polished.spacing.sm, borderTopWidth: 1, borderTopColor: Polished.colors.borderLight, gap: 4 },
  buttons: { flexDirection: "row", gap: Polished.spacing.md, marginTop: Polished.spacing.xl },
});
