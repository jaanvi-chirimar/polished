/**
 * Phone notifications: asking for permission, saving which phones to notify, and opening the right
 * screen from a tap. The notifications themselves are sent by functions/.
 */
import { useAuth } from '@/contexts/AuthContext';
import { db } from '@/firebase/config';
import * as Notifications from 'expo-notifications';
import { Href, router, usePathname } from 'expo-router';
import { arrayRemove, arrayUnion, doc, setDoc } from 'firebase/firestore';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

const supported = Platform.OS !== 'web';
let openPath = '';
let myToken: string | null = null;

if (supported) {
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      // No banner for the chat or booking you're already looking at.
      const show = notification.request.content.data?.url !== openPath;
      return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: false };
    },
  });
}

/**
 * Saves this phone so it gets notifications. With `ask`, shows the iPhone's permission question if
 * they haven't answered it. Never throws: the app works without notifications.
 */
export async function turnOnNotifications(uid: string, { ask }: { ask: boolean }) {
  if (!supported) return;
  try {
    let { granted, canAskAgain } = await Notifications.getPermissionsAsync();
    if (!granted && ask && canAskAgain) ({ granted } = await Notifications.requestPermissionsAsync());
    if (!granted) return;
    const token = (await Notifications.getExpoPushTokenAsync()).data;
    await setDoc(doc(db, 'settings', uid), { pushTokens: arrayUnion(token) }, { merge: true });
    myToken = token;
  } catch (error) {
    console.warn('Notifications are off:', error);
  }
}

/** Call before signing out, so the next person on this phone doesn't get your notifications. */
export async function forgetThisPhone(uid: string) {
  if (!myToken) return;
  const forget = setDoc(doc(db, 'settings', uid), { pushTokens: arrayRemove(myToken) }, { merge: true });
  myToken = null;
  // Without a connection this never finishes, and signing out shouldn't wait for it.
  await Promise.race([forget, new Promise((resolve) => setTimeout(resolve, 3000))]);
}

/** Only the screens functions/ sends people to. */
function urlFrom(response: Notifications.NotificationResponse): string | null {
  const url = response.notification.request.content.data?.url;
  return typeof url === 'string' && /^\/(admin|reports|apply|artist-setup|(booking|inbox\/chat)\/[\w-]+)$/.test(url) ? url : null;
}

/** Keeps this phone signed up for notifications and opens the right screen from a tap. Used once, in app/_layout.tsx. */
export function useNotifications() {
  const { user, userProfile, isTech, isAdmin } = useAuth();
  const pathname = usePathname();
  const response = Notifications.useLastNotificationResponse();
  const opened = useRef<string | null>(null);
  const uid = userProfile?.profileCompleted ? user?.uid : undefined;

  useEffect(() => {
    openPath = pathname;
  }, [pathname]);

  // Artists and admins are asked right away. Everyone else is asked after their first request or application.
  useEffect(() => {
    if (uid) turnOnNotifications(uid, { ask: isTech || isAdmin });
  }, [uid, isTech, isAdmin]);

  useEffect(() => {
    if (!uid || !response) return;
    const { identifier } = response.notification.request;
    if (opened.current === identifier) return;
    opened.current = identifier;
    const url = urlFrom(response);
    if (url && url !== openPath) router.push(url as Href);
  }, [uid, response]);
}
