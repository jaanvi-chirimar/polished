/** Small building blocks and shared styles used across screens. */
import { Polished } from '@/constants/theme';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import {
  ActivityIndicator, StyleProp, StyleSheet, Switch, Text, TextInput, TextInputProps, TouchableOpacity, View, ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const c = Polished.colors;
const s = Polished.spacing;
type IconName = keyof typeof Ionicons.glyphMap;

export const ui = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.background },
  /** Space around a tab's content. Other screens use <Screen>. */
  tab: { paddingHorizontal: s.xl, paddingTop: 56 },
  /** Room to scroll past the last thing on a screen. */
  scrollEnd: { paddingBottom: 48 },
  card: {
    backgroundColor: c.surface,
    borderRadius: Polished.radius.lg,
    padding: s.lg,
    borderWidth: 1,
    borderColor: c.borderLight,
    ...Polished.shadowSm,
  },
  title: { ...Polished.typography.title, color: c.text },
  subtitle: { ...Polished.typography.subtitle, color: c.text },
  body: { ...Polished.typography.body, color: c.textSecondary },
  caption: { ...Polished.typography.caption, color: c.textSecondary },
  muted: { ...Polished.typography.caption, color: c.textMuted },
  price: { ...Polished.typography.bodyMedium, color: c.primary, fontWeight: '700' },
  link: { color: c.primaryDark, fontWeight: '600' },
  label: { ...Polished.typography.bodyMedium, color: c.text, marginBottom: s.md },
  hint: { ...Polished.typography.caption, color: c.textMuted, marginBottom: s.md },
  spaced: { marginTop: s.xl },
  row: { flexDirection: 'row', alignItems: 'center', gap: s.sm },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: s.sm, marginBottom: s.lg },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: s.md },
  input: {
    ...Polished.typography.body,
    color: c.text,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: Polished.radius.md,
    padding: s.lg,
    marginBottom: s.lg,
    backgroundColor: c.surface,
    maxHeight: 200, // long text scrolls inside, so the box always fits above the keyboard
  },
  inputError: { borderColor: c.error },
  textArea: { minHeight: 80, textAlignVertical: 'top' },
  errorText: { ...Polished.typography.caption, color: c.error, marginTop: -s.md, marginBottom: s.lg },
});

/** A whole screen with a back arrow and title at the top. `gap` is the space above them. */
export function Screen({ title, right, gap = s.lg, children }: { title?: string; right?: React.ReactNode; gap?: number; children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[ui.screen, { paddingTop: insets.top + gap, paddingHorizontal: s.xl }]}>
      <BackHeader title={title} right={right} />
      {children}
    </View>
  );
}

/** A text box. With `multiline` it starts taller. */
export function Input({ error, style, ...props }: TextInputProps & { error?: boolean }) {
  return (
    <TextInput
      placeholderTextColor={c.textMuted}
      {...props}
      style={[ui.input, props.multiline && ui.textArea, error && ui.inputError, style]}
    />
  );
}

/** What's wrong with the box above it. */
export function FieldError({ message }: { message?: string }) {
  return message ? <Text style={ui.errorText}>{message}</Text> : null;
}

/** An on/off switch in the app's colors. */
export function Toggle({ value, onChange, disabled, label }: { value: boolean; onChange: (on: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <Switch
      value={value}
      onValueChange={onChange}
      disabled={disabled}
      trackColor={{ false: c.border, true: c.primary }}
      thumbColor="#fff"
      accessibilityLabel={label}
    />
  );
}

/** A checkbox with a label. Tap anywhere on it. */
export function CheckRow({ label, checked, onChange, right }: { label: string; checked: boolean; onChange: (checked: boolean) => void; right?: React.ReactNode }) {
  return (
    <TouchableOpacity style={ui.row} onPress={() => onChange(!checked)} activeOpacity={0.8}>
      <Ionicons name={checked ? 'checkbox' : 'square-outline'} size={22} color={c.primary} />
      <Text style={[ui.body, { flex: 1, color: c.text }]}>{label}</Text>
      {right}
    </TouchableOpacity>
  );
}

/** A rounded, tappable pill that can be selected. */
export function Chip({ label, selected, onPress, disabled }: { label: string; selected?: boolean; onPress?: () => void; disabled?: boolean }) {
  return (
    <TouchableOpacity
      style={[styles.chip, selected && styles.chipSelected, disabled && styles.chipDisabled]}
      onPress={onPress}
      disabled={disabled || !onPress}
      activeOpacity={0.8}
    >
      <Text style={[styles.chipText, selected && styles.chipTextSelected, disabled && { color: c.textMuted }]}>{label}</Text>
    </TouchableOpacity>
  );
}

/** Chips to pick one from. `label` says what each one shows, if that's not the option itself. */
export function ChipGroup<T extends string | number>({
  options,
  selected,
  onSelect,
  label = String,
  style,
}: {
  options: readonly T[];
  selected: T | null;
  onSelect: (option: T) => void;
  label?: (option: T) => string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[ui.chipRow, style]}>
      {options.map((option) => (
        <Chip key={option} label={label(option)} selected={selected === option} onPress={() => onSelect(option)} />
      ))}
    </View>
  );
}

type ButtonVariant = 'primary' | 'outline' | 'danger' | 'dangerOutline' | 'secondary';

export function Button({
  title,
  onPress,
  variant = 'primary',
  icon,
  loading,
  disabled,
  small,
  style,
}: {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const filled = variant === 'primary' || variant === 'danger';
  const color = filled ? '#fff' : variant === 'secondary' ? c.text : variant === 'dangerOutline' ? c.error : c.primary;
  return (
    <TouchableOpacity
      style={[styles.button, styles[variant], small && styles.buttonSmall, (disabled || loading) && { opacity: 0.6 }, style]}
      onPress={onPress}
      disabled={disabled || loading}
      activeOpacity={0.85}
    >
      {loading ? (
        <ActivityIndicator color={color} />
      ) : (
        <>
          {icon && <Ionicons name={icon} size={small ? 14 : 20} color={color} />}
          <Text style={[small ? styles.buttonTextSmall : styles.buttonText, { color }]}>{title}</Text>
        </>
      )}
    </TouchableOpacity>
  );
}

/** Centered spinner or icon with a message, for loading, empty and error states. */
export function CenterMessage({ loading, icon, title, subtitle }: { loading?: boolean; icon?: IconName; title?: string; subtitle?: string }) {
  return (
    <View style={styles.center}>
      {loading ? (
        <ActivityIndicator size="large" color={c.primary} />
      ) : icon ? (
        <Ionicons name={icon} size={48} color={c.textMuted} />
      ) : null}
      {title ? <Text style={styles.centerTitle}>{title}</Text> : null}
      {subtitle ? <Text style={styles.centerSubtitle}>{subtitle}</Text> : null}
    </View>
  );
}

/** Back arrow, centered title, and an optional item on the right. <Screen> already has one. */
export function BackHeader({ title, right }: { title?: string; right?: React.ReactNode }) {
  return (
    <View style={styles.header}>
      <TouchableOpacity onPress={() => router.back()} style={styles.headerSide} hitSlop={10}>
        <Ionicons name="arrow-back" size={24} color={c.text} />
      </TouchableOpacity>
      <Text style={styles.headerTitle} numberOfLines={1}>{title}</Text>
      <View style={[styles.headerSide, { alignItems: 'flex-end' }]}>{right}</View>
    </View>
  );
}

/** A 1–5 star rating. Pass `onChange` to make the stars tappable. */
export function Stars({ rating, size = 14, onChange }: { rating: number; size?: number; onChange?: (rating: number) => void }) {
  return (
    <View style={{ flexDirection: 'row', gap: onChange ? s.md : 2 }}>
      {[1, 2, 3, 4, 5].map((i) => (
        <TouchableOpacity key={i} onPress={() => onChange?.(i)} disabled={!onChange} activeOpacity={0.7}>
          <Ionicons name={i <= Math.round(rating) ? 'star' : 'star-outline'} size={size} color="#F5A623" />
        </TouchableOpacity>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    paddingHorizontal: s.md,
    paddingVertical: s.sm,
    borderRadius: Polished.radius.xl,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  chipSelected: { backgroundColor: c.primary, borderColor: c.primary },
  chipDisabled: { backgroundColor: c.borderLight, borderColor: c.borderLight },
  chipText: { ...Polished.typography.caption, color: c.textSecondary, fontWeight: '500' },
  chipTextSelected: { color: '#fff' },

  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s.sm,
    paddingVertical: s.lg,
    paddingHorizontal: s.lg,
    borderRadius: Polished.radius.lg,
  },
  buttonSmall: { paddingVertical: s.sm, paddingHorizontal: s.md, gap: 4 },
  buttonText: Polished.typography.button,
  buttonTextSmall: { ...Polished.typography.caption, fontWeight: '600' },
  primary: { backgroundColor: c.primary, ...Polished.shadow },
  danger: { backgroundColor: c.error },
  outline: { borderWidth: 1, borderColor: c.primary },
  dangerOutline: { borderWidth: 1, borderColor: c.error },
  secondary: { borderWidth: 1, borderColor: c.border, backgroundColor: c.surface },

  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: s.xl, gap: s.sm },
  centerTitle: { ...Polished.typography.subtitle, color: c.textSecondary, textAlign: 'center', marginTop: s.sm },
  centerSubtitle: { ...Polished.typography.caption, color: c.textMuted, textAlign: 'center' },

  header: { flexDirection: 'row', alignItems: 'center', marginBottom: s.lg },
  headerSide: { width: 50 },
  headerTitle: { ...Polished.typography.subtitle, color: c.text, flex: 1, textAlign: 'center' },
});
