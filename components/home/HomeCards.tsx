/** Pieces of Home that artists see, whether or not they also book for themselves. */
import { ui } from '@/components/ui';
import { Polished } from '@/constants/theme';
import { formatDateTime } from '@/lib/utils';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';

/** Where an artist's bookings stand. */
export type ArtistStatus = {
  next: { clientName: string; dateTime: Date } | null;
  pendingCount: number;
  confirmedCount: number;
};

export const goToBookings = () => router.push('/(tabs)/bookings');
export const goToProfile = () => router.push('/(tabs)/profile');

/** The title at the top, with a link to Profile. */
export function HomeHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: Polished.spacing.xxl }}>
      <View style={{ flex: 1 }}>
        <Text style={ui.title}>{title}</Text>
        {subtitle ? <Text style={ui.caption}>{subtitle}</Text> : null}
      </View>
      <TouchableOpacity onPress={goToProfile} hitSlop={8}>
        <Ionicons name="person-circle-outline" size={32} color={Polished.colors.text} />
      </TouchableOpacity>
    </View>
  );
}

/** A card with an icon that opens another screen. */
function LinkCard({ icon, onPress, children }: { icon: keyof typeof Ionicons.glyphMap; onPress: () => void; children: React.ReactNode }) {
  return (
    <TouchableOpacity style={[ui.card, ui.row, { marginBottom: Polished.spacing.lg }]} onPress={onPress} activeOpacity={0.85}>
      <Ionicons name={icon} size={22} color={Polished.colors.primary} />
      <View style={{ flex: 1 }}>{children}</View>
      <Ionicons name="chevron-forward" size={20} color={Polished.colors.textMuted} />
    </TouchableOpacity>
  );
}

export function PausedCard() {
  return (
    <LinkCard icon="pause-circle-outline" onPress={goToProfile}>
      <Text style={[ui.body, { color: Polished.colors.text }]}>Your bookings are paused</Text>
      <Text style={ui.muted}>Turn them back on in your profile.</Text>
    </LinkCard>
  );
}

/** Next appointment, or the number of pending requests. Opens Bookings. */
export function StatusCard({ status: { next, pendingCount } }: { status: ArtistStatus }) {
  return (
    <LinkCard icon="calendar-outline" onPress={goToBookings}>
      <Text style={ui.muted}>{next ? 'Next appointment' : 'Pending requests'}</Text>
      <Text style={[ui.body, { color: Polished.colors.text }]} numberOfLines={1}>
        {next
          ? `${next.clientName} · ${formatDateTime(next.dateTime)}`
          : `${pendingCount} booking${pendingCount !== 1 ? 's' : ''} awaiting your response`}
      </Text>
    </LinkCard>
  );
}
