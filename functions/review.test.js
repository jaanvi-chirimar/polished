// The login for Apple's reviewers: the real server code, the real rules and the app's real booking code, on the local emulators.
// Run with: npm run test:rules (from the project root)
import { assertFails as no, assertSucceeds as ok, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  addDoc, collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, setLogLevel, updateDoc, where,
} from 'firebase/firestore';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import '../tests/app.mjs';
import { deleteAccount } from './accounts.js';
import { acceptForSample, isReviewer, ithaca, signInReviewer } from './review.js';

const { signInAs } = await import('../tests/firebase.mjs');
const { acceptRequest, requestBooking } = await import('../lib/appointments.ts');
const { blockPerson, sendReport } = await import('../lib/safety.ts');
setLogLevel('silent');

const PROJECT = 'demo-polished-review';
const PASSWORD = 'made-up-for-this-test-only';
let app, server, env, reviewer, cleo;

before(async () => {
  for (const name of ['FIRESTORE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST', 'FIREBASE_STORAGE_EMULATOR_HOST']) {
    assert.ok(process.env[name], `needs ${name}, so it can never touch real data`);
  }
  app = initializeApp({ projectId: PROJECT, storageBucket: `${PROJECT}.appspot.com` }, 'review');
  server = { db: getFirestore(app), auth: getAuth(app), bucket: getStorage(app).bucket() };
  env = await initializeTestEnvironment({
    projectId: PROJECT, // photo rules are in tests/rules.test.mjs: the emulator only holds one copy, so one file loads them
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8085 },
  });
  reviewer = env.authenticatedContext('reviewer', { reviewer: true });
  cleo = env.authenticatedContext('cleo', { email: 'cleo@cornell.edu', email_verified: true });
});

const read = async (path) => (await server.db.doc(path).get()).data();

beforeEach(async () => {
  await env.clearFirestore();
  await server.auth.deleteUsers((await server.auth.listUsers()).users.map((u) => u.uid));
  await server.db.doc('users/cleo').set({ firstName: 'Cleo', roles: ['user'] });
  await server.db.doc('users/tia').set({ firstName: 'Tia', roles: ['nailTech'] });
  await server.db.doc('busy/tias').set({ techId: 'tia', start: new Date(), end: new Date() });
  await server.db.doc('reviews/tias').set({ techId: 'tia', clientId: 'cleo', rating: 5 });
  await signInReviewer(server);
});

after(async () => {
  await env?.cleanup();
  await deleteApp(app);
});

test('only the right username and password work, and a missing or short password never does', () => {
  assert.equal(isReviewer('reviewer', PASSWORD, PASSWORD), true);
  assert.equal(isReviewer(' Reviewer ', `${PASSWORD} `, PASSWORD), true); // copied with a space, or capitalized by the phone
  for (const [username, password] of [['reviewer', 'wrong'], ['cleo', PASSWORD], ['reviewer', ''], [undefined, undefined], ['reviewer', { a: 1 }]]) {
    assert.equal(isReviewer(username, password, PASSWORD), false);
  }
  for (const real of [undefined, '', 'short']) assert.equal(isReviewer('reviewer', real ?? '', real), false);
});

test('the token really signs in, and keeps its access when it’s renewed an hour later', async () => {
  // The auth emulator's sign-in always belongs to the project it was started with.
  const main = initializeApp({ projectId: 'demo-polished' }, 'review-sign-in');
  const auth = getAuth(main);
  const post = async (path, body) => {
    const response = await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/${path}?key=fake`, {
      method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' },
    });
    return response.json();
  };
  const token = await signInReviewer({ ...server, auth });
  const first = await post('identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken', { token, returnSecureToken: true });
  const renewed = await post('securetoken.googleapis.com/v1/token', { grant_type: 'refresh_token', refresh_token: first.refreshToken });
  for (const idToken of [first.idToken, renewed.id_token]) {
    const claims = await auth.verifyIdToken(idToken);
    assert.equal(claims.uid, 'reviewer');
    assert.equal(claims.reviewer, true);
  }
  await auth.deleteUser('reviewer');
  await deleteApp(main);
});

test('a reviewer can’t see or reach real students', async () => {
  const db = reviewer.firestore();
  await no(getDoc(doc(db, 'users/cleo')));
  await no(getDocs(query(collection(db, 'users'), where('roles', 'array-contains', 'nailTech'))));
  await no(getDocs(query(collection(db, 'busy'), where('techId', '==', 'tia'))));
  await no(getDocs(query(collection(db, 'reviews'), where('techId', '==', 'tia'))));
  signInAs(reviewer);
  await assert.rejects(requestBooking({ techId: 'tia', clientId: 'reviewer', dateTime: ithaca(new Date(), 4, 12), appointmentType: 'Manicure', note: '' }));
  await no(setDoc(doc(db, 'threads/cleo_reviewer'), { participantIds: ['cleo', 'reviewer'], lastMessage: 'hi', lastMessageAt: serverTimestamp(), lastSenderId: 'reviewer' }));
});

test('students can’t reach the sample people, or make themselves one', async () => {
  signInAs(cleo);
  await assert.rejects(requestBooking({ techId: 'sampleartist', clientId: 'cleo', dateTime: ithaca(new Date(), 4, 12), appointmentType: 'Manicure', note: '' }));
  await no(updateDoc(doc(cleo.firestore(), 'users/cleo'), { sample: true }));
});

test('a reviewer sees the sample artist, books, and it’s accepted with an address', async () => {
  const db = reviewer.firestore();
  const people = await ok(getDocs(query(collection(db, 'users'), where('sample', '==', true))));
  assert.deepEqual(people.docs.map((d) => d.id).sort(), ['reviewer', 'sampleartist', 'samplecustomer']);
  const photo = people.docs.find((d) => d.id === 'sampleartist').data().nailTechProfile.portfolio[0];
  assert.equal((await fetch(photo)).status, 200);
  assert.equal((await ok(getDocs(query(collection(db, 'reviews'), where('techId', '==', 'sampleartist'))))).size, 1);

  signInAs(reviewer);
  const id = await requestBooking({
    techId: 'sampleartist', clientId: 'reviewer', dateTime: ithaca(new Date(), 4, 12), appointmentType: 'Manicure', note: '', tier: { key: 'tier1', name: 'Solid Color', price: 30 },
  });
  await acceptForSample(server.db, id, await read(`appointments/${id}`));
  assert.equal((await getDoc(doc(db, `appointments/${id}`))).data().status, 'confirmed');
  assert.match((await ok(getDoc(doc(db, `details/${id}`)))).data().address, /Sample address/);
  assert.equal((await ok(getDocs(query(collection(db, 'busy'), where('techId', '==', 'sampleartist'))))).size, 2);
});

test('requests to real artists are never accepted for them', async () => {
  await server.db.doc('appointments/real').set({ techId: 'tia', clientId: 'cleo', dateTime: new Date(), status: 'pending' });
  await acceptForSample(server.db, 'real', await read('appointments/real'));
  assert.equal((await read('appointments/real')).status, 'pending');
});

test('a reviewer can try the rest: answer a request, message, review, report and block', async () => {
  const db = reviewer.firestore();
  signInAs(reviewer);
  const request = await read('appointments/samplerequest');
  await acceptRequest({ id: 'samplerequest', ...request, dateTime: request.dateTime.toDate() }, 90, { address: 'Here', payment: 'Cash' });
  assert.equal((await read('appointments/samplerequest')).status, 'confirmed');

  await ok(addDoc(collection(db, 'threads/reviewer_sampleartist/messages'), { text: 'hi', senderId: 'reviewer', createdAt: serverTimestamp() }));
  // The review form only shows once the app has seen there's no review yet.
  await ok(getDoc(doc(db, 'reviews/samplepast')));
  await ok(setDoc(doc(db, 'reviews/samplepast'), { techId: 'sampleartist', clientId: 'reviewer', appointmentId: 'samplepast', rating: 4, comment: 'Nice', createdAt: serverTimestamp() }));
  await ok(sendReport({ by: 'reviewer', about: 'sampleartist', from: 'chat', refId: 'reviewer_sampleartist', reason: 'Something else', details: '' }));
  await ok(updateDoc(doc(db, 'users/reviewer'), { firstName: 'Pat', roles: ['user'] }));
  await ok(updateDoc(doc(db, 'users/reviewer'), { roles: ['user', 'nailTech'] }));

  await blockPerson('reviewer', 'sampleartist');
  assert.equal((await read('appointments/samplebooked')).status, 'cancelled');
});

test('signing in again starts over, even after deleting the account, and leaves everyone else alone', async () => {
  signInAs(reviewer);
  await blockPerson('reviewer', 'sampleartist');
  await deleteAccount(server, 'reviewer');
  await assert.rejects(server.auth.getUser('reviewer'));

  await signInReviewer(server);
  assert.equal((await read('users/reviewer')).firstName, 'App');
  assert.equal((await read('appointments/samplebooked')).status, 'confirmed');
  assert.equal(await read('blocks/reviewer_sampleartist'), undefined);
  assert.equal((await server.db.collection('appointments').get()).size, 3);
  assert.equal((await read('users/cleo')).firstName, 'Cleo');
  assert.ok((await read('busy/tias')) && (await read('reviews/tias')));
});

test('sample times are Ithaca time in winter and summer', () => {
  assert.equal(ithaca(new Date('2027-01-28T03:00:00Z'), 2, 15).toISOString(), '2027-01-29T20:00:00.000Z'); // still Jan 27 in Ithaca
  assert.equal(ithaca(new Date('2027-07-01T12:00:00Z'), 2, 15).toISOString(), '2027-07-03T19:00:00.000Z');
});
