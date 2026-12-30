import { storage } from '@/firebase/config';
import * as ImagePicker from 'expo-image-picker';
import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { useCallback, useEffect, useRef } from 'react';
import { Alert } from 'react-native';

/** Reads a file or data address as a Blob. XHR is more reliable than fetch() for this in React Native. */
function readBlob(uri: string): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.onload = () => resolve(xhr.response);
    xhr.onerror = () => reject(new Error('Could not read photo'));
    xhr.responseType = 'blob';
    xhr.open('GET', uri, true);
    xhr.send(null);
  });
}

/** Storage folders, each with its own rule in storage.rules. Inspo photos are only for that booking's artist. */
export type PhotoFolder = 'portfolios' | 'inspo';

/** Lets the user pick photos and uploads them. Returns the new download URLs ([] if cancelled or failed). */
export async function pickAndUploadPhotos(uid: string, folder: PhotoFolder, limit = 0): Promise<string[]> {
  const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (status !== 'granted') {
    Alert.alert('Permission needed', 'Please allow access to your photo library.');
    return [];
  }
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: 0.7,
    base64: true, // a fresh JPEG. The original file can hold the exact place it was taken.
    allowsMultipleSelection: true,
    selectionLimit: limit, // 0 = no limit
  });
  if (result.canceled || !result.assets.length) return [];

  const urls: string[] = [];
  try {
    // One at a time: on iPhone, several at once sometimes never finish.
    for (const asset of result.assets) {
      if (!asset.base64) throw new Error('No JPEG for this photo'); // never upload the original
      const photoRef = ref(storage, `${folder}/${uid}/${Date.now()}_${Math.random().toString(36).slice(2)}.jpg`);
      await uploadBytes(photoRef, await readBlob(`data:image/jpeg;base64,${asset.base64}`), { contentType: 'image/jpeg' });
      urls.push(await getDownloadURL(photoRef));
    }
    return urls;
  } catch (e) {
    deleteRemovedPhotos(urls, []);
    console.error('Photo upload error:', e);
    Alert.alert('Upload failed', 'Could not upload photo. Please try again.');
    return [];
  }
}

/** Deletes photos that were in `before` but not in `after`. Best effort: failures are ignored. */
export function deleteRemovedPhotos(before: string[], after: string[]) {
  for (const url of before) {
    if (!after.includes(url)) deleteObject(ref(storage, url)).catch(() => {});
  }
}

/**
 * Cleans up Storage when a photo form closes. Leaving without saving deletes the new uploads.
 * Call the returned function with the final photos just before saving, and it deletes the removed ones
 * instead. If the save fails, call it again with the old photos.
 */
export function useUploadCleanup(photos: string[], saved: string[]) {
  const tracked = useRef({ seen: new Set<string>(), keep: saved });

  useEffect(() => {
    photos.forEach((url) => tracked.current.seen.add(url));
  }, [photos]);

  useEffect(() => {
    const t = tracked.current;
    return () => deleteRemovedPhotos([...t.seen], t.keep);
  }, []);

  return useCallback((finalPhotos: string[]) => {
    tracked.current.keep = finalPhotos;
  }, []);
}
