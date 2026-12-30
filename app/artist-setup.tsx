import SetupWizard from '@/components/SetupWizard';
import { CenterMessage, Screen } from '@/components/ui';
import { useAuth } from '@/contexts/AuthContext';
import { useMyApplication } from '@/lib/applications';
import React from 'react';

/** For approved applicants: add services, hours and prices, then go live. Starts from what they sent in. */
export default function ArtistSetupScreen() {
  const { userProfile } = useAuth();
  const application = useMyApplication();

  if (!userProfile || application === undefined) return <CenterMessage loading />;
  if (application?.status !== 'approved') {
    return (
      <Screen>
        <CenterMessage icon="time-outline" title="Not approved yet" subtitle="You can set this up once your application is approved." />
      </Screen>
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
