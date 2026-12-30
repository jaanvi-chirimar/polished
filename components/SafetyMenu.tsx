import { Button, ui } from '@/components/ui';
import { Polished } from '@/constants/theme';
import { useAuth } from '@/contexts/AuthContext';
import { blockPerson, ReportSource, unblockPerson } from '@/lib/safety';
import { useBlocks } from '@/lib/useBlocks';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, Alert, Text, TouchableOpacity, View } from 'react-native';

const failed = (error: unknown) => {
  console.error('Block error:', error);
  Alert.alert('That didn’t work', 'Please check your connection and try again.');
};

/** Asks first, then blocks. */
export function confirmBlock(me: string, who: string, name: string, { onStart, onDone }: { onStart?: () => void; onDone?: () => void } = {}) {
  Alert.alert(
    `Block ${name}?`,
    'You won’t be able to message or book each other. Any open or upcoming bookings you have together are cancelled. We don’t tell them you blocked them.',
    [
      { text: 'Go back', style: 'cancel' },
      {
        text: 'Block',
        style: 'destructive',
        onPress: () => {
          onStart?.();
          blockPerson(me, who).catch(failed).finally(onDone);
        },
      },
    ]
  );
}

/** The "…" at the top of a chat, artist page or booking: report or block that person. */
export default function SafetyMenu({ who, name, from, refId = '' }: { who: string; name: string; from: ReportSource; refId?: string }) {
  const { user } = useAuth();
  const blocked = useBlocks();
  const [working, setWorking] = useState(false);
  if (!user || !blocked) return null;

  const open = () =>
    Alert.alert(name, undefined, [
      { text: 'Report', onPress: () => router.push({ pathname: '/report', params: { about: who, name, from, refId } }) },
      blocked.includes(who)
        ? { text: 'Unblock', onPress: () => { unblockPerson(user.uid, who).catch(failed); } }
        : {
            text: 'Block',
            style: 'destructive',
            onPress: () => confirmBlock(user.uid, who, name, { onStart: () => setWorking(true), onDone: () => setWorking(false) }),
          },
      { text: 'Cancel', style: 'cancel' },
    ]);

  return working ? (
    <ActivityIndicator color={Polished.colors.primary} />
  ) : (
    <TouchableOpacity onPress={open} hitSlop={10} accessibilityLabel={`Report or block ${name}`}>
      <Ionicons name="ellipsis-horizontal" size={24} color={Polished.colors.text} />
    </TouchableOpacity>
  );
}

/** Shown in place of messaging or booking someone you blocked. */
export function BlockedNote({ who, name }: { who: string; name: string }) {
  const { user } = useAuth();
  const [working, setWorking] = useState(false);
  if (!user) return null;
  const unblock = () => {
    setWorking(true);
    unblockPerson(user.uid, who).catch(failed).finally(() => setWorking(false));
  };
  return (
    <View style={[ui.row, { gap: Polished.spacing.md }]}>
      <Text style={[ui.body, { flex: 1 }]}>You blocked {name}.</Text>
      <Button small variant="outline" title="Unblock" loading={working} onPress={unblock} />
    </View>
  );
}
