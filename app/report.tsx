import FormScroll from '@/components/FormScroll';
import { BackHeader, Button, Chip, ui } from '@/components/ui';
import { Polished } from '@/constants/theme';
import { useAuth } from '@/contexts/AuthContext';
import { blockPerson, REPORT_REASONS, ReportSource, sendReport } from '@/lib/safety';
import { useBlocks } from '@/lib/useBlocks';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { Alert, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** Reporting someone. Admins see it in /reports. */
export default function ReportScreen() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { about, name, from, refId = '' } = useLocalSearchParams<{ about: string; name: string; from: ReportSource; refId?: string }>();
  const alreadyBlocked = useBlocks()?.includes(about);
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [alsoBlock, setAlsoBlock] = useState(false);
  const [sending, setSending] = useState(false);

  const handleSend = async () => {
    if (!user) return;
    setSending(true);
    try {
      await sendReport({ by: user.uid, about, from, refId, reason, details });
    } catch (error) {
      console.error('Report error:', error);
      Alert.alert('Couldn’t send your report', 'Please check your connection and try again.');
      setSending(false);
      return;
    }
    // The report is in either way, so a problem here shouldn't look like it wasn't sent.
    const blocked = !alsoBlock || (await blockPerson(user.uid, about).then(() => true, (error) => { console.error('Block error:', error); return false; }));
    router.back();
    Alert.alert('Thank you', blocked ? 'We got your report and will look at it soon.' : `We got your report, but blocking ${name} didn’t finish. Please try blocking them again.`);
  };

  return (
    <View style={[ui.screen, styles.page, { paddingTop: insets.top + Polished.spacing.lg }]}>
      <BackHeader title={`Report ${name}`} />
      <FormScroll contentContainerStyle={{ paddingBottom: 48 }}>
        <Text style={ui.label}>What’s wrong?</Text>
        <View style={ui.chipRow}>
          {REPORT_REASONS.map((r) => (
            <Chip key={r} label={r} selected={reason === r} onPress={() => setReason(r)} />
          ))}
        </View>
        <Text style={ui.label}>What happened? (optional)</Text>
        <TextInput
          style={[ui.input, ui.textArea]}
          placeholder="Anything that helps us understand"
          placeholderTextColor={Polished.colors.textMuted}
          value={details}
          onChangeText={setDetails}
          maxLength={1000}
          multiline
        />
        {alreadyBlocked === false && (
          <TouchableOpacity style={[ui.row, styles.gap]} onPress={() => setAlsoBlock(!alsoBlock)} activeOpacity={0.8}>
            <Ionicons name={alsoBlock ? 'checkbox' : 'square-outline'} size={22} color={Polished.colors.primary} />
            <Text style={[ui.body, { flex: 1, color: Polished.colors.text }]}>Also block {name}</Text>
          </TouchableOpacity>
        )}
        <Text style={ui.hint}>
          {from === 'chat' ? 'The Polished team will be able to read this chat. ' : from === 'booking' ? 'The Polished team will be able to see this booking, but not the address. ' : ''}We don’t tell {name} who reported them. If you’re in danger, call 911.
        </Text>
        <Button title="Send report" loading={sending} disabled={!reason} onPress={handleSend} />
      </FormScroll>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: Polished.spacing.xl },
  gap: { marginBottom: Polished.spacing.lg },
});
