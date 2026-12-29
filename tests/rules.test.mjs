// Checks firestore.rules and storage.rules on local emulators. Run with: npm run test:rules
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  addDoc, collection, deleteDoc, deleteField, doc, getDoc, getDocs, onSnapshot, orderBy, query,
  serverTimestamp, setDoc, setLogLevel, Timestamp, updateDoc, where,
} from 'firebase/firestore';
import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';

setLogLevel('silent'); // denied requests are expected here

const HOUR = 3_600_000;
const inHours = (h) => Timestamp.fromMillis(Date.now() + h * HOUR);
const ok = assertSucceeds;
const no = assertFails;

let env, client, tech, other, demo, outsiders;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-polished',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8085 },
    storage: { rules: readFileSync('storage.rules', 'utf8'), host: '127.0.0.1', port: 9195 },
  });
  const as = (uid, email, email_verified = true) => env.authenticatedContext(uid, { email, email_verified });
  client = as('client', 'client@cornell.edu');
  tech = as('tech', 'tech@cornell.edu');
  other = as('other', 'other@cornell.edu');
  demo = as('demo', 'polish.app12@gmail.com');
  outsiders = {
    'signed out': env.unauthenticatedContext(),
    gmail: as('client', 'someone@gmail.com'),
    'unverified Cornell': as('client', 'client@cornell.edu', false),
    'cornell.edu.evil.com': as('client', 'a@cornell.edu.evil.com'),
    'notcornell.edu': as('client', 'a@notcornell.edu'),
  };
});

const booking = (changes) => ({
  techId: 'tech', clientId: 'client', dateTime: inHours(48), note: '', status: 'pending',
  appointmentType: 'Full Set', createdAt: Timestamp.now(), ...changes,
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.clearStorage();
  await env.withSecurityRulesDisabled(async (admin) => {
    const db = admin.firestore();
    await Promise.all([
      setDoc(doc(db, 'users/client'), { roles: ['user'], firstName: 'Cleo', profileCompleted: true }),
      setDoc(doc(db, 'users/tech'), { roles: ['nailTech'], firstName: 'Tia', profileCompleted: true }),
      setDoc(doc(db, 'users/other'), { roles: ['user'], email: 'other@cornell.edu', googleCalendar: { accessToken: 'x' } }),
      setDoc(doc(db, 'appointments/pending'), booking()),
      setDoc(doc(db, 'appointments/confirmed'), booking({ status: 'confirmed' })),
      setDoc(doc(db, 'appointments/expired'), booking({ dateTime: inHours(-48) })),
      setDoc(doc(db, 'appointments/done'), booking({ status: 'confirmed', dateTime: inHours(-48) })),
      setDoc(doc(db, 'threads/client_tech'), { participantIds: ['client', 'tech'], lastMessage: 'hi' }),
      setDoc(doc(db, 'threads/client_tech/messages/m1'), { text: 'hi', senderId: 'client', createdAt: Timestamp.now() }),
    ]);
  });
});

after(() => env?.cleanup());

test('outsiders are blocked everywhere', async () => {
  for (const [name, ctx] of Object.entries(outsiders)) {
    const db = ctx.firestore();
    for (const path of ['users/tech', 'appointments/pending', 'threads/client_tech', 'applications/client', 'reviews/done', 'admins/client']) {
      await no(getDoc(doc(db, path)), `${name} read ${path}`);
    }
    await no(setDoc(doc(db, 'users/client'), { roles: ['user'] }));
    await no(addDoc(collection(db, 'appointments'), booking()));
    await no(getDownloadURL(ref(ctx.storage(), 'portfolios/tech/a.jpg')));
    await no(uploadBytes(ref(ctx.storage(), 'portfolios/client/a.jpg'), new Uint8Array([1]), { contentType: 'image/jpeg' }));
  }
});

test('the demo account works', async () => {
  await ok(getDoc(doc(demo.firestore(), 'users/tech')));
  await ok(setDoc(doc(demo.firestore(), 'users/demo'), { roles: [], profileCompleted: false, createdAt: new Date() }));
});

test('profiles: read anyone, edit only your own', async () => {
  const db = client.firestore();
  await ok(getDocs(query(collection(db, 'users'), where('roles', 'array-contains', 'nailTech'))));
  await ok(updateDoc(doc(db, 'users/client'), { firstName: 'Clara', roles: ['user', 'nailTech'] }));
  await no(updateDoc(doc(db, 'users/tech'), { firstName: 'Hacked' }));
  await no(deleteDoc(doc(db, 'users/tech')));
  await no(updateDoc(doc(db, 'users/client'), { roles: ['admin'] }));
  await no(updateDoc(doc(db, 'users/client'), { isAdmin: true }));
  await no(updateDoc(doc(db, 'users/client'), { email: 'client@cornell.edu' }));
});

test('profiles: saving the way the app does', async () => {
  const save = (ctx, uid, data) => setDoc(doc(ctx.firestore(), 'users', uid), data, { mergeFields: Object.keys(data) });
  const profile = {
    createdAt: new Date(), roles: ['nailTech'], firstName: 'New', lastName: 'Tech', profileCompleted: true,
    preferences: deleteField(), location: 'North Campus', instagramHandle: '@new', nailTechProfile: { bio: 'hi' }, email: deleteField(),
  };
  await env.withSecurityRulesDisabled((admin) => deleteDoc(doc(admin.firestore(), 'users/client')));
  await ok(save(client, 'client', profile)); // first sign-in
  await ok(save(client, 'client', profile)); // later edit
  // Old profiles still hold an email and calendar tokens: they can be cleaned up, not kept.
  await no(updateDoc(doc(other.firestore(), 'users/other'), { firstName: 'O' }));
  await ok(updateDoc(doc(other.firestore(), 'users/other'), { email: deleteField(), googleCalendar: deleteField() }));
});

test('bookings: only the two people can see one', async () => {
  for (const [ctx, field, uid] of [[client, 'clientId', 'client'], [tech, 'techId', 'tech']]) {
    await ok(getDoc(doc(ctx.firestore(), 'appointments/pending')));
    await ok(getDocs(query(collection(ctx.firestore(), 'appointments'), where(field, '==', uid))));
  }
  await no(getDoc(doc(other.firestore(), 'appointments/pending')));
  await no(getDocs(query(collection(other.firestore(), 'appointments'), where('techId', '==', 'tech'))));
  await no(getDocs(collection(other.firestore(), 'appointments')));
});

test('bookings: requesting', async () => {
  const request = (changes) => addDoc(collection(client.firestore(), 'appointments'), booking(changes));
  await ok(request());
  await ok(request({ pricingTier: 'tier1', tierName: 'Minimal', tierPrice: 40, altTimeRequest: 'Fri?', addOns: ['removal'], removalPrice: 10 }));
  await no(request({ status: 'confirmed' }));
  await no(request({ clientId: 'other' }));
  await no(request({ techId: 'client' })); // yourself
  await no(request({ techId: 'other' })); // not a nail artist
  await no(request({ techId: 'nobody' }));
  await no(request({ dateTime: inHours(-1) }));
  await no(request({ surprise: true }));
});

test('bookings: only the artist answers, once, before it starts', async () => {
  const set = (ctx, id, data) => updateDoc(doc(ctx.firestore(), 'appointments', id), data);
  await no(set(client, 'pending', { status: 'confirmed' }));
  await no(set(other, 'pending', { status: 'confirmed' }));
  await no(set(tech, 'pending', { status: 'free' }));
  await no(set(tech, 'pending', { status: 'confirmed', tierPrice: 999 }));
  await no(set(tech, 'expired', { status: 'confirmed' }));
  await ok(set(tech, 'pending', { status: 'confirmed' }));
  await no(set(tech, 'pending', { status: 'declined' }));
  await no(set(client, 'pending', { dateTime: inHours(72) }));
  await no(deleteDoc(doc(client.firestore(), 'appointments/pending')));
});

test('bookings: each person marks their own calendar', async () => {
  const set = (ctx, data) => updateDoc(doc(ctx.firestore(), 'appointments/confirmed'), data);
  await no(set(client, { techCalendarEventId: 'added' }));
  await no(set(tech, { clientCalendarEventId: 'added' }));
  await no(set(other, { clientCalendarEventId: 'added' }));
  await ok(set(client, { clientCalendarEventId: 'added' }));
  await ok(set(tech, { techCalendarEventId: 'added' }));
});

test('reviews: one per accepted, past booking, by the customer', async () => {
  const review = (ctx, id, changes) => setDoc(doc(ctx.firestore(), 'reviews', id), {
    techId: 'tech', clientId: 'client', appointmentId: id, rating: 5, comment: 'Great', createdAt: serverTimestamp(), ...changes,
  });
  await no(review(client, 'confirmed')); // hasn't happened yet
  await no(review(client, 'expired')); // never accepted
  await no(review(client, 'made-up'));
  await no(review(other, 'done', { clientId: 'other' }));
  await no(review(tech, 'done'));
  await no(review(client, 'done', { rating: 6 }));
  await no(review(client, 'done', { rating: 0 }));
  await no(review(client, 'done', { techId: 'other' }));
  await no(review(client, 'done', { comment: 'x'.repeat(1001) }));
  await ok(review(client, 'done'));
  await no(review(client, 'done', { rating: 1 })); // second time
  await no(deleteDoc(doc(tech.firestore(), 'reviews/done')));
  await ok(getDocs(query(collection(other.firestore(), 'reviews'), where('techId', '==', 'tech'))));
  await ok(getDocs(query(collection(client.firestore(), 'reviews'), where('clientId', '==', 'client'))));
});

test('applications: private, and you cannot approve your own', async () => {
  const mine = doc(client.firestore(), 'applications/client');
  await ok(getDoc(mine)); // the app checks for one before it exists
  await no(setDoc(mine, { status: 'approved' }));
  await ok(setDoc(mine, { status: 'pending', bio: 'hi' }));
  await no(updateDoc(mine, { status: 'approved' }));
  await no(setDoc(mine, { status: 'pending', bio: 'again' }));
  await no(getDoc(doc(other.firestore(), 'applications/client')));
  await env.withSecurityRulesDisabled((admin) => updateDoc(doc(admin.firestore(), 'applications/client'), { status: 'declined' }));
  await ok(setDoc(mine, { status: 'pending', bio: 'second try' }));
});

test('chats: private to the two people', async () => {
  const messages = (ctx, id) => query(collection(ctx.firestore(), 'threads', id, 'messages'), orderBy('createdAt', 'asc'));
  await ok(getDocs(messages(tech, 'client_tech')));
  await no(getDocs(messages(other, 'client_tech')));
  await no(getDoc(doc(other.firestore(), 'threads/client_tech')));
  await ok(getDocs(query(collection(client.firestore(), 'threads'), where('participantIds', 'array-contains', 'client'))));
  await no(getDocs(query(collection(other.firestore(), 'threads'), where('participantIds', 'array-contains', 'client'))));
});

test('chats: sending', async () => {
  const preview = (ctx, id, changes) => setDoc(doc(ctx.firestore(), 'threads', id), {
    participantIds: id.split('_'), lastMessage: 'yo', lastMessageAt: serverTimestamp(), lastSenderId: 'client', ...changes,
  }, { merge: true });
  const send = (ctx, id, changes) => addDoc(collection(ctx.firestore(), 'threads', id, 'messages'), {
    text: 'yo', senderId: 'client', createdAt: serverTimestamp(), ...changes,
  });
  await ok(preview(client, 'client_tech'));
  await ok(send(client, 'client_tech'));
  await no(send(client, 'client_tech', { senderId: 'tech' }));
  await no(send(client, 'client_tech', { text: '' }));
  await no(send(client, 'client_tech', { text: 'x'.repeat(2001) }));
  await no(send(other, 'client_tech', { senderId: 'other' }));
  await no(preview(other, 'client_tech', { lastSenderId: 'other' }));
  await no(preview(client, 'client_tech', { participantIds: ['client', 'other'] }));
  await no(preview(client, 'other_tech'));
  await no(preview(client, 'client_client'));
  await no(updateDoc(doc(tech.firestore(), 'threads/client_tech/messages/m1'), { text: 'edited' }));
  await no(deleteDoc(doc(client.firestore(), 'threads/client_tech/messages/m1')));
});

test('chats: the first message in a new chat shows up live', async () => {
  const db = client.firestore();
  const arrived = new Promise((resolve, reject) => {
    const stop = onSnapshot(query(collection(db, 'threads/client_other/messages'), orderBy('createdAt', 'asc')), (snap) => {
      if (snap.empty || snap.metadata.hasPendingWrites) return;
      stop();
      resolve();
    }, reject);
  });
  await ok(setDoc(doc(db, 'threads/client_other'), {
    participantIds: ['client', 'other'], lastMessage: 'hi', lastMessageAt: serverTimestamp(), lastSenderId: 'client',
  }, { merge: true }));
  await ok(addDoc(collection(db, 'threads/client_other/messages'), { text: 'hi', senderId: 'client', createdAt: serverTimestamp() }));
  await arrived;
});

test('nobody can touch the admins list or unknown collections', async () => {
  for (const path of ['admins/client', 'secrets/x']) {
    await no(getDoc(doc(client.firestore(), path)));
    await no(setDoc(doc(client.firestore(), path), { a: 1 }));
  }
});

test('photos: images only, in your own folder', async () => {
  const photo = (ctx, path) => ref(ctx.storage(), path);
  const bytes = new Uint8Array([1, 2, 3]);
  const image = { contentType: 'image/jpeg' };
  await ok(uploadBytes(photo(tech, 'portfolios/tech/a.jpg'), bytes, image));
  await ok(getDownloadURL(photo(tech, 'portfolios/tech/a.jpg')));
  await ok(getDownloadURL(photo(client, 'portfolios/tech/a.jpg')));
  await no(uploadBytes(photo(client, 'portfolios/tech/b.jpg'), bytes, image));
  await no(uploadBytes(photo(tech, 'portfolios/tech/c.pdf'), bytes, { contentType: 'application/pdf' }));
  await no(uploadBytes(photo(tech, 'portfolios/tech/big.jpg'), new Uint8Array(20 * 1024 * 1024), image));
  await no(uploadBytes(photo(tech, 'elsewhere/a.jpg'), bytes, image));
  await no(deleteObject(photo(client, 'portfolios/tech/a.jpg')));
  await ok(deleteObject(photo(tech, 'portfolios/tech/a.jpg')));
});
