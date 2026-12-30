import { getUserName } from '@/lib/utils';
import { useEffect, useState } from 'react';

/** Someone's name. Empty while it loads. */
export function useUserName(uid: string | undefined, fallback?: string): string {
  const [name, setName] = useState('');
  useEffect(() => {
    if (!uid) return;
    let mounted = true;
    getUserName(uid, fallback).then((n) => { if (mounted) setName(n); });
    return () => { mounted = false; };
  }, [uid, fallback]);
  return name;
}
