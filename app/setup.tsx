import SetupWizard from '@/components/SetupWizard';
import { newProfile, useAuth } from '@/contexts/AuthContext';

/** First sign-in. Everyone starts as a customer; becoming a nail artist needs an approved application. */
export default function SetupScreen() {
  const { user, userProfile } = useAuth();
  const base = userProfile ?? (user && newProfile(user));
  return <SetupWizard mode="new" start={base && { ...base, roles: ['user'] }} />;
}
