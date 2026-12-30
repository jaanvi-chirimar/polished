import PhotoEditor from '@/components/PhotoEditor';
import { FieldError } from '@/components/profile/ProfileFields';
import { BackHeader, Button, CenterMessage, ui } from '@/components/ui';
import { Polished } from '@/constants/theme';
import { useAuth, UserProfile } from '@/contexts/AuthContext';
import { Application, MAX_BIO, MAX_PHOTOS, MIN_BIO, MIN_PHOTOS, sendApplication, useMyApplication } from '@/lib/applications';
import { checkWords } from '@/lib/checkWords';
import { turnOnNotifications } from '@/lib/notifications';
import { useUploadCleanup } from '@/lib/portfolio';
import { buildFullName } from '@/lib/utils';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** "Become a nail artist": the application. An admin reviews it in /admin. */
export default function ApplyScreen() {
  const insets = useSafeAreaInsets();
  const { userProfile, isTech } = useAuth();
  const application = useMyApplication();

  if (!userProfile || application === undefined) return <CenterMessage loading />;

  const canApply = !isTech && (!application || application.status === 'declined');

  return (
    <View style={[ui.screen, styles.page, { paddingTop: insets.top + Polished.spacing.lg }]}>
      <BackHeader title="Become a nail artist" />
      {!canApply ? (
        <>
          <CenterMessage
            icon="checkmark-circle-outline"
            title={isTech || application?.status === 'approved' ? 'You’re approved!' : 'Application sent!'}
            subtitle={
              isTech || application?.status === 'approved'
                ? 'You’re a nail artist on Polished.'
                : 'We’ll look at it soon. You can check on it from Home, and book nails while you wait.'
            }
          />
          <Button title="Done" onPress={() => router.back()} style={{ marginBottom: insets.bottom + Polished.spacing.lg }} />
        </>
      ) : (
        <ApplicationForm profile={userProfile} previous={application} />
      )}
    </View>
  );
}

function ApplicationForm({ profile, previous }: { profile: UserProfile; previous: Application | null }) {
  const { user } = useAuth();
  const [savedPhotos] = useState(previous?.photos ?? []);
  const [photos, setPhotos] = useState(savedPhotos);
  const [bio, setBio] = useState(previous?.bio ?? profile.nailTechProfile?.bio ?? '');
  const [instagram, setInstagram] = useState(previous?.instagramHandle ?? profile.instagramHandle ?? '');
  const [showErrors, setShowErrors] = useState(false);
  const [sending, setSending] = useState(false);
  const keepPhotos = useUploadCleanup(photos, savedPhotos);

  const description = bio.trim();
  const photoError =
    photos.length < MIN_PHOTOS ? `Add at least ${MIN_PHOTOS} photos` : photos.length > MAX_PHOTOS ? `Choose up to ${MAX_PHOTOS} photos` : undefined;
  const bioError = description.length < MIN_BIO ? 'Tell us a little more, 2–3 sentences' : undefined;

  const handleSend = async () => {
    setShowErrors(true);
    if (photoError || bioError || !user?.email || !checkWords([bio], { isPublic: true })) return;
    setSending(true);
    keepPhotos(photos); // Before sending: the form can close as soon as the application goes through.
    try {
      await sendApplication({
        uid: user.uid,
        name: buildFullName(profile.firstName, profile.lastName, 'No name'),
        email: user.email,
        bio: description,
        photos,
        instagramHandle: instagram.trim() || null,
      });
      turnOnNotifications(user.uid, { ask: true });
    } catch (error) {
      keepPhotos(savedPhotos);
      console.error('Application error:', error);
      Alert.alert('Couldn’t send', 'Please check your connection and try again.');
      setSending(false);
    }
  };

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      {previous?.declineReason ? (
        <View style={[ui.card, styles.gap]}>
          <Text style={[ui.label, { marginBottom: 4 }]}>What to fix</Text>
          <Text style={ui.body}>{previous.declineReason}</Text>
        </View>
      ) : null}

      <Text style={ui.label}>About your nails *</Text>
      <Text style={ui.hint}>How long have you done nails, and what are you best at?</Text>
      <TextInput
        style={[ui.input, ui.textArea, showErrors && bioError ? ui.inputError : null]}
        placeholder="I’ve been doing nails for 2 years, mostly gel sets for friends. I’m best at…"
        placeholderTextColor={Polished.colors.textMuted}
        value={bio}
        onChangeText={setBio}
        maxLength={MAX_BIO}
        multiline
      />
      <FieldError message={showErrors ? bioError : undefined} />

      <Text style={ui.label}>Instagram (optional)</Text>
      <Text style={ui.hint}>This helps us see the photos are yours.</Text>
      <TextInput
        style={ui.input}
        placeholder="@yourhandle"
        placeholderTextColor={Polished.colors.textMuted}
        value={instagram}
        onChangeText={(text) => {
          const handle = text.replace(/^@+/, '');
          setInstagram(handle ? `@${handle}` : '');
        }}
        maxLength={60}
        autoCapitalize="none"
        autoCorrect={false}
      />

      <Text style={ui.label}>Photos of your work *</Text>
      <Text style={ui.hint}>At least {MIN_PHOTOS}, and only nails you did yourself.</Text>
      <PhotoEditor uid={profile.uid} photos={photos} onChange={setPhotos} />
      <FieldError message={showErrors ? photoError : undefined} />

      <Button title="Send application" loading={sending} onPress={handleSend} style={{ marginTop: Polished.spacing.sm }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: Polished.spacing.xl },
  content: { paddingBottom: 48 },
  gap: { marginBottom: Polished.spacing.lg },
});
