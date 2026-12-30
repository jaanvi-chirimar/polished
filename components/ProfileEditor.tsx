import ApplicationCard from '@/components/ApplicationCard';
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
import DaysOffEditor from '@/components/profile/DaysOffEditor';
import ScheduleEditor from '@/components/profile/ScheduleEditor';
import { Button, ui as fs } from '@/components/ui';
import {
  CUSTOMER_PREFERENCES_OPTIONS,
  DESIGNS_LABEL,
  PAYMENT_METHOD_OPTIONS,
  PREFERENCES_HINT,
  PRICING_TIER_KEYS,
  TOOLS_LABEL,
} from '@/constants/nailTechOptions';
import { Polished } from '@/constants/theme';
import { useAuth, UserType } from '@/contexts/AuthContext';
import { auth } from '@/firebase/config';
import { formatDuration } from '@/lib/booking';
import { forgetThisPhone } from '@/lib/notifications';
import { deleteRemovedPhotos } from '@/lib/portfolio';
import {
  ErrorKey,
  formFromProfile,
  profileFromForm,
  useProfileForm,
  validateProfile,
} from '@/lib/profileForm';
import { formatDaysOff, formatSchedule } from '@/lib/time';
import { buildFullName, toggleInList } from '@/lib/utils';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { signOut } from 'firebase/auth';
import React, { useEffect, useState } from 'react';
import { Alert, Platform, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type SectionId =
  | 'role' | 'basic' | 'location' | 'prefs' | 'services' | 'hours' | 'portfolio'
  | 'pricing' | 'addons' | 'policies' | 'payment' | 'limit';

/** Which section to open when a required field is missing. */
const ERROR_SECTIONS: Record<ErrorKey, SectionId> = {
  roles: 'role',
  firstName: 'basic',
  lastName: 'basic',
  location: 'location',
  services: 'services',
  portfolio: 'portfolio',
  availability: 'hours',
  pricing: 'pricing',
  payment: 'payment',
  policies: 'policies',
};

const ROLE_CHIPS: { role: UserType; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { role: 'user', label: 'Customer', icon: 'person-outline' },
  { role: 'nailTech', label: 'Nail Artist', icon: 'sparkles-outline' },
];

/**
 * The Profile tab. View mode shows the profile read-only; Edit turns each
 * section into a collapsible editor (one open at a time).
 */
export default function ProfileEditor() {
  const insets = useSafeAreaInsets();
  const { user, userProfile, saveProfile, refreshProfile, isAdmin, isTech: isSavedTech } = useAuth();
  const { form, set, setForm, errors, setErrors } = useProfileForm(formFromProfile(userProfile));
  const [editing, setEditing] = useState(false);
  const [expanded, setExpanded] = useState<SectionId | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Re-read the profile when the tab opens so the form isn't stale.
  useEffect(() => {
    refreshProfile();
  }, [refreshProfile]);

  // Outside edit mode, the form always mirrors the saved profile.
  useEffect(() => {
    if (!editing) setForm(formFromProfile(userProfile));
  }, [userProfile, editing, setForm]);

  if (!user || !userProfile) return null;

  const isTech = form.roles.includes('nailTech');
  const isCustomer = form.roles.includes('user');
  const savedPortfolio = userProfile.nailTechProfile?.portfolio ?? [];

  const startEditing = () => {
    setExpanded(null);
    setErrors({});
    setNotice(null);
    setEditing(true);
  };

  const cancelEditing = () => {
    // Photos uploaded during this edit were never saved, so delete them.
    deleteRemovedPhotos(form.portfolio, savedPortfolio);
    setErrors({});
    setNotice(null);
    setEditing(false);
  };

  const handleSave = async () => {
    const errs = validateProfile(form);
    const missing = Object.keys(errs) as ErrorKey[];
    if (missing.length > 0) {
      setErrors(errs);
      setExpanded(ERROR_SECTIONS[missing[0]]);
      setNotice(null);
      return;
    }
    setSaving(true);
    try {
      await saveProfile(profileFromForm(form, userProfile));
      deleteRemovedPhotos(savedPortfolio, form.portfolio);
      setEditing(false);
      setNotice({ type: 'success', text: 'Profile saved!' });
      setTimeout(() => setNotice(null), 3000);
    } catch (error) {
      console.error('Profile update error:', error);
      setNotice({ type: 'error', text: 'Something went wrong. Please check your connection and try again.' });
    } finally {
      setSaving(false);
    }
  };

  /** Saves right away, without going through Edit. */
  const setPaused = async (paused: boolean) => {
    const tech = userProfile.nailTechProfile;
    setSaving(true);
    try {
      await saveProfile({
        ...userProfile,
        nailTechProfile: { ...tech, availabilities: { schedule: {}, ...tech?.availabilities, paused } },
      });
    } catch (error) {
      console.error('Pause error:', error);
      Alert.alert('That didn’t work', 'Please check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  const toggleRole = (role: UserType) => {
    const next = toggleInList(form.roles, role);
    if (next.length > 0) set('roles', next); // must keep at least one role
  };

  const handleLogout = () => {
    const logOut = () =>
      forgetThisPhone(user.uid).catch(() => {}).then(() => signOut(auth)).catch((error) => Alert.alert('Error', error.message || 'Failed to log out. Please try again.'));
    if (Platform.OS === 'web') {
      if (window.confirm('Are you sure you want to log out?')) logOut();
      return;
    }
    Alert.alert('Log Out', 'Are you sure you want to log out?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Log Out', style: 'destructive', onPress: logOut },
    ]);
  };

  /** A profile card. In edit mode its header collapses/expands it and shows `preview` when closed. */
  const section = (id: SectionId, title: string, preview: string, body: React.ReactNode) => {
    const open = !editing || expanded === id;
    return (
      <View style={[fs.card, styles.section]}>
        {editing ? (
          <TouchableOpacity
            style={styles.collapsibleHeader}
            onPress={() => setExpanded(expanded === id ? null : id)}
            activeOpacity={0.7}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.sectionLabel}>{title}</Text>
              {!open && <Text style={styles.sectionPreview} numberOfLines={1}>{preview}</Text>}
            </View>
            <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={Polished.colors.textMuted} />
          </TouchableOpacity>
        ) : (
          <Text style={styles.sectionLabel}>{title}</Text>
        )}
        {open && body}
      </View>
    );
  };

  const fullName = buildFullName(form.firstName, form.lastName, '');
  const schedule = formatSchedule(form.schedule);
  const startingPrice = form.startingPrice ? `From $${form.startingPrice}` : 'Not set';
  const tierSummary = PRICING_TIER_KEYS.filter((k) => form.pricingTiers[k].enabled);

  // In Edit, what still needs fixing shows right above Save, and clears as they fix it.
  const problems = Object.values(errors).filter(Boolean).join('. ');
  const message = notice ?? (editing && problems ? { type: 'error' as const, text: `${problems}.` } : null);
  const noticeBox = message && (
    <View style={[styles.notice, message.type === 'success' ? styles.noticeSuccess : styles.noticeError]}>
      <Ionicons
        name={message.type === 'success' ? 'checkmark-circle' : 'alert-circle'}
        size={16}
        color={message.type === 'success' ? Polished.colors.success : Polished.colors.error}
      />
      <Text style={[styles.noticeText, { color: message.type === 'success' ? Polished.colors.success : Polished.colors.error }]}>
        {message.text}
      </Text>
    </View>
  );

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + Polished.spacing.lg }]}
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.header}>
        <View style={styles.headerSide} />
        <Text style={styles.headerTitle}>Profile</Text>
        <View style={styles.headerSide}>
          {!editing && (
            <TouchableOpacity onPress={startEditing} activeOpacity={0.7}>
              <Text style={styles.editButton}>Edit</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {!editing && noticeBox}

      {!editing && (
        <View style={styles.hero}>
          <Text style={styles.heroTitle}>{fullName || 'Profile'}</Text>
          {form.location ? (
            <View style={styles.heroLocationRow}>
              <Ionicons name="location-outline" size={13} color={Polished.colors.textMuted} />
              <Text style={styles.heroLocation}>{form.location}</Text>
            </View>
          ) : null}
          <View style={styles.heroBadgeRow}>
            {isCustomer && (
              <View style={styles.heroBadge}>
                <Text style={styles.heroBadgeText}>Customer</Text>
              </View>
            )}
            {isTech && (
              <View style={[styles.heroBadge, styles.heroBadgeTech]}>
                <Text style={[styles.heroBadgeText, styles.heroBadgeTextTech]}>Nail Artist</Text>
              </View>
            )}
          </View>
        </View>
      )}

      {!editing && isSavedTech && (
        <View style={[fs.card, fs.row, styles.section]}>
          <View style={{ flex: 1 }}>
            <Text style={[fs.label, { marginBottom: 2 }]}>Taking bookings</Text>
            <Text style={fs.caption}>
              {form.paused ? 'Paused. People can see you but not book.' : 'Turn this off to take a break.'}
            </Text>
          </View>
          <Switch
            value={!form.paused}
            onValueChange={(on) => setPaused(!on)}
            disabled={saving}
            trackColor={{ false: Polished.colors.border, true: Polished.colors.primary }}
            thumbColor="#fff"
            accessibilityLabel="Taking bookings"
          />
        </View>
      )}

      {/* Customers become artists by applying, so only artists can change this. */}
      {editing && isSavedTech &&
        section('role', 'Role', ROLE_CHIPS.filter((c) => form.roles.includes(c.role)).map((c) => c.label).join(' & '), (
          <>
            <View style={styles.roleRow}>
              {ROLE_CHIPS.map(({ role, label, icon }) => {
                const on = form.roles.includes(role);
                return (
                  <TouchableOpacity
                    key={role}
                    style={[styles.roleChip, on && styles.roleChipSelected]}
                    onPress={() => toggleRole(role)}
                    activeOpacity={0.8}
                  >
                    <Ionicons name={icon} size={20} color={on ? '#fff' : Polished.colors.textSecondary} />
                    <Text style={[styles.roleChipText, on && styles.roleChipTextSelected]}>{label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <Text style={fs.hint}>Choose at least one. You can be both.</Text>
          </>
        ))}

      {section('basic', 'Contact', fullName || 'Name', editing ? (
        <NameFields form={form} set={set} errors={errors} />
      ) : (
        <>
          <InfoRow icon="person-outline" text={fullName || '—'} />
          {userProfile.email ? <InfoRow icon="mail-outline" text={userProfile.email} /> : null}
          {form.instagramHandle ? <InfoRow icon="logo-instagram" text={form.instagramHandle} /> : null}
        </>
      ))}

      {section('location', 'Location', form.location || 'Not set', editing ? (
        <LocationPicker form={form} set={set} errors={errors} />
      ) : (
        <InfoRow icon="location-outline" text={form.location || 'Not specified'} />
      ))}

      {isCustomer &&
        section('prefs', 'Style', form.preferences.join(', ') || 'None selected', editing ? (
          <>
            <Text style={fs.hint}>{PREFERENCES_HINT}</Text>
            <ChipSelect options={CUSTOMER_PREFERENCES_OPTIONS} selected={form.preferences} onChange={(v) => set('preferences', v)} />
          </>
        ) : (
          <ReadOnlyChips items={form.preferences} empty="None selected" />
        ))}

      {isTech && (
        <>
          {section('services', 'Services', form.bio || [...form.tools, ...form.designs].slice(0, 2).join(', ') || 'Bio, tools & designs', editing ? (
            <ServicesFields form={form} set={set} errors={errors} />
          ) : (
            <>
              {form.bio ? <Text style={styles.bioText}>{form.bio}</Text> : null}
              <Text style={styles.viewLabel}>{TOOLS_LABEL}</Text>
              <ReadOnlyChips items={form.tools} empty="None selected" />
              <Text style={styles.viewLabel}>{DESIGNS_LABEL}</Text>
              <ReadOnlyChips items={form.designs} empty="None selected" />
            </>
          ))}

          {section('hours', 'Available Hours', schedule || 'Not set', editing ? (
            <>
              <Text style={fs.hint}>Tap + to add hours for a day. Tap a time to change it.</Text>
              <ScheduleEditor schedule={form.schedule} appointmentMinutes={form.appointmentMinutes} onChange={(s) => set('schedule', s)} />
              <View style={{ height: Polished.spacing.lg }} />
              <FieldError message={errors.availability} />
              <UsualLengthPicker form={form} set={set} />
              <Text style={fs.label}>Days off</Text>
              <Text style={fs.hint}>Nobody can ask for these days. Bookings you already accepted stay.</Text>
              <DaysOffEditor daysOff={form.daysOff} onChange={(d) => set('daysOff', d)} />
            </>
          ) : (
            <>
              <Text style={schedule ? styles.readOnlyText : styles.readOnlyTextMuted}>{schedule || 'Not set'}</Text>
              <Text style={styles.viewLabel}>Usual length</Text>
              <Text style={styles.readOnlyText}>{formatDuration(form.appointmentMinutes)}</Text>
              {form.daysOff.length > 0 && (
                <>
                  <Text style={styles.viewLabel}>Days off</Text>
                  <Text style={styles.readOnlyText}>{form.daysOff.map(formatDaysOff).join(', ')}</Text>
                </>
              )}
            </>
          ))}

          {section('portfolio', 'Portfolio', form.portfolio.length ? `${form.portfolio.length} photo${form.portfolio.length !== 1 ? 's' : ''}` : 'No photos yet', editing ? (
            <>
              <PhotoEditor uid={user.uid} photos={form.portfolio} onChange={(p) => set('portfolio', p)} />
              <FieldError message={errors.portfolio} />
            </>
          ) : form.portfolio.length > 0 ? (
            <View style={styles.portfolioGrid}>
              {form.portfolio.map((url) => (
                <Image key={url} source={{ uri: url }} style={styles.portfolioThumb} contentFit="cover" />
              ))}
            </View>
          ) : (
            <Text style={styles.readOnlyTextMuted}>No photos yet. Tap Edit to add your work.</Text>
          ))}

          {section('pricing', 'Pricing', form.usePricingTiers ? tierSummary.map((k) => `${form.pricingTiers[k].name} $${form.pricingTiers[k].price}`).join(', ') || 'Not set' : startingPrice, editing ? (
            <PricingEditor form={form} set={set} errors={errors} />
          ) : form.usePricingTiers ? (
            tierSummary.length ? (
              tierSummary.map((k) => {
                const tier = form.pricingTiers[k];
                return (
                  <View key={k} style={styles.tierRow}>
                    <Text style={styles.readOnlyText}>{tier.name}</Text>
                    <Text style={styles.tierPrice}>${tier.price}</Text>
                  </View>
                );
              })
            ) : (
              <Text style={styles.readOnlyTextMuted}>No tiers turned on</Text>
            )
          ) : (
            <>
              <Text style={form.startingPrice ? styles.readOnlyText : styles.readOnlyTextMuted}>{startingPrice}</Text>
              {form.pricingDescription ? <Text style={fs.caption}>{form.pricingDescription}</Text> : null}
            </>
          ))}

          {section('addons', 'Add-ons', form.removalAddOnEnabled ? `Gel removal $${form.removalAddOnPrice}` : 'None', editing ? (
            <RemovalAddOnEditor form={form} set={set} />
          ) : (
            <Text style={styles.readOnlyText}>
              {form.removalAddOnEnabled ? `Gel removal: $${form.removalAddOnPrice}` : 'None'}
            </Text>
          ))}

          {section('policies', 'Policies', form.reschedulePolicy || form.latePolicy ? 'Set' : 'Not set', editing ? (
            <PoliciesEditor form={form} set={set} errors={errors} />
          ) : (
            <>
              <Text style={styles.viewLabel}>Reschedule</Text>
              <Text style={styles.readOnlyText}>{form.reschedulePolicy || 'Not set'}</Text>
              <Text style={styles.viewLabel}>Late</Text>
              <Text style={styles.readOnlyText}>{form.latePolicy || 'Not set'}</Text>
            </>
          ))}

          {section('payment', 'Payment', form.paymentMethods.join(', ') || 'Not specified', editing ? (
            <>
              <ChipSelect options={PAYMENT_METHOD_OPTIONS} selected={form.paymentMethods} onChange={(v) => set('paymentMethods', v)} />
              <FieldError message={errors.payment} />
            </>
          ) : (
            <Text style={form.paymentMethods.length ? styles.readOnlyText : styles.readOnlyTextMuted}>
              {form.paymentMethods.join(', ') || 'Not specified'}
            </Text>
          ))}

          {section('limit', 'Booking Limit', form.maxAppointmentsPerWeek ? `${form.maxAppointmentsPerWeek}/week` : 'Unlimited', editing ? (
            <BookingLimitStepper form={form} set={set} />
          ) : (
            <Text style={styles.readOnlyText}>
              {form.maxAppointmentsPerWeek ? `${form.maxAppointmentsPerWeek} per week` : 'Unlimited'}
            </Text>
          ))}
        </>
      )}

      {editing && noticeBox}
      {editing && (
        <View style={styles.buttonRow}>
          <Button title="Save" loading={saving} onPress={handleSave} style={{ flex: 1 }} />
          <Button variant="secondary" title="Cancel" onPress={cancelEditing} style={{ flex: 1 }} />
        </View>
      )}

      {!editing && <ApplicationCard invite />}

      {!editing && isAdmin && (
        <Button variant="outline" title="Review artist applications" onPress={() => router.push('/admin')} style={{ marginBottom: Polished.spacing.lg }} />
      )}
      {!editing && isAdmin && (
        <Button variant="outline" title="Reports and no-shows" onPress={() => router.push('/reports')} style={{ marginBottom: Polished.spacing.lg }} />
      )}
      {!editing && (
        <Button variant="secondary" title="Account" onPress={() => router.push('/account')} style={{ marginBottom: Polished.spacing.lg }} />
      )}

      <Button variant="danger" title="Log Out" onPress={handleLogout} />
    </ScrollView>
  );
}

function InfoRow({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  return (
    <View style={styles.infoRow}>
      <Ionicons name={icon} size={16} color={Polished.colors.textMuted} />
      <Text style={styles.infoRowText}>{text}</Text>
    </View>
  );
}

function ReadOnlyChips({ items, empty }: { items: string[]; empty: string }) {
  if (items.length === 0) return <Text style={styles.readOnlyTextMuted}>{empty}</Text>;
  return (
    <View style={styles.chipRowCompact}>
      {items.map((item) => (
        <View key={item} style={styles.chipReadOnly}>
          <Text style={styles.chipReadOnlyText}>{item}</Text>
        </View>
      ))}
    </View>
  );
}

const c = Polished.colors;

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: c.background },
  content: { paddingHorizontal: Polished.spacing.xl, paddingBottom: 40 },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: Polished.spacing.xl },
  headerSide: { width: 50, alignItems: 'flex-end' },
  headerTitle: { ...Polished.typography.title, color: c.text, flex: 1, textAlign: 'center' },
  editButton: { ...Polished.typography.button, color: c.primary },
  notice: { flexDirection: 'row', alignItems: 'center', gap: Polished.spacing.sm, padding: Polished.spacing.md, borderRadius: Polished.radius.md, marginBottom: Polished.spacing.lg, borderWidth: 1 },
  noticeSuccess: { backgroundColor: c.success + '15', borderColor: c.success + '40' },
  noticeError: { backgroundColor: c.error + '15', borderColor: c.error + '40' },
  noticeText: { ...Polished.typography.caption, fontWeight: '500', flex: 1 },
  hero: { alignItems: 'center', gap: Polished.spacing.sm, paddingVertical: Polished.spacing.lg, marginBottom: Polished.spacing.lg },
  heroTitle: { ...Polished.typography.title, color: c.text, textAlign: 'center' },
  heroLocationRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  heroLocation: { ...Polished.typography.caption, color: c.textMuted },
  heroBadgeRow: { flexDirection: 'row', gap: Polished.spacing.sm },
  heroBadge: { paddingHorizontal: Polished.spacing.md, paddingVertical: 4, borderRadius: Polished.radius.xl, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
  heroBadgeTech: { backgroundColor: c.primary + '15', borderColor: c.primary + '60' },
  heroBadgeText: { ...Polished.typography.caption, color: c.textSecondary, fontWeight: '600' },
  heroBadgeTextTech: { color: c.primary },
  section: { padding: Polished.spacing.xl, marginBottom: Polished.spacing.xxl },
  collapsibleHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: Polished.spacing.sm },
  sectionLabel: { fontSize: 13, fontWeight: '600', color: c.textMuted, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: Polished.spacing.md },
  sectionPreview: { ...Polished.typography.caption, color: c.text, marginTop: -Polished.spacing.sm },
  viewLabel: { fontSize: 12, fontWeight: '600', color: c.textMuted, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: Polished.spacing.lg, marginBottom: Polished.spacing.sm },
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: Polished.spacing.sm, paddingVertical: Polished.spacing.sm, borderBottomWidth: 1, borderBottomColor: c.borderLight },
  infoRowText: { ...Polished.typography.body, color: c.textSecondary, flex: 1 },
  readOnlyText: { ...Polished.typography.body, color: c.textSecondary },
  readOnlyTextMuted: { ...Polished.typography.body, color: c.textMuted },
  bioText: { ...Polished.typography.body, color: c.textSecondary, lineHeight: 22 },
  chipRowCompact: { flexDirection: 'row', flexWrap: 'wrap', gap: Polished.spacing.sm },
  chipReadOnly: { paddingHorizontal: Polished.spacing.md, paddingVertical: 5, borderRadius: Polished.radius.xl, backgroundColor: c.accent + '25', borderWidth: 1, borderColor: c.accent + '60' },
  chipReadOnlyText: { fontSize: 13, fontWeight: '500', color: c.primaryDark },
  tierRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: Polished.spacing.xs },
  tierPrice: { ...Polished.typography.bodyMedium, color: c.primary, fontWeight: '700' },
  portfolioGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Polished.spacing.sm },
  portfolioThumb: { width: 100, height: 100, borderRadius: Polished.radius.md, backgroundColor: c.surface },
  roleRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Polished.spacing.md, marginBottom: Polished.spacing.sm },
  roleChip: { flexDirection: 'row', alignItems: 'center', gap: Polished.spacing.sm, paddingVertical: Polished.spacing.md, paddingHorizontal: Polished.spacing.lg, borderRadius: Polished.radius.xl, borderWidth: 2, borderColor: c.border, backgroundColor: c.surface },
  roleChipSelected: { borderColor: c.primary, backgroundColor: c.primary },
  roleChipText: { ...Polished.typography.bodyMedium, color: c.textSecondary },
  roleChipTextSelected: { color: '#fff' },
  buttonRow: { flexDirection: 'row', gap: Polished.spacing.md, marginBottom: Polished.spacing.lg },
});
