import { ui } from '@/components/ui';
import { Polished } from '@/constants/theme';
import { useAuth } from '@/contexts/AuthContext';
import { useMyApplication } from '@/lib/applications';
import { Ionicons } from '@expo/vector-icons';
import { Href, router } from 'expo-router';
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

type Content = { icon: keyof typeof Ionicons.glyphMap; title: string; text: string; href?: Href };

/**
 * Where a customer's nail artist application stands, and what to do next.
 * `invite` also shows a card to people who haven't applied.
 */
export default function ApplicationCard({ invite }: { invite?: boolean }) {
  const { isTech } = useAuth();
  const application = useMyApplication();
  if (isTech || application === undefined) return null;

  const content: Content | null = !application
    ? invite
      ? { icon: 'sparkles', title: 'Become a nail artist', text: 'Apply to take bookings on Polished', href: '/apply' }
      : null
    : {
        pending: { icon: 'time-outline', title: 'Your application is being reviewed', text: 'You can book nails while you wait.' } as Content,
        declined: {
          icon: 'create-outline',
          title: 'Your application needs a change',
          text: `${application.declineReason || 'Not approved yet.'} Tap to fix it and send it again.`,
          href: '/apply',
        } as Content,
        approved: {
          icon: 'checkmark-circle-outline',
          title: 'You’re approved!',
          text: 'Add your services, hours and prices to go live.',
          href: '/artist-setup',
        } as Content,
      }[application.status];

  if (!content) return null;
  const { icon, title, text, href } = content;

  return (
    <TouchableOpacity style={[ui.card, ui.row, styles.card]} onPress={() => href && router.push(href)} disabled={!href} activeOpacity={0.85}>
      <View style={styles.icon}>
        <Ionicons name={icon} size={22} color={Polished.colors.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[ui.label, { marginBottom: 2 }]}>{title}</Text>
        <Text style={ui.caption}>{text}</Text>
      </View>
      {href ? <Ionicons name="chevron-forward" size={18} color={Polished.colors.textMuted} /> : null}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: { gap: Polished.spacing.md, marginBottom: Polished.spacing.lg, borderColor: Polished.colors.primary + '40' },
  icon: { width: 40, height: 40, borderRadius: 20, backgroundColor: Polished.colors.primary + '15', alignItems: 'center', justifyContent: 'center' },
});
