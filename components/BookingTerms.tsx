import { ui } from '@/components/ui';
import { Polished } from '@/constants/theme';
import { formatDuration } from '@/lib/booking';
import { formatDateTime } from '@/lib/utils';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Text, View } from 'react-native';

/** When, how long, what and how much. */
export default function BookingTerms({ dateTime, duration, service, price }: { dateTime: Date; duration?: number; service: string; price: string }) {
  return (
    <View style={{ gap: 4 }}>
      <Line icon="calendar-outline" text={formatDateTime(dateTime)} />
      {duration ? <Line icon="time-outline" text={formatDuration(duration)} /> : null}
      {service ? <Line icon="sparkles-outline" text={service} /> : null}
      <Line icon="cash-outline" text={price} />
    </View>
  );
}

function Line({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  return (
    <View style={[ui.row, { alignItems: 'flex-start' }]}>
      <Ionicons name={icon} size={16} color={Polished.colors.textMuted} style={{ marginTop: 3 }} />
      <Text style={[ui.body, { flex: 1 }]} selectable>{text}</Text>
    </View>
  );
}
