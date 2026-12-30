import SetupWizard from '@/components/SetupWizard';
import { BackHeader, CenterMessage, ui } from '@/components/ui';
import { Polished } from '@/constants/theme';
import { useAuth } from '@/contexts/AuthContext';
import { useMyApplication } from '@/lib/applications';
import React from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** For approved applicants: add services, hours and prices, then go live. Starts from what they sent in. */
export default function ArtistSetupScreen() {
  const insets = useSafeAreaInsets();
  const { userProfile } = useAuth();
  const application = useMyApplication();

  if (!userProfile || application === undefined) return <CenterMessage loading />;
  if (application?.status !== 'approved') {
    return (
      <View style={[ui.screen, { paddingTop: insets.top + Polished.spacing.lg, paddingHorizontal: Polished.spacing.xl }]}>
        <BackHeader />
        <CenterMessage icon="time-outline" title="Not approved yet" subtitle="You can set this up once your application is approved." />
      </View>
    );
  }

  const old = userProfile.nailTechProfile;
  return (
    <SetupWizard
      mode="artist"
      start={{
        ...userProfile,
        roles: userProfile.roles.includes('user') ? ['user', 'nailTech'] : ['nailTech'],
        instagramHandle: userProfile.instagramHandle ?? application.instagramHandle ?? undefined,
        nailTechProfile: {
          ...old,
          usePricingTiers: old?.usePricingTiers ?? true,
          bio: old?.bio ?? application.bio,
          portfolio: old?.portfolio?.length ? old.portfolio : application.photos,
        },
      }}
    />
  );
}
