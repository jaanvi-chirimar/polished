import FormScroll from '@/components/FormScroll';
import { Button, CheckRow, ChipGroup, Input, Screen, ui } from '@/components/ui';
import { Polished } from '@/constants/theme';
import { useAuth } from '@/contexts/AuthContext';
import { blockPerson, REPORT_REASONS, ReportSource, sendReport } from '@/lib/safety';
import { showError } from '@/lib/showError';
import { useBlocks } from '@/lib/useBlocks';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { Alert, Text, View } from 'react-native';

/** Reporting someone. Admins see it in /reports. */
export default function ReportScreen() {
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
      showError('Report', error, 'Couldn’t send your report');
      setSending(false);
      return;
    }
    // The report is in either way, so a problem here shouldn't look like it wasn't sent.
    const blocked = !alsoBlock || (await blockPerson(user.uid, about).then(() => true, (error) => { console.error('Block error:', error); return false; }));
    router.back();
    Alert.alert('Thank you', blocked ? 'We got your report and will look at it soon.' : `We got your report, but blocking ${name} didn’t finish. Please try blocking them again.`);
  };

  return (
    <Screen title={`Report ${name}`}>
      <FormScroll contentContainerStyle={ui.scrollEnd}>
        <Text style={ui.label}>What’s wrong?</Text>
        <ChipGroup options={REPORT_REASONS} selected={reason} onSelect={setReason} />
        <Text style={ui.label}>What happened? (optional)</Text>
        <Input
          placeholder="Anything that helps us understand"
          value={details}
          onChangeText={setDetails}
          maxLength={1000}
          multiline
        />
        {alreadyBlocked === false && (
          <View style={{ marginBottom: Polished.spacing.lg }}>
            <CheckRow label={`Also block ${name}`} checked={alsoBlock} onChange={setAlsoBlock} />
          </View>
        )}
        <Text style={ui.hint}>
          {from === 'chat' ? 'The Polished team will be able to read this chat. ' : from === 'booking' ? 'The Polished team will be able to see this booking, but not the address. ' : ''}We don’t tell {name} who reported them. If you’re in danger, call 911.
        </Text>
        <Button title="Send report" loading={sending} disabled={!reason} onPress={handleSend} />
      </FormScroll>
    </Screen>
  );
}
