/**
 * The profile form shared by SetupWizard.tsx and ProfileEditor.tsx:
 * its fields, how it's filled from a saved profile, how it turns back
 * into a profile, and the rules for required fields.
 */
import { DEFAULT_PRICING_TIERS, PRICING_TIER_KEYS } from '@/constants/nailTechOptions';
import type { PricingTier, PricingTierKey, UserProfile, UserType } from '@/contexts/AuthContext';
import { usesPricingTiers } from '@/lib/techs';
import { APPOINTMENT_MINUTES, ithacaDay, overlappingDay, type DaysOff, type Schedule } from '@/lib/time';
import { findBadWord } from '@/lib/words';
import { useCallback, useState } from 'react';

export type ProfileForm = {
  roles: UserType[];
  firstName: string;
  lastName: string;
  instagramHandle: string;
  location: string;
  preferences: string[];
  // Tech-only
  bio: string;
  tools: string[];
  designs: string[];
  schedule: Schedule;
  appointmentMinutes: number;
  daysOff: DaysOff[];
  paused: boolean;
  portfolio: string[];
  usePricingTiers: boolean;
  pricingTiers: Record<PricingTierKey, PricingTier>;
  /** 0 = not set. */
  startingPrice: number;
  pricingDescription: string;
  removalAddOnEnabled: boolean;
  removalAddOnPrice: string;
  paymentMethods: string[];
  maxAppointmentsPerWeek: number;
  reschedulePolicy: string;
  latePolicy: string;
};

export type SetField = <K extends keyof ProfileForm>(key: K, value: ProfileForm[K]) => void;

export type ErrorKey = 'roles' | 'firstName' | 'lastName' | 'location' | 'services' | 'portfolio' | 'availability' | 'pricing' | 'payment' | 'policies';
export type FormErrors = Partial<Record<ErrorKey, string>>;

export function formFromProfile(profile: UserProfile | null): ProfileForm {
  const tech = profile?.nailTechProfile;
  return {
    roles: profile?.roles ?? [],
    firstName: profile?.firstName ?? '',
    lastName: profile?.lastName ?? '',
    instagramHandle: profile?.instagramHandle ?? '',
    location: profile?.location || tech?.location || '',
    preferences: profile?.preferences ?? [],
    bio: tech?.bio ?? '',
    tools: tech?.tools ?? [],
    designs: tech?.designs ?? [],
    schedule: tech?.availabilities?.schedule ?? {},
    appointmentMinutes: tech?.availabilities?.appointmentMinutes ?? APPOINTMENT_MINUTES,
    daysOff: tech?.availabilities?.daysOff ?? [],
    paused: tech?.availabilities?.paused ?? false,
    portfolio: tech?.portfolio ?? [],
    usePricingTiers: usesPricingTiers(tech),
    pricingTiers: Object.fromEntries(
      PRICING_TIER_KEYS.map((k) => [k, tech?.pricingTiers?.[k] ?? { ...DEFAULT_PRICING_TIERS[k] }])
    ) as Record<PricingTierKey, PricingTier>,
    startingPrice: tech?.startingPrice ?? 0,
    pricingDescription: tech?.pricingDescription ?? '',
    removalAddOnEnabled: tech?.removalAddOn?.enabled ?? false,
    removalAddOnPrice: String(tech?.removalAddOn?.price ?? 15),
    paymentMethods: tech?.paymentMethods ?? [],
    maxAppointmentsPerWeek: tech?.maxAppointmentsPerWeek ?? 0,
    reschedulePolicy: tech?.policies?.reschedule ?? '',
    latePolicy: tech?.policies?.late ?? '',
  };
}

const text = (s: string) => s.trim() || undefined;
const list = (items: string[]) => (items.length ? [...items] : undefined);

/** Builds the profile to save. Empty fields become undefined, which saveProfile removes. */
export function profileFromForm(form: ProfileForm, base: UserProfile): UserProfile {
  const isTech = form.roles.includes('nailTech');
  const isCustomer = form.roles.includes('user');
  return {
    ...base,
    roles: form.roles,
    firstName: form.firstName.trim(),
    lastName: form.lastName.trim(),
    instagramHandle: text(form.instagramHandle),
    location: text(form.location),
    preferences: isCustomer ? list(form.preferences) : undefined,
    profileCompleted: true,
    // If the tech role was turned off, keep the old tech profile so it comes back later.
    nailTechProfile: isTech
      ? {
          ...base.nailTechProfile,
          bio: text(form.bio),
          location: text(form.location),
          tools: list(form.tools),
          designs: list(form.designs),
          portfolio: list(form.portfolio),
          availabilities: {
            schedule: form.schedule,
            appointmentMinutes: form.appointmentMinutes,
            daysOff: form.daysOff.filter((off) => off.to >= ithacaDay()), // past ones don't matter anymore
            paused: form.paused,
          },
          usePricingTiers: form.usePricingTiers,
          pricingTiers: Object.fromEntries(
            PRICING_TIER_KEYS.map((k) => [k, { ...form.pricingTiers[k], name: form.pricingTiers[k].name.trim() }])
          ),
          startingPrice: form.startingPrice || undefined,
          pricingDescription: text(form.pricingDescription),
          removalAddOn: { enabled: form.removalAddOnEnabled, price: parseFloat(form.removalAddOnPrice) || 0 },
          paymentMethods: list(form.paymentMethods),
          maxAppointmentsPerWeek: form.maxAppointmentsPerWeek,
          policies: { reschedule: text(form.reschedulePolicy), late: text(form.latePolicy) },
        }
      : base.nailTechProfile,
  };
}

/** Required fields, and words that aren't allowed. Artists need a location, a service, a photo, hours, pricing and a payment method. */
export function validateProfile(form: ProfileForm): FormErrors {
  const errors: FormErrors = {};
  if (form.roles.length === 0) errors.roles = 'Choose at least one role';
  if (!form.firstName.trim()) errors.firstName = 'First name is required';
  if (!form.lastName.trim()) errors.lastName = 'Last name is required';

  if (form.roles.includes('nailTech')) {
    if (!form.location.trim()) errors.location = 'Choose where you do nails';
    if (form.tools.length === 0) errors.services = 'Choose at least one tool or technique';
    if (form.portfolio.length === 0) errors.portfolio = 'Add at least one portfolio photo';
    const overlap = overlappingDay(form.schedule);
    if (Object.keys(form.schedule).length === 0) errors.availability = 'Set your hours for at least one day';
    else if (overlap) errors.availability = `Your ${overlap} hours overlap`;
    const tiers = PRICING_TIER_KEYS.map((k) => form.pricingTiers[k]).filter((t) => t.enabled);
    if (!form.usePricingTiers) {
      if (!form.startingPrice) errors.pricing = 'Add your starting price';
    } else if (tiers.length === 0) {
      errors.pricing = 'Turn on at least one tier';
    } else if (tiers.some((t) => !t.name.trim() || !t.price)) {
      errors.pricing = 'Give each tier a name and a price';
    }
    if (form.paymentMethods.length === 0) errors.payment = 'Choose at least one payment method';
  }

  const checkWords = (key: ErrorKey, texts: (string | undefined)[], isPublic = true) => {
    const word = findBadWord(texts, isPublic);
    if (word) errors[key] ??= `Please take out “${word}”`;
  };
  checkWords('firstName', [form.firstName], false); // Dick is a name
  checkWords('lastName', [form.lastName], false);
  checkWords('location', [form.location]);
  checkWords('services', [form.bio]);
  checkWords('pricing', [form.pricingDescription, ...PRICING_TIER_KEYS.flatMap((k) => [form.pricingTiers[k].name, form.pricingTiers[k].description])]);
  checkWords('policies', [form.reschedulePolicy, form.latePolicy]);
  return errors;
}

/** Form state plus errors. Changing a field clears its error. */
export function useProfileForm(initial: ProfileForm) {
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<FormErrors>({});

  const set: SetField = useCallback((key, value) => {
    setForm((f) => ({ ...f, [key]: value }));
    const errorKey = key === 'schedule' ? 'availability'
      : key === 'tools' || key === 'bio' ? 'services'
      : key === 'paymentMethods' ? 'payment'
      : key === 'pricingTiers' || key === 'startingPrice' || key === 'usePricingTiers' || key === 'pricingDescription' ? 'pricing'
      : key === 'reschedulePolicy' || key === 'latePolicy' ? 'policies'
      : key;
    setErrors((e) => (errorKey in e ? { ...e, [errorKey]: undefined } : e));
  }, []);

  return { form, set, setForm, errors, setErrors };
}
