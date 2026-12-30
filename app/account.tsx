import { BlockedNote } from '@/components/SafetyMenu';
import { BackHeader, Button, ui } from '@/components/ui';
import { Polished } from '@/constants/theme';
import { useAuth } from '@/contexts/AuthContext';
import { auth, functions } from '@/firebase/config';
import { openPage } from '@/lib/pages';
import { useBlocks } from '@/lib/useBlocks';
import { getUserName } from '@/lib/utils';
import { signOut } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import React, { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** Who you blocked, help and terms, and deleting your account. Opened from Profile. */
export default function AccountScreen() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const blocked = useBlocks();
  const [deleting, setDeleting] = useState(false);

  const deleteAccount = async () => {
    setDeleting(true);
    try {
      await httpsCallable(functions, 'deleteMyAccount')(); // functions/accounts.js
    } catch (error) {
      console.error('Delete account error:', error);
      Alert.alert('Your account wasn’t deleted', 'Please check your connection and try again.');
      setDeleting(false);
      return;
    }
    await signOut(auth); // the auth guard in _layout.tsx goes to the sign-in screen
    Alert.alert('Your account is deleted');
  };

  const handleDelete = () =>
    Alert.alert('Delete your account?', 'This can’t be undone. Your upcoming bookings are cancelled too.', [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: deleteAccount },
    ]);

  return (
    <View style={[ui.screen, styles.page, { paddingTop: insets.top + Polished.spacing.lg }]}>
      <BackHeader title="Account" />
      <ScrollView contentContainerStyle={{ paddingBottom: 48, gap: Polished.spacing.lg }} showsVerticalScrollIndicator={false}>
        <View style={ui.card}>
          <Text style={ui.label}>Signed in as</Text>
          <Text style={ui.body}>{user?.email ?? 'App Review'}</Text>
        </View>

        <View style={[ui.card, { gap: Polished.spacing.sm }]}>
          <Text style={[ui.label, { marginBottom: 0 }]}>Blocked people</Text>
          {blocked?.length ? (
            blocked.map((uid) => <BlockedPerson key={uid} uid={uid} />)
          ) : (
            <Text style={ui.body}>{blocked ? 'Nobody. To block someone, tap ••• on their page or in a chat.' : 'Loading…'}</Text>
          )}
        </View>

        <View style={{ gap: Polished.spacing.sm }}>
          <Button variant="secondary" title="Help and contact" onPress={() => openPage('help')} />
          <Button variant="secondary" title="Terms" onPress={() => openPage('terms')} />
          <Button variant="secondary" title="Privacy policy" onPress={() => openPage('privacy')} />
        </View>

        <View style={ui.card}>
          <Text style={ui.label}>Delete account</Text>
          <Text style={[ui.body, { marginBottom: Polished.spacing.lg }]}>
            This deletes your profile, photos, reviews and chats. People you had bookings with still see them in their list, without your name. We
            keep any reports, and chats someone reported.
          </Text>
          <Button variant="dangerOutline" title="Delete my account" loading={deleting} onPress={handleDelete} />
        </View>
      </ScrollView>
    </View>
  );
}

function BlockedPerson({ uid }: { uid: string }) {
  const [name, setName] = useState('');
  useEffect(() => {
    let mounted = true;
    getUserName(uid).then((n) => { if (mounted) setName(n); });
    return () => { mounted = false; };
  }, [uid]);
  return <BlockedNote who={uid} name={name} />;
}

const styles = StyleSheet.create({ page: { paddingHorizontal: Polished.spacing.xl } });
