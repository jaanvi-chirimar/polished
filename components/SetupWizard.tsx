import FormScroll from '@/components/FormScroll';
import PhotoEditor from '@/components/PhotoEditor';
import {
  BookingLimitStepper,
  ChipSelect,
  FieldError,
  LocationPicker,
  NameFields,
  PoliciesEditor,
  PricingEditor,
  RemovalAddOnEditor,
  ServicesFields,
  UsualLengthPicker,
} from '@/components/profile/ProfileFields';
import ScheduleEditor from '@/components/profile/ScheduleEditor';
import { Button, ui as fs } from '@/components/ui';
import {
  CUSTOMER_PREFERENCES_OPTIONS,
  PAYMENT_METHOD_OPTIONS,
  PREFERENCES_HINT,
  PREFERENCES_LABEL,
} from '@/constants/nailTechOptions';
import { Polished } from '@/constants/theme';
import { useAuth, UserProfile } from '@/contexts/AuthContext';
import { applyAfterSetup } from '@/lib/applications';
import { useUploadCleanup } from '@/lib/portfolio';
import { ErrorKey, formFromProfile, profileFromForm, useProfileForm, validateProfile } from '@/lib/profileForm';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

type Step = 'role' | 'basic' | 'prefs' | 'services' | 'schedule' | 'pricing';

/** Which required fields each step checks before moving on. */
const STEP_FIELDS: Record<Step, ErrorKey[]> = {
  role: [],
  basic: ['firstName', 'lastName'],
  prefs: [],
  services: ['location', 'services'],
  schedule: ['portfolio', 'availability'],
  pricing: ['pricing', 'payment', 'policies'],
};

const ROLE_CARDS = [
  { artist: false, title: 'I want my nails done', description: 'Find a student nail artist and book' },
  { artist: true, title: 'I do nails', description: 'Apply to be a nail artist. You can book too.' },
];

const STEPS: Record<'new' | 'artist', Step[]> = {
  new: ['role', 'basic', 'prefs'],
  artist: ['services', 'schedule', 'pricing'],
};

/**
 * The profile wizard. `new` is for first sign-in: everyone starts as a customer, and people
 * who do nails go on to /apply. `artist` is for approved applicants: finishing it adds the
 * nailTech role, which puts them in the artist list.
 */
export default function SetupWizard({ mode, start }: { mode: 'new' | 'artist'; start: UserProfile | null }) {
  const { user, saveProfile } = useAuth();
  const { form, set, errors, setErrors } = useProfileForm(formFromProfile(start));
  const [saving, setSaving] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [wantsToApply, setWantsToApply] = useState(false);
  const [savedPhotos] = useState(form.portfolio);
  const keepPhotos = useUploadCleanup(form.portfolio, savedPhotos);

  const steps = STEPS[mode];

  const index = Math.min(stepIndex, steps.length - 1);
  const step = steps[index];
  const isLastStep = index === steps.length - 1;

  /** Errors for the given steps only. */
  const errorsFor = (stepsToCheck: Step[]) => {
    const all = validateProfile(form);
    const keys = stepsToCheck.flatMap((s) => STEP_FIELDS[s]);
    return Object.fromEntries(keys.filter((k) => all[k]).map((k) => [k, all[k]]));
  };

  const handleNext = () => {
    const errs = errorsFor([step]);
    setErrors(errs);
    if (Object.keys(errs).length === 0) setStepIndex(index + 1);
  };

  const handleBack = () => {
    setErrors({});
    setStepIndex(Math.max(index - 1, 0));
  };

  const handleSubmit = async () => {
    const errs = errorsFor(steps);
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      // Go back to the first step with a problem.
      setStepIndex(steps.findIndex((s) => STEP_FIELDS[s].some((k) => errs[k])));
      return;
    }
    if (!user) return;
    setSaving(true);
    applyAfterSetup.current = mode === 'new' && wantsToApply;
    try {
      const base = start ?? { uid: user.uid, email: user.email, roles: [], profileCompleted: false };
      keepPhotos(form.portfolio); // Before saving: the screen can close as soon as the save goes through.
      await saveProfile(profileFromForm(form, base));
      if (mode === 'artist') router.replace('/(tabs)');
      // First sign-in: saving finishes setup, and the auth guard in _layout.tsx moves on from here.
    } catch (error: any) {
      keepPhotos(savedPhotos);
      console.error('Setup error:', error);
      Alert.alert('Error', error.message || 'Failed to save profile');
    } finally {
      setSaving(false);
    }
  };

  const titles: Record<Step, [string, string]> = {
    role: ['What brings you here?', 'You can change this later.'],
    basic: ['About you', 'Just the basics to get started.'],
    prefs: ['Your preferences', 'What kind of nails do you like?'],
    services: ['Your services', 'Let customers know what you offer.'],
    schedule: ['Portfolio & availability', 'Show off your work and set your hours.'],
    pricing: ['Pricing & policies', 'Set your rates, payment methods, and booking rules.'],
  };
  const [title, subtitle] = titles[step];

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      {/* Back button + progress dots */}
      <View style={styles.header}>
        <View style={styles.backBtn}>
          {(index > 0 || mode === 'artist') && (
            <TouchableOpacity onPress={index > 0 ? handleBack : () => router.back()} hitSlop={10}>
              <Ionicons name="chevron-back" size={22} color={Polished.colors.text} />
            </TouchableOpacity>
          )}
        </View>
        <View style={styles.progressDots}>
          {steps.map((s, i) => (
            <View key={s} style={[styles.dot, i < index && styles.dotDone, i === index && styles.dotActive]} />
          ))}
        </View>
        <View style={styles.backBtn} />
      </View>

      {/* The view around this already makes room for the keyboard, to keep Next above it. */}
      <FormScroll style={styles.scrollView} contentContainerStyle={styles.content} automaticallyAdjustKeyboardInsets={false}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.subtitle}>{subtitle}</Text>

        {step === 'role' && (
          <>
            {ROLE_CARDS.map(({ artist, title: cardTitle, description }) => {
              const on = wantsToApply === artist;
              return (
                <TouchableOpacity
                  key={cardTitle}
                  style={[styles.roleButton, on && styles.roleButtonSelected]}
                  onPress={() => setWantsToApply(artist)}
                >
                  <Text style={[styles.roleButtonText, on && styles.roleButtonTextSelected]}>{cardTitle}</Text>
                  <Text style={styles.roleDescription}>{description}</Text>
                </TouchableOpacity>
              );
            })}
          </>
        )}

        {step === 'basic' && (
          <>
            <NameFields form={form} set={set} errors={errors} />
            <Text style={fs.label}>Location (optional)</Text>
            <LocationPicker form={form} set={set} errors={errors} />
          </>
        )}

        {step === 'prefs' && (
          <>
            <Text style={fs.label}>{PREFERENCES_LABEL} (optional)</Text>
            <Text style={fs.hint}>{PREFERENCES_HINT}</Text>
            <ChipSelect options={CUSTOMER_PREFERENCES_OPTIONS} selected={form.preferences} onChange={(v) => set('preferences', v)} />
          </>
        )}

        {step === 'services' && (
          <>
            <Text style={fs.label}>Where you do nails *</Text>
            <LocationPicker form={form} set={set} errors={errors} />
            <Text style={[fs.label, fs.spaced]}>About you</Text>
            <ServicesFields form={form} set={set} errors={errors} />
          </>
        )}

        {step === 'schedule' && user && (
          <>
            <Text style={fs.label}>Portfolio Photos *</Text>
            <PhotoEditor
              uid={user.uid}
              photos={form.portfolio}
              onChange={(photos) => set('portfolio', photos)}
            />
            <FieldError message={errors.portfolio} />

            <View style={fs.spaced} />
            <UsualLengthPicker form={form} set={set} />

            <Text style={[fs.label, fs.spaced]}>Available Hours *</Text>
            <Text style={fs.hint}>Tap + to add hours for a day. You can add several blocks per day.</Text>
            <ScheduleEditor schedule={form.schedule} appointmentMinutes={form.appointmentMinutes} onChange={(s) => set('schedule', s)} />
            <View style={styles.gap} />
            <FieldError message={errors.availability} />
          </>
        )}

        {step === 'pricing' && (
          <>
            <PricingEditor form={form} set={set} errors={errors} />

            <Text style={[fs.label, fs.spaced]}>Add-ons</Text>
            <RemovalAddOnEditor form={form} set={set} />

            <Text style={[fs.label, fs.spaced]}>Payment Methods *</Text>
            <ChipSelect
              options={PAYMENT_METHOD_OPTIONS}
              selected={form.paymentMethods}
              onChange={(v) => set('paymentMethods', v)}
            />
            <FieldError message={errors.payment} />

            <Text style={[fs.label, fs.spaced]}>Weekly Booking Limit</Text>
            <BookingLimitStepper form={form} set={set} />

            <Text style={[fs.label, fs.spaced]}>Policies (optional)</Text>
            <PoliciesEditor form={form} set={set} errors={errors} />
          </>
        )}
      </FormScroll>

      <View style={styles.bottomNav}>
        <Button title={!isLastStep ? 'Next' : mode === 'artist' ? 'Go live' : wantsToApply ? 'Continue to application' : 'Finish'} loading={saving} onPress={isLastStep ? handleSubmit : handleNext} />
      </View>
    </KeyboardAvoidingView>
  );
}

const c = Polished.colors;

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: c.background },
  scrollView: { flex: 1 },
  content: { padding: Polished.spacing.xl, paddingTop: Polished.spacing.lg, paddingBottom: 40 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Polished.spacing.xl, paddingTop: 56, paddingBottom: Polished.spacing.lg },
  backBtn: { width: 36 },
  progressDots: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: c.borderLight },
  dotDone: { backgroundColor: c.primary, opacity: 0.4 },
  dotActive: { width: 20, backgroundColor: c.primary },
  title: { ...Polished.typography.title, marginBottom: Polished.spacing.sm, color: c.text },
  subtitle: { ...Polished.typography.body, color: c.textSecondary, marginBottom: Polished.spacing.xxxl, lineHeight: 22 },
  gap: { height: Polished.spacing.lg },
  roleButton: { borderWidth: 2, borderColor: c.border, borderRadius: Polished.radius.md, padding: Polished.spacing.xl, marginBottom: Polished.spacing.lg, backgroundColor: c.surface },
  roleButtonSelected: { borderColor: c.primary, backgroundColor: c.accent + '30' },
  roleButtonText: { fontSize: 20, fontWeight: '600', marginBottom: 8, color: c.textSecondary },
  roleButtonTextSelected: { color: c.text },
  roleDescription: { ...Polished.typography.caption, color: c.textSecondary },
  bottomNav: { paddingHorizontal: Polished.spacing.xl, paddingBottom: 36, paddingTop: Polished.spacing.md, borderTopWidth: 1, borderTopColor: c.borderLight },
});
