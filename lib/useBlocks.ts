import { useAuth } from '@/contexts/AuthContext';
import { subscribeToBlocks } from '@/lib/safety';
import { useEffect, useState } from 'react';

/** The people you blocked, live. Null while loading. */
export function useBlocks(): string[] | null {
  const uid = useAuth().user?.uid;
  const [blocked, setBlocked] = useState<string[] | null>(null);
  useEffect(() => (uid ? subscribeToBlocks(uid, setBlocked) : undefined), [uid]);
  return blocked;
}
