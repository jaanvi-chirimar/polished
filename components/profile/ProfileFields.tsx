/** Editable pieces of the profile form, shared by SetupWizard.tsx and ProfileEditor.tsx. */
import PhotoEditor from '@/components/PhotoEditor';
import ScheduleEditor from '@/components/profile/ScheduleEditor';
import { Chip, ChipGroup, FieldError, Input, Toggle, ui } from '@/components/ui';
import {
  CUSTOMER_PREFERENCES_OPTIONS,
  DESIGNS_HINT,
  DESIGNS_LABEL,
  LOCATION_OPTIONS,
  NAIL_TECH_DESIGNS,
  NAIL_TECH_TOOLS,
  PAYMENT_METHOD_OPTIONS,
  PREFERENCES_HINT,
  PRICING_TIER_KEYS,
  TOOLS_HINT,
  TOOLS_LABEL,
} from '@/constants/nailTechOptions';
import { Polished } from '@/constants/theme';
import { DURATIONS, formatDuration } from '@/lib/booking';
import type { FormErrors, ProfileForm, SetField } from '@/lib/profileForm';
import { toggleInList, toHandle } from '@/lib/utils';
import { useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';

type FormProps = { form: ProfileForm; set: SetField; errors?: FormErrors };

/** Chips to pick any number from. */
function ChipSelect({
  options,
  selected,
  onChange,
}: {
  options: readonly string[];
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  return (
    <View style={ui.chipRow}>
      {options.map((option) => (
        <Chip key={option} label={option} selected={selected.includes(option)} onPress={() => onChange(toggleInList(selected, option))} />
      ))}
    </View>
  );
}

export function NameFields({ form, set, errors = {} }: FormProps) {
  return (
    <>
      <Input
        error={!!errors.firstName}
        placeholder="First Name *"
        value={form.firstName}
        onChangeText={(v) => set('firstName', v)}
        autoCapitalize="words"
      />
      <FieldError message={errors.firstName} />
      <Input
        error={!!errors.lastName}
        placeholder="Last Name *"
        value={form.lastName}
        onChangeText={(v) => set('lastName', v)}
        autoCapitalize="words"
      />
      <FieldError message={errors.lastName} />
      <Input
        placeholder="Instagram (optional, e.g. @yourhandle)"
        value={form.instagramHandle}
        onChangeText={(text) => set('instagramHandle', toHandle(text))}
        autoCapitalize="none"
        autoCorrect={false}
      />
    </>
  );
}

const PRESET_LOCATIONS: readonly string[] = LOCATION_OPTIONS.filter((l) => l !== 'Other');

/** Preset location chips plus "Other", which opens a text box for a custom location. */
export function LocationPicker({ form, set, errors = {} }: FormProps) {
  const value = form.location;
  const [otherOpen, setOtherOpen] = useState(!!value && !PRESET_LOCATIONS.includes(value));

  return (
    <>
      <View style={ui.chipRow}>
        {LOCATION_OPTIONS.map((loc) => (
          <Chip
            key={loc}
            label={loc}
            selected={loc === 'Other' ? otherOpen : !otherOpen && value === loc}
            onPress={() => {
              setOtherOpen(loc === 'Other');
              set('location', loc === 'Other' || value === loc ? '' : loc);
            }}
          />
        ))}
      </View>
      {otherOpen && (
        <Input
          placeholder="Enter your location"
          value={value}
          onChangeText={(v) => set('location', v)}
          autoCapitalize="words"
          autoCorrect={false}
        />
      )}
      <FieldError message={errors.location} />
    </>
  );
}

/** What a customer likes. */
export function PreferencesPicker({ form, set }: FormProps) {
  return (
    <>
      <Text style={ui.hint}>{PREFERENCES_HINT}</Text>
      <ChipSelect options={CUSTOMER_PREFERENCES_OPTIONS} selected={form.preferences} onChange={(v) => set('preferences', v)} />
    </>
  );
}

/** Bio, tools and designs. */
export function ServicesFields({ form, set, errors = {} }: FormProps) {
  return (
    <>
      <Input
        placeholder="Bio (optional)"
        value={form.bio}
        onChangeText={(v) => set('bio', v)}
        multiline
        numberOfLines={3}
      />
      <Text style={ui.label}>{TOOLS_LABEL} *</Text>
      <Text style={ui.hint}>{TOOLS_HINT}</Text>
      <ChipSelect options={NAIL_TECH_TOOLS} selected={form.tools} onChange={(v) => set('tools', v)} />
      <FieldError message={errors.services} />
      <Text style={[ui.label, ui.spaced]}>{DESIGNS_LABEL}</Text>
      <Text style={ui.hint}>{DESIGNS_HINT}</Text>
      <ChipSelect options={NAIL_TECH_DESIGNS} selected={form.designs} onChange={(v) => set('designs', v)} />
    </>
  );
}

/** Portfolio photos. */
export function PortfolioEditor({ uid, form, set, errors = {} }: FormProps & { uid: string }) {
  return (
    <>
      <PhotoEditor uid={uid} photos={form.portfolio} onChange={(photos) => set('portfolio', photos)} />
      <FieldError message={errors.portfolio} />
    </>
  );
}

/** The hours they work each week. */
export function HoursEditor({ form, set, errors = {} }: FormProps) {
  return (
    <>
      <ScheduleEditor schedule={form.schedule} appointmentMinutes={form.appointmentMinutes} onChange={(s) => set('schedule', s)} />
      <View style={{ height: Polished.spacing.lg }} />
      <FieldError message={errors.availability} />
    </>
  );
}

/** Whole dollars. Anything over 1000 is a typo. */
const dollars = (text: string) => Math.min(parseInt(text, 10) || 0, 1000);

/** Up to three tiers with their own names, or one "from" price. */
export function PricingEditor({ form, set, errors = {} }: FormProps) {
  const updateTier = (key: (typeof PRICING_TIER_KEYS)[number], change: Partial<ProfileForm['pricingTiers']['tier1']>) =>
    set('pricingTiers', { ...form.pricingTiers, [key]: { ...form.pricingTiers[key], ...change } });

  return (
    <>
      <View style={ui.chipRow}>
        <Chip label="Price tiers" selected={form.usePricingTiers} onPress={() => set('usePricingTiers', true)} />
        <Chip label="One starting price" selected={!form.usePricingTiers} onPress={() => set('usePricingTiers', false)} />
      </View>
      {form.usePricingTiers ? (
        <>
          <Text style={ui.hint}>Turn on the ones you want. You can rename them.</Text>
          {PRICING_TIER_KEYS.map((key, i) => {
            const tier = form.pricingTiers[key];
            return (
              <View key={key} style={styles.tierCard}>
                <TouchableOpacity
                  style={styles.tierHeader}
                  onPress={() => updateTier(key, { enabled: !tier.enabled })}
                  activeOpacity={0.8}
                >
                  <View style={[styles.tierToggle, tier.enabled && styles.tierToggleOn]}>
                    <Text style={[styles.tierToggleText, tier.enabled && styles.tierToggleTextOn]}>
                      {tier.enabled ? 'On' : 'Off'}
                    </Text>
                  </View>
                  <Text style={styles.tierName}>{tier.name.trim() || `Tier ${i + 1}`}</Text>
                </TouchableOpacity>
                {tier.enabled && (
                  <View style={styles.tierFields}>
                    <Input
                      value={tier.name}
                      onChangeText={(v) => updateTier(key, { name: v })}
                      placeholder="Name"
                      maxLength={40}
                    />
                    <Input
                      value={tier.price > 0 ? String(tier.price) : ''}
                      onChangeText={(v) => updateTier(key, { price: dollars(v) })}
                      placeholder="Price ($)"
                      keyboardType="number-pad"
                    />
                    <Input
                      value={tier.description ?? ''}
                      onChangeText={(v) => updateTier(key, { description: v })}
                      placeholder="Description (optional, e.g. Gel polish included)"
                      multiline
                      numberOfLines={2}
                    />
                  </View>
                )}
              </View>
            );
          })}
        </>
      ) : (
        <>
          <Text style={ui.hint}>Customers see “From ${form.startingPrice || 35}”. You agree on the total with each person.</Text>
          <Input
            error={!!errors.pricing}
            value={form.startingPrice > 0 ? String(form.startingPrice) : ''}
            onChangeText={(v) => set('startingPrice', dollars(v))}
            placeholder="Starting price ($)"
            keyboardType="number-pad"
          />
          <Input
            placeholder="What it covers (optional, e.g. Plain gel. Designs cost more.)"
            value={form.pricingDescription}
            onChangeText={(v) => set('pricingDescription', v)}
            multiline
            numberOfLines={3}
          />
        </>
      )}
      <FieldError message={errors.pricing} />
    </>
  );
}

/** How long they usually take. Decides which start times customers see. */
export function UsualLengthPicker({ form, set }: FormProps) {
  return (
    <>
      <Text style={ui.label}>How long do you usually take?</Text>
      <Text style={ui.hint}>Include setup and cleanup. You can change it for each booking.</Text>
      <ChipGroup options={DURATIONS} label={formatDuration} selected={form.appointmentMinutes} onSelect={(d) => set('appointmentMinutes', d)} />
    </>
  );
}

export function RemovalAddOnEditor({ form, set }: FormProps) {
  return (
    <>
      <View style={ui.switchRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.rowTitle}>Gel Removal Add-on</Text>
          <Text style={ui.hint}>Customers can add it to a booking, or book just a removal.</Text>
        </View>
        <Toggle label="Gel removal add-on" value={form.removalAddOnEnabled} onChange={(v) => set('removalAddOnEnabled', v)} />
      </View>
      {form.removalAddOnEnabled && (
        <View style={ui.switchRow}>
          <Text style={styles.rowTitle}>Removal price</Text>
          <View style={styles.priceInputWrapper}>
            <Text style={styles.dollarSign}>$</Text>
            <TextInput
              style={styles.priceInput}
              value={form.removalAddOnPrice}
              onChangeText={(v) => set('removalAddOnPrice', v)}
              keyboardType="decimal-pad"
              placeholder="15"
              placeholderTextColor={Polished.colors.textMuted}
            />
          </View>
        </View>
      )}
    </>
  );
}

export function PaymentMethodsPicker({ form, set, errors = {} }: FormProps) {
  return (
    <>
      <ChipSelect options={PAYMENT_METHOD_OPTIONS} selected={form.paymentMethods} onChange={(v) => set('paymentMethods', v)} />
      <FieldError message={errors.payment} />
    </>
  );
}

/** − / + stepper for the weekly booking limit. 0 means unlimited. */
export function BookingLimitStepper({ form, set }: FormProps) {
  const value = form.maxAppointmentsPerWeek;
  return (
    <>
      <Text style={ui.hint}>Max appointments per week. 0 = unlimited.</Text>
      <View style={styles.stepperRow}>
        <TouchableOpacity
          style={styles.stepperButton}
          onPress={() => set('maxAppointmentsPerWeek', Math.max(0, value - 1))}
          activeOpacity={0.8}
        >
          <Text style={styles.stepperButtonText}>−</Text>
        </TouchableOpacity>
        <Text style={styles.stepperValue}>{value === 0 ? 'Unlimited' : value}</Text>
        <TouchableOpacity
          style={styles.stepperButton}
          onPress={() => set('maxAppointmentsPerWeek', value + 1)}
          activeOpacity={0.8}
        >
          <Text style={styles.stepperButtonText}>+</Text>
        </TouchableOpacity>
      </View>
    </>
  );
}

export function PoliciesEditor({ form, set, errors = {} }: FormProps) {
  return (
    <>
      <Text style={ui.label}>Reschedule Policy</Text>
      <Input
        placeholder="e.g. Reschedule at least 24 hours in advance"
        value={form.reschedulePolicy}
        onChangeText={(v) => set('reschedulePolicy', v)}
        multiline
        numberOfLines={2}
      />
      <Text style={ui.label}>Late Policy</Text>
      <Input
        placeholder="e.g. 10+ min late may require rescheduling"
        value={form.latePolicy}
        onChangeText={(v) => set('latePolicy', v)}
        multiline
        numberOfLines={2}
      />
      <FieldError message={errors.policies} />
    </>
  );
}

const styles = StyleSheet.create({
  tierCard: {
    backgroundColor: Polished.colors.background,
    borderRadius: Polished.radius.md,
    borderWidth: 1,
    borderColor: Polished.colors.borderLight,
    padding: Polished.spacing.md,
    marginBottom: Polished.spacing.md,
  },
  tierHeader: { flexDirection: 'row', alignItems: 'center', gap: Polished.spacing.md },
  tierToggle: {
    paddingHorizontal: Polished.spacing.md,
    paddingVertical: 4,
    borderRadius: Polished.radius.xl,
    borderWidth: 1,
    borderColor: Polished.colors.border,
    backgroundColor: Polished.colors.surface,
  },
  tierToggleOn: { backgroundColor: Polished.colors.primary, borderColor: Polished.colors.primary },
  tierToggleText: { ...Polished.typography.caption, color: Polished.colors.textMuted, fontWeight: '600' },
  tierToggleTextOn: { color: '#fff' },
  tierName: { ...Polished.typography.bodyMedium, color: Polished.colors.text, flex: 1 },
  tierFields: { marginTop: Polished.spacing.md },
  rowTitle: { ...Polished.typography.bodyMedium, color: Polished.colors.text, marginBottom: 2 },
  priceInputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Polished.colors.border,
    borderRadius: Polished.radius.md,
    paddingHorizontal: Polished.spacing.md,
    backgroundColor: Polished.colors.surface,
  },
  dollarSign: { ...Polished.typography.body, color: Polished.colors.textSecondary, marginRight: 2 },
  priceInput: { ...Polished.typography.body, color: Polished.colors.text, paddingVertical: Polished.spacing.sm, minWidth: 60 },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: Polished.spacing.xl, marginBottom: Polished.spacing.lg },
  stepperButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Polished.colors.border,
    backgroundColor: Polished.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperButtonText: { ...Polished.typography.title, color: Polished.colors.text, lineHeight: 28 },
  stepperValue: { ...Polished.typography.subtitle, color: Polished.colors.text, minWidth: 80, textAlign: 'center' },
});
