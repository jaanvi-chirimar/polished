import { findBadWord } from '@/lib/words';
import { Alert } from 'react-native';

/** True if it's fine to send. If not, says which word to take out. */
export function checkWords(texts: (string | null | undefined)[], { isPublic = false } = {}): boolean {
  const word = findBadWord(texts, isPublic);
  if (word) Alert.alert('Please change the wording', `“${word}” isn’t allowed on Polished.`);
  return !word;
}
