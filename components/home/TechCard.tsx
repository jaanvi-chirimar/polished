import { ui } from '@/components/ui';
import { Polished } from '@/constants/theme';
import { isPaused, priceFrom, Tech } from '@/lib/techs';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

/** One artist in the list on Home. */
export default function TechCard({ tech, availableToday }: { tech: Tech; availableToday: boolean }) {
  const cover = tech.profile.portfolio?.[0];
  const price = priceFrom(tech.profile);
  return (
    <TouchableOpacity
      style={[ui.card, styles.techCard]}
      onPress={() => router.push({ pathname: '/tech/[id]', params: { id: tech.id } })}
      activeOpacity={0.85}
    >
      {cover ? (
        <Image source={{ uri: cover }} style={styles.techImage} contentFit="cover" />
      ) : (
        <View style={[styles.techImage, styles.techImagePlaceholder]}>
          <Ionicons name="person" size={28} color={Polished.colors.primary} />
        </View>
      )}
      <View style={{ padding: Polished.spacing.md, gap: Polished.spacing.xs }}>
        <Text style={[ui.label, { marginBottom: 0 }]} numberOfLines={1}>{tech.name}</Text>
        {tech.location ? (
          <View style={[ui.row, { gap: 4 }]}>
            <Ionicons name="location-outline" size={12} color={Polished.colors.textMuted} />
            <Text style={[ui.muted, { fontSize: 11 }]} numberOfLines={1}>{tech.location}</Text>
          </View>
        ) : null}
        {price ? <Text style={ui.caption}>From ${price}</Text> : null}
        {isPaused(tech.profile) ? <Text style={[styles.badge, styles.badgePaused]}>Not booking now</Text> : null}
        {availableToday && <Text style={styles.badge}>Available today</Text>}
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  techCard: { flex: 1, padding: 0, overflow: 'hidden' },
  techImage: { width: '100%', height: 140 },
  techImagePlaceholder: { backgroundColor: Polished.colors.accent + '40', alignItems: 'center', justifyContent: 'center' },
  badge: {
    ...Polished.typography.caption,
    fontSize: 10,
    fontWeight: '600',
    color: Polished.colors.success,
    backgroundColor: Polished.colors.success + '25',
    alignSelf: 'flex-start',
    paddingHorizontal: Polished.spacing.sm,
    paddingVertical: 4,
    borderRadius: Polished.radius.sm,
    overflow: 'hidden',
  },
  badgePaused: { color: Polished.colors.textSecondary, backgroundColor: Polished.colors.borderLight },
});
