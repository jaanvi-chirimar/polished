import SafetyMenu, { BlockedNote } from '@/components/SafetyMenu';
import { Button, CenterMessage, Chip, Screen, Stars, ui } from '@/components/ui';
import { Polished } from '@/constants/theme';
import { useAuth } from '@/contexts/AuthContext';
import { getThreadId } from '@/lib/chat';
import { fetchReviews, ReviewSummary } from '@/lib/reviews';
import { enabledTiers, fetchTech, isPaused, priceFrom, Tech } from '@/lib/techs';
import { useBlocks } from '@/lib/useBlocks';
import { formatSchedule } from '@/lib/time';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Dimensions, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

const SCREEN_WIDTH = Dimensions.get('window').width;

export default function TechProfile() {
  const { user } = useAuth();
  const { id, name } = useLocalSearchParams<{ id?: string; name?: string }>();
  const router = useRouter();

  const [tech, setTech] = useState<Tech | null>(null);
  const [reviews, setReviews] = useState<ReviewSummary>({ average: null, count: 0, newest: [] });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    async function load() {
      if (!id) {
        setError('No ID provided');
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const loaded = await fetchTech(id);
        if (!mounted) return;
        if (!loaded) return setError('Tech not found');
        if (!loaded.isTech) return setError('User is not a nail tech');
        setTech(loaded);

        const loadedReviews = await fetchReviews(id);
        if (mounted) setReviews(loadedReviews);
      } catch (e: any) {
        if (mounted) setError(String(e));
      } finally {
        if (mounted) setLoading(false);
      }
    }
    load();
    return () => { mounted = false; };
  }, [id]);

  const techName = tech?.name ?? name ?? 'Nail Tech';
  const isOwnProfile = user?.uid === id;
  const profile = tech?.profile;
  const blocked = useBlocks();
  const isBlocked = !!id && !!blocked?.includes(id);

  function handleBookPress() {
    if (!id) return;
    router.push({ pathname: '/book/[id]', params: { id, name: techName } });
  }

  function handleMessagePress() {
    if (!id || !user?.uid) return;
    router.push(`/(tabs)/inbox/chat/${getThreadId(user.uid, id)}`);
  }

  const schedule = formatSchedule(profile?.availabilities?.schedule);
  const tiers = enabledTiers(profile);
  const startingPrice = tiers.length === 0 ? priceFrom(profile) : null;
  const paused = isPaused(profile);
  const policies = profile?.policies;

  return (
    <Screen
      title="Profile"
      gap={Polished.spacing.xxl}
      right={isOwnProfile ? <Button small variant="outline" title="Edit" onPress={() => router.push('/(tabs)/profile')} /> : tech ? <SafetyMenu who={tech.id} name={tech.name} from="profile" /> : null}
    >
      {loading ? (
        <CenterMessage loading />
      ) : error ? (
        <CenterMessage icon="alert-circle-outline" title={error} />
      ) : (
        <ScrollView contentContainerStyle={{ paddingBottom: Polished.spacing.xxxl }} showsVerticalScrollIndicator={false}>
          <Text style={[ui.title, styles.center]}>{techName}</Text>
          {reviews.average !== null && (
            <View style={[ui.row, styles.ratingRow]}>
              <Stars rating={reviews.average} size={16} />
              <Text style={ui.caption}>
                {reviews.average.toFixed(1)} ({reviews.count} review{reviews.count !== 1 ? 's' : ''})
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
            <Info label="Tools / Techniques" text={profile?.tools?.join(', ') || 'Not specified'} />
            <Info label="Designs" text={profile?.designs?.join(', ') || 'Not specified'} />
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
                  <Text style={ui.price}>${tier.price}</Text>
                </View>
              ))}
            </View>
          )}
          {startingPrice ? (
            <View style={[ui.card, styles.section]}>
              <Text style={ui.label}>Prices</Text>
              <Text style={ui.price}>From ${startingPrice}</Text>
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
            {reviews.newest.length === 0 && <Text style={ui.body}>No reviews yet.</Text>}
            {reviews.newest.filter((r) => !blocked?.includes(r.clientId)).map((r) => (
              <View key={r.id} style={styles.review}>
                <View style={[ui.row, { justifyContent: 'space-between' }]}>
                  <Text style={[ui.caption, { fontWeight: '600' }]}>{r.clientName}</Text>
                  <Stars rating={r.rating} size={13} />
                </View>
                {r.comment ? <Text style={ui.body}>{r.comment}</Text> : null}
                {r.clientId !== user?.uid && (
                  <TouchableOpacity
                    onPress={() => router.push({ pathname: '/report', params: { about: r.clientId, name: r.clientName, from: 'review', refId: r.id } })}
                    hitSlop={8}
                    style={{ alignSelf: 'flex-start' }}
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
    </Screen>
  );
}

/** A small label with text under it. Renders nothing if there's no text. */
function Info({ label, text }: { label: string; text?: string }) {
  if (!text) return null;
  return (
    <View style={{ marginTop: Polished.spacing.md }}>
      <Text style={[ui.muted, { fontWeight: '600' }]}>{label}</Text>
      <Text style={ui.body}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: 'center' },
  ratingRow: { justifyContent: 'center', marginTop: Polished.spacing.sm },
  section: { marginTop: Polished.spacing.lg },
  photo: { width: SCREEN_WIDTH * 0.55, height: 220, borderRadius: Polished.radius.lg, marginRight: Polished.spacing.md },
  tierRow: { paddingVertical: Polished.spacing.sm },
  review: { paddingVertical: Polished.spacing.sm, borderTopWidth: 1, borderTopColor: Polished.colors.borderLight, gap: 4 },
  buttons: { flexDirection: 'row', gap: Polished.spacing.md, marginTop: Polished.spacing.xl },
});
