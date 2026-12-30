import FormScroll from '@/components/FormScroll';
import { BackHeader, Button, CenterMessage, Chip, ui } from '@/components/ui';
import { Polished } from '@/constants/theme';
import { useAuth } from '@/contexts/AuthContext';
import { Application, ApplicationStatus, reviewApplication, subscribeToApplications } from '@/lib/applications';
import { Image } from 'expo-image';
import React, { useEffect, useState } from 'react';
import {
  Alert, FlatList, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const TABS: { label: string; statuses: ApplicationStatus[]; empty: string }[] = [
  { label: 'Waiting', statuses: ['pending'], empty: 'Nobody is waiting' },
  { label: 'Approved', statuses: ['approved'], empty: 'Nobody approved yet' },
  { label: 'Not approved', statuses: ['declined'], empty: 'Nobody here' },
];

const REASONS = [
  'Please add clearer photos.',
  'Please only use photos of nails you did yourself.',
  'Please tell us more about your experience.',
];

/** Admins review nail artist applications here. Who is an admin is set at admins/{uid} in the Firebase console. */
export default function AdminScreen() {
  const insets = useSafeAreaInsets();
  const { user, isAdmin } = useAuth();
  const [tabIndex, setTabIndex] = useState(0);
  const [loaded, setLoaded] = useState<{ tab: number; items: Application[]; failed?: boolean } | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);

  useEffect(() => {
    if (!isAdmin) return;
    return subscribeToApplications(
      TABS[tabIndex].statuses,
      (items) => setLoaded({ tab: tabIndex, items }),
      () => setLoaded({ tab: tabIndex, items: [], failed: true })
    );
  }, [isAdmin, tabIndex]);

  const current = loaded?.tab === tabIndex ? loaded : null;

  return (
    <View style={[ui.screen, { paddingTop: insets.top + Polished.spacing.lg, paddingHorizontal: Polished.spacing.xl }]}>
      <BackHeader title="Artist applications" />
      {!isAdmin ? (
        <CenterMessage icon="lock-closed-outline" title="Admins only" />
      ) : (
        <>
          <View style={ui.chipRow}>
            {TABS.map((tab, i) => (
              <Chip key={tab.label} label={tab.label} selected={i === tabIndex} onPress={() => setTabIndex(i)} />
            ))}
          </View>
          {!current ? (
            <CenterMessage loading />
          ) : current.failed ? (
            <CenterMessage icon="alert-circle-outline" title="Couldn’t load applications" subtitle="Check your connection and open this again." />
          ) : current.items.length === 0 ? (
            <CenterMessage icon="checkmark-circle-outline" title={TABS[tabIndex].empty} />
          ) : (
            <FlatList
              data={current.items}
              keyExtractor={(a) => a.uid}
              contentContainerStyle={{ paddingBottom: insets.bottom + Polished.spacing.xxl }}
              renderScrollComponent={(props) => <FormScroll {...props} />}
              renderItem={({ item }) => <ApplicationReview application={item} isMine={item.uid === user?.uid} onOpenPhoto={setPhoto} />}
            />
          )}
        </>
      )}

      <Modal visible={!!photo} transparent animationType="fade" onRequestClose={() => setPhoto(null)}>
        <Pressable style={styles.photoBackdrop} onPress={() => setPhoto(null)} accessibilityLabel="Close photo">
          {photo ? <Image source={{ uri: photo }} style={styles.photoFull} contentFit="contain" /> : null}
        </Pressable>
      </Modal>
    </View>
  );
}

function ApplicationReview({
  application,
  isMine,
  onOpenPhoto,
}: {
  application: Application;
  isMine: boolean;
  onOpenPhoto: (url: string) => void;
}) {
  const { uid, name, email, bio, photos, instagramHandle, status, declineReason, createdAt } = application;
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  const save = async (decision: Parameters<typeof reviewApplication>[1]) => {
    setSaving(true);
    try {
      await reviewApplication(uid, decision); // the card then leaves this list
    } catch (error) {
      console.error('Review error:', error);
      Alert.alert('Couldn’t save', 'Please check your connection and try again.');
      setSaving(false);
    }
  };

  const handleApprove = () =>
    Alert.alert(`Approve ${name}?`, 'They can then add prices and hours, and show up in the app.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Approve', onPress: () => save({ approve: true }) },
    ]);

  const openInstagram = () => {
    const handle = instagramHandle?.replace(/^@/, '') ?? '';
    Linking.openURL(`https://www.instagram.com/${encodeURIComponent(handle)}`).catch(() => {});
  };

  return (
    <View style={[ui.card, styles.card]}>
      <Text style={ui.subtitle}>{name}</Text>
      <Text style={ui.caption}>
        {email}
        {createdAt ? ` · ${createdAt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : ''}
      </Text>
      {instagramHandle ? (
        <TouchableOpacity onPress={openInstagram} hitSlop={8} accessibilityRole="link">
          <Text style={[ui.caption, styles.link]}>{instagramHandle}</Text>
        </TouchableOpacity>
      ) : null}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.photos}>
        {photos.map((url, i) => (
          <TouchableOpacity key={url} onPress={() => onOpenPhoto(url)} accessibilityLabel={`Open photo ${i + 1}`}>
            <Image source={{ uri: url }} style={styles.photo} contentFit="cover" />
          </TouchableOpacity>
        ))}
      </ScrollView>
      <Text style={ui.body}>{bio}</Text>
      {status === 'declined' && declineReason ? <Text style={ui.muted}>Reason: {declineReason}</Text> : null}

      {status === 'approved' ? null : isMine ? (
        <Text style={ui.muted}>This one is yours, so another admin has to review it.</Text>
      ) : declining ? (
        <>
          <Text style={[ui.label, { marginBottom: 0 }]}>What should they fix?</Text>
          <View style={[ui.chipRow, { marginBottom: 0 }]}>
            {REASONS.map((r) => (
              <Chip key={r} label={r} selected={reason === r} onPress={() => setReason(r)} />
            ))}
          </View>
          <TextInput
            style={[ui.input, { marginBottom: 0 }]}
            placeholder="Or write your own. They’ll see this."
            placeholderTextColor={Polished.colors.textMuted}
            value={reason}
            onChangeText={setReason}
            maxLength={500}
            multiline
          />
          <View style={styles.buttons}>
            <Button variant="secondary" title="Back" onPress={() => setDeclining(false)} style={{ flex: 1 }} />
            <Button
              title="Send"
              loading={saving}
              disabled={!reason.trim()}
              onPress={() => save({ approve: false, reason: reason.trim() })}
              style={{ flex: 1 }}
            />
          </View>
        </>
      ) : (
        <View style={styles.buttons}>
          {status === 'pending' ? (
            <Button variant="secondary" title="Not yet" disabled={saving} onPress={() => setDeclining(true)} style={{ flex: 1 }} />
          ) : null}
          <Button title="Approve" loading={saving} onPress={handleApprove} style={{ flex: 1 }} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: Polished.spacing.sm, marginBottom: Polished.spacing.lg },
  link: { color: Polished.colors.primaryDark, fontWeight: '600' },
  photos: { gap: Polished.spacing.sm, paddingVertical: Polished.spacing.sm },
  photo: { width: 120, height: 120, borderRadius: Polished.radius.md, backgroundColor: Polished.colors.borderLight },
  buttons: { flexDirection: 'row', gap: Polished.spacing.md, marginTop: Polished.spacing.sm },
  photoBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', justifyContent: 'center' },
  photoFull: { width: '100%', height: '80%' },
});
