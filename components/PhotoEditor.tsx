import { Polished } from '@/constants/theme';
import { deleteRemovedPhotos, PhotoFolder, pickAndUploadPhotos } from '@/lib/portfolio';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

/**
 * Photo grid: + to upload, × to remove. In a portfolio, tapping a photo makes it the cover.
 * Only changes the list; the screen decides when removed photos are deleted from Storage.
 */
export default function PhotoEditor({
  uid,
  photos,
  onChange,
  folder = 'portfolios',
  max,
  onUploading,
}: {
  uid: string;
  photos: string[];
  onChange: (photos: string[]) => void;
  folder?: PhotoFolder;
  max?: number;
  /** Called when an upload starts and ends, so the screen can wait for it. */
  onUploading?: (uploading: boolean) => void;
}) {
  const hasCover = folder === 'portfolios';
  const [uploading, setUploading] = useState(false);
  /** The photos as they are now, or null once the screen has closed. Uploads can finish after either changes. */
  const latest = useRef<string[] | null>(photos);

  useEffect(() => {
    latest.current = photos;
  }, [photos]);

  useEffect(
    () => () => {
      latest.current = null;
    },
    []
  );

  const addPhotos = async () => {
    setUploading(true);
    onUploading?.(true);
    const urls = await pickAndUploadPhotos(uid, folder, max && max - photos.length);
    if (!latest.current) {
      deleteRemovedPhotos(urls, []);
      return;
    }
    setUploading(false);
    onUploading?.(false);
    if (urls.length) onChange([...latest.current, ...urls]);
  };

  return (
    <>
      {hasCover && photos.length > 1 && <Text style={styles.hint}>Tap a photo to make it your cover.</Text>}
      <View style={styles.grid}>
        {photos.map((url, idx) => (
          <View key={url}>
            <TouchableOpacity
              onPress={() => onChange([url, ...photos.filter((u) => u !== url)])}
              disabled={!hasCover || idx === 0}
              activeOpacity={0.85}
              accessibilityLabel={hasCover ? (idx === 0 ? 'Cover photo' : 'Make this the cover') : `Photo ${idx + 1}`}
            >
              <Image source={{ uri: url }} style={styles.thumb} contentFit="cover" />
              {hasCover && idx === 0 && (
                <View style={styles.coverBadge}>
                  <Ionicons name="star" size={10} color="#fff" />
                  <Text style={styles.coverBadgeText}>Cover</Text>
                </View>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.removeIcon}
              onPress={() => onChange(photos.filter((u) => u !== url))}
              hitSlop={8}
              accessibilityLabel="Remove photo"
            >
              <Ionicons name="close-circle" size={22} color="#fff" />
            </TouchableOpacity>
          </View>
        ))}
        {(!max || photos.length < max) && (
          <TouchableOpacity style={styles.addButton} onPress={addPhotos} disabled={uploading} activeOpacity={0.8} accessibilityLabel="Add photos">
            {uploading ? (
              <ActivityIndicator color={Polished.colors.primary} />
            ) : (
              <Ionicons name="add" size={28} color={Polished.colors.primary} />
            )}
          </TouchableOpacity>
        )}
      </View>
    </>
  );
}

const THUMB_SIZE = 100;

const styles = StyleSheet.create({
  hint: { ...Polished.typography.caption, color: Polished.colors.textMuted, marginBottom: Polished.spacing.md },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Polished.spacing.sm, marginBottom: Polished.spacing.lg },
  thumb: { width: THUMB_SIZE, height: THUMB_SIZE, borderRadius: Polished.radius.md, backgroundColor: Polished.colors.surface },
  removeIcon: { position: 'absolute', top: 4, right: 4 },
  coverBadge: {
    position: 'absolute',
    bottom: 4,
    left: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: Polished.colors.primary,
    borderRadius: Polished.radius.sm,
    paddingHorizontal: 5,
    paddingVertical: 2,
  },
  coverBadgeText: { color: '#fff', fontSize: 9, fontWeight: '700' },
  addButton: {
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: Polished.radius.md,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: Polished.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Polished.colors.surface,
  },
});
