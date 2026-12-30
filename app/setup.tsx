import SetupWizard from '@/components/SetupWizard';
import { useAuth } from '@/contexts/AuthContext';

/** First sign-in. Everyone starts as a customer; becoming a nail artist needs an approved application. */
export default function SetupScreen() {
  const { user, userProfile } = useAuth();
  const base = userProfile ?? (user ? { uid: user.uid, email: user.email, roles: [], profileCompleted: false } : null);
  return <SetupWizard mode="new" start={base && { ...base, roles: ['user'] }} />;
}
