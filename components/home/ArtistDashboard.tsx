import { ArtistStatus, goToBookings, goToProfile, HomeHeader, PausedCard, StatusCard } from '@/components/home/HomeCards';
import { ui } from '@/components/ui';
import { Polished } from '@/constants/theme';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

/** Home for artists who don't book for themselves. */
export default function ArtistDashboard({ firstName, paused, status }: { firstName?: string; paused: boolean; status: ArtistStatus }) {
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  return (
    <ScrollView style={ui.screen} contentContainerStyle={[ui.tab, { paddingBottom: Polished.spacing.xxxl }]}>
      <HomeHeader title={`${greeting}, ${firstName || 'there'} 👋`} subtitle="Here’s your overview" />

      {paused && <PausedCard />}
      <View style={styles.cards}>
        <StatCard value={status.pendingCount} label={'Pending\nRequests'} icon="time-outline" color={Polished.colors.primary} />
        <StatCard value={status.confirmedCount} label={'Upcoming\nConfirmed'} icon="checkmark-circle-outline" color={Polished.colors.success} />
      </View>

      {status.next ? (
        <StatusCard status={status} />
      ) : (
        <View style={[ui.card, ui.row, { marginBottom: Polished.spacing.lg }]}>
          <Ionicons name="checkmark-circle-outline" size={24} color={Polished.colors.success} />
          <Text style={[ui.body, { flex: 1 }]}>No upcoming appointments. You’re all clear!</Text>
        </View>
      )}

      <Text style={[ui.muted, { marginVertical: Polished.spacing.sm }]}>Quick Actions</Text>
      <View style={styles.cards}>
        <QuickAction icon="calendar-outline" label="Bookings" onPress={goToBookings} />
        <QuickAction icon="mail-outline" label="Messages" onPress={() => router.push('/(tabs)/inbox')} />
        <QuickAction icon="person-outline" label="My Profile" onPress={goToProfile} />
      </View>
    </ScrollView>
  );
}

function StatCard({ value, label, icon, color }: { value: number; label: string; icon: keyof typeof Ionicons.glyphMap; color: string }) {
  return (
    <TouchableOpacity style={[ui.card, { flex: 1 }]} onPress={goToBookings} activeOpacity={0.85}>
      <Text style={styles.statNumber}>{value}</Text>
      <Text style={ui.caption}>{label}</Text>
      <Ionicons name={icon} size={18} color={color} style={styles.statIcon} />
    </TouchableOpacity>
  );
}

function QuickAction({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <TouchableOpacity style={[ui.card, styles.quickAction]} onPress={onPress} activeOpacity={0.85}>
      <Ionicons name={icon} size={22} color={Polished.colors.primary} />
      <Text style={[ui.caption, { color: Polished.colors.text, fontWeight: '600' }]}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  cards: { flexDirection: 'row', gap: Polished.spacing.md, marginBottom: Polished.spacing.lg },
  statNumber: { ...Polished.typography.title, fontSize: 32, lineHeight: 36, color: Polished.colors.text },
  statIcon: { position: 'absolute', top: Polished.spacing.md, right: Polished.spacing.md },
  quickAction: { flex: 1, alignItems: 'center', gap: Polished.spacing.sm },
});
