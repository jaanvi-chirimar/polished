import { Polished } from '@/constants/theme';
import React from 'react';
import { StyleSheet, TouchableOpacity } from 'react-native';

/** A small box around a day or time. Tapping it opens the picker for it. */
export default function PickerButton({ open, onPress, children }: { open: boolean; onPress: () => void; children: React.ReactNode }) {
  return (
    <TouchableOpacity style={[styles.button, open && styles.open]} onPress={onPress} activeOpacity={0.8}>
      {children}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: {
    paddingHorizontal: Polished.spacing.md,
    paddingVertical: 6,
    borderRadius: Polished.radius.md,
    borderWidth: 1,
    borderColor: Polished.colors.border,
    backgroundColor: Polished.colors.background,
  },
  open: { borderColor: Polished.colors.primary },
});
