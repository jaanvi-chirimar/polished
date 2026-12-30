import { Polished } from '@/constants/theme';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleProp, StyleSheet, TouchableOpacity, ViewStyle } from 'react-native';

/** A sideways row of photos. Tap one to see all of it, full screen. */
export default function PhotoRow({ photos, size = 110, style }: { photos: string[]; size?: number; style?: StyleProp<ViewStyle> }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.row, style]}>
        {photos.map((url, i) => (
          <TouchableOpacity key={url} onPress={() => setOpen(url)} activeOpacity={0.85} accessibilityLabel={`Photo ${i + 1}`}>
            <Image source={{ uri: url }} style={[styles.thumb, { width: size, height: size }]} contentFit="cover" />
          </TouchableOpacity>
        ))}
      </ScrollView>
      <Modal visible={!!open} transparent animationType="fade" onRequestClose={() => setOpen(null)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(null)} accessibilityLabel="Close photo">
          {open && <Image source={{ uri: open }} style={styles.full} contentFit="contain" />}
          <Ionicons name="close" size={28} color="#fff" style={styles.close} />
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  row: { gap: Polished.spacing.sm },
  thumb: { borderRadius: Polished.radius.md, backgroundColor: Polished.colors.borderLight },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', justifyContent: 'center' },
  full: { width: '100%', height: '80%' },
  close: { position: 'absolute', top: 60, right: 20 },
});
