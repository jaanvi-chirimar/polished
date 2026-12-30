/** Chats: the list of them, their messages, and sending one. */
import { db } from '@/firebase/config';
import { getUserName, toDate } from '@/lib/utils';
import { addDoc, collection, doc, onSnapshot, orderBy, query, serverTimestamp, setDoc, where } from 'firebase/firestore';

export type Thread = { id: string; otherName: string; lastMessage: string; lastMessageAt: Date | null };
export type Message = { id: string; text: string; senderId: string; createdAt: Date };

/** Chat thread ID for two users: their uids sorted and joined, so both always get the same thread. */
export function getThreadId(uid1: string, uid2: string): string {
  return [uid1, uid2].sort().join('_');
}

/** The other person's uid in a chat thread. */
export function otherParticipant(threadId: string, myUid: string): string {
  return threadId.split('_').find((id) => id !== myUid) ?? myUid;
}

/** Your chats, newest first, live. */
export function subscribeToThreads(uid: string, onChange: (threads: Thread[]) => void) {
  return onSnapshot(
    query(collection(db, 'threads'), where('participantIds', 'array-contains', uid)),
    async (snapshot) => {
      const threads = await Promise.all(
        snapshot.docs.map(async (d) => ({
          id: d.id,
          otherName: await getUserName(otherParticipant(d.id, uid)),
          lastMessage: d.data().lastMessage || '',
          lastMessageAt: toDate(d.data().lastMessageAt),
        }))
      );
      onChange(threads.sort((a, b) => (b.lastMessageAt?.getTime() ?? 0) - (a.lastMessageAt?.getTime() ?? 0)));
    },
    (error) => {
      console.error('Inbox threads listener:', error);
      onChange([]);
    }
  );
}

/** Every message in a chat, newest first, live. */
export function subscribeToMessages(threadId: string, onChange: (messages: Message[]) => void) {
  return onSnapshot(
    query(collection(db, 'threads', threadId, 'messages'), orderBy('createdAt', 'desc')),
    (snapshot) =>
      onChange(
        snapshot.docs.map((d) => ({
          id: d.id,
          text: d.data().text || '',
          senderId: d.data().senderId || '',
          createdAt: toDate(d.data().createdAt) ?? new Date(),
        }))
      ),
    (error) => console.error('Chat messages listener:', error)
  );
}

/** The rules refuse this if either person blocked the other. */
export async function sendMessage(threadId: string, senderId: string, text: string) {
  // Creates the thread on the first message, updates its preview after that.
  await setDoc(
    doc(db, 'threads', threadId),
    { participantIds: threadId.split('_'), lastMessage: text, lastMessageAt: serverTimestamp(), lastSenderId: senderId },
    { merge: true }
  );
  await addDoc(collection(db, 'threads', threadId, 'messages'), { text, senderId, createdAt: serverTimestamp() });
}
