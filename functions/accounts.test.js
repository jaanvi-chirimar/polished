// Deleting and suspending accounts, with the real server code on the local emulators.
// Run with: npm run test:rules (from the project root)
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { deleteAccount, onReport, onSuspendedChange } from './accounts.js';

const NOW = Date.now();
const at = (h) => Timestamp.fromMillis(NOW + h * 3_600_000);
let app, db, auth, bucket;

before(() => {
  for (const name of ['FIRESTORE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST', 'FIREBASE_STORAGE_EMULATOR_HOST']) {
    assert.ok(process.env[name], `needs ${name}, so it can never touch real data`);
  }
  app = initializeApp({ projectId: 'demo-polished-accounts', storageBucket: 'demo-polished-accounts.appspot.com' });
  [db, auth, bucket] = [getFirestore(app), getAuth(app), getStorage(app).bucket()];
});

const booking = (changes) => ({ clientId: 'cleo', techId: 'tia', dateTime: at(100), createdAt: at(0), status: 'pending', note: 'My wrist is hurt', ...changes });
const seed = (docs) => Promise.all(Object.entries(docs).map(([path, data]) => db.doc(path).set(data)));
const read = async (path) => (await db.doc(path).get()).data();
const statuses = (...ids) => Promise.all(ids.map(async (id) => (await read(`appointments/${id}`)).status));
const files = async () => (await bucket.getFiles())[0].map((f) => f.name).sort();

beforeEach(async () => {
  for (const { id } of await db.listCollections()) await db.recursiveDelete(db.collection(id));
  await bucket.deleteFiles();
  await auth.deleteUsers((await auth.listUsers()).users.map((u) => u.uid));
  await Promise.all(['cleo', 'tia', 'bea'].map((uid) => auth.createUser({ uid, email: `${uid}@cornell.edu` })));
  await Promise.all(['portfolios/tia/a.jpg', 'inspo/tia/b.jpg', 'inspo/cleo/c.jpg', 'portfolios/tia2/d.jpg'].map((p) => bucket.file(p).save('x')));
  await seed({
    'users/cleo': { firstName: 'Cleo', roles: ['user'] },
    'users/tia': { firstName: 'Tia', roles: ['user', 'nailTech'] },
    'users/bea': { firstName: 'Bea', roles: ['user'] },
    'settings/cleo': { pushTokens: ['x'] },
    'settings/tia': { address: '1 Main St' },
    'applications/tia': { email: 'tia@cornell.edu', status: 'approved' },
    'appointments/asked': booking({ inspo: ['c.jpg'], altTimeRequest: 'Fridays' }),
    'appointments/held': booking({ status: 'countered', offer: { dateTime: at(90), duration: 90, message: 'I live alone', sentAt: at(0) } }),
    'busy/held': { techId: 'tia', start: at(90), end: at(91.5), heldAt: at(0) },
    'appointments/booked': booking({ status: 'confirmed', duration: 90 }),
    'busy/booked': { techId: 'tia', start: at(100), end: at(101.5) },
    'details/booked': { techId: 'tia', address: '1 Main St' },
    'appointments/past': booking({ status: 'confirmed', dateTime: at(-100), duration: 90 }),
    'details/past': { techId: 'tia', address: '1 Main St' },
    'appointments/beas': booking({ clientId: 'bea', techId: 'mia', status: 'confirmed' }),
    'reviews/past': { clientId: 'cleo', techId: 'tia', rating: 5 },
    'reviews/beas': { clientId: 'bea', techId: 'mia', rating: 5 },
    'threads/cleo_tia': { participantIds: ['cleo', 'tia'] },
    'threads/cleo_tia/messages/1': { text: 'hi', senderId: 'cleo' },
    'threads/bea_tia': { participantIds: ['bea', 'tia'] },
    'threads/bea_tia/messages/1': { text: 'mean', senderId: 'tia' },
    'reportedChats/bea_tia': { by: 'bea' },
    'reports/r': { by: 'bea', about: 'tia', reason: 'Harassment or hate' },
    'blocks/tia_bea': { by: 'tia', who: 'bea' },
    'blocks/bea_tia': { by: 'bea', who: 'tia' },
    'noShows/past_cleo': { by: 'cleo', who: 'tia' },
    'noShows/past_tia': { by: 'tia', who: 'cleo' },
  });
});

after(() => deleteApp(app));

test('an artist deletes their account: everything of theirs goes, other people’s things stay', async () => {
  await deleteAccount({ db, auth, bucket }, 'tia', NOW);

  await assert.rejects(auth.getUser('tia'), { code: 'auth/user-not-found' });
  const gone = ['users/tia', 'settings/tia', 'applications/tia', 'details/booked', 'details/past', 'busy/held', 'busy/booked', 'reviews/past',
    'threads/cleo_tia', 'threads/cleo_tia/messages/1', 'blocks/tia_bea', 'blocks/bea_tia', 'noShows/past_cleo'];
  for (const path of gone) assert.equal(await read(path), undefined, path);
  assert.deepEqual(await files(), ['inspo/cleo/c.jpg', 'portfolios/tia2/d.jpg']);

  assert.deepEqual(await statuses('asked', 'held', 'booked', 'past', 'beas'), ['declined', 'declined', 'cancelled', 'confirmed', 'confirmed']);
  assert.equal((await read('appointments/held')).offer.message, '');
  assert.equal((await read('appointments/past')).note, 'My wrist is hurt'); // the customer's own words

  const kept = ['users/cleo', 'settings/cleo', 'reviews/beas', 'reports/r', 'threads/bea_tia', 'threads/bea_tia/messages/1', 'noShows/past_tia'];
  for (const path of kept) assert.ok(await read(path), path);
  assert.ok(await auth.getUser('cleo'));
});

test('a customer deletes their account: their notes and photos leave the artist’s bookings too', async () => {
  await deleteAccount({ db, auth, bucket }, 'cleo', NOW);
  assert.deepEqual(await statuses('asked', 'held', 'booked', 'past'), ['cancelled', 'cancelled', 'cancelled', 'confirmed']);
  for (const id of ['asked', 'held', 'booked', 'past']) {
    const { note, inspo, altTimeRequest, closedBy } = await read(`appointments/${id}`);
    assert.deepEqual([note, inspo, altTimeRequest, closedBy], ['', undefined, undefined, id === 'past' ? undefined : 'client'], id);
  }
  assert.equal(await read('busy/booked'), undefined);
  assert.ok(await read('users/tia'));
  assert.ok(await read('details/past')); // the artist's own
  assert.deepEqual(await files(), ['inspo/tia/b.jpg', 'portfolios/tia/a.jpg', 'portfolios/tia2/d.jpg']);
});

test('if something fails partway, they can still sign in and try again', async () => {
  const broken = { deleteFiles: async () => { throw new Error('storage is down'); } };
  await assert.rejects(deleteAccount({ db, auth, bucket: broken }, 'tia', NOW), /storage is down/);
  assert.ok(await auth.getUser('tia'));
  assert.ok(await read('users/tia'));
  await deleteAccount({ db, auth, bucket }, 'tia', NOW);
  await assert.rejects(auth.getUser('tia'));
});

/** Saves the change, then does what the suspendedChanged trigger does. */
async function setSuspended(uid, on) {
  const ref = db.doc(`suspended/${uid}`);
  const before = (await ref.get()).data();
  await (on ? ref.set({ by: 'boss' }) : ref.delete());
  await onSuspendedChange(db, auth, uid, before, (await ref.get()).data(), NOW);
}

test('suspending signs an artist out, hides them and ends their bookings; undoing brings them back', async () => {
  await setSuspended('tia', true);
  assert.equal((await auth.getUser('tia')).disabled, true);
  assert.deepEqual((await read('users/tia')).roles, ['user']);
  assert.deepEqual(await statuses('asked', 'held', 'booked', 'past', 'beas'), ['declined', 'declined', 'cancelled', 'confirmed', 'confirmed']);
  assert.equal(await read('busy/booked'), undefined);

  await setSuspended('tia', false);
  assert.equal((await auth.getUser('tia')).disabled, false);
  assert.deepEqual((await read('users/tia')).roles, ['user', 'nailTech']);
});

test('undoing a customer’s suspension doesn’t make them an artist, and deleted accounts are fine', async () => {
  await setSuspended('cleo', true);
  await setSuspended('cleo', false);
  assert.deepEqual((await read('users/cleo')).roles, ['user']);
  await setSuspended('nobody', true);
  await setSuspended('nobody', false);
  assert.equal(await read('users/nobody'), undefined);
});

test('every admin is told about a report', async () => {
  const { createServer } = await import('node:http');
  const sent = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    sent.push(...JSON.parse(body));
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ data: JSON.parse(body).map(() => ({ status: 'ok' })) }));
  });
  await new Promise((resolve) => server.listen(0, resolve));
  process.env.EXPO_PUSH_URL = `http://127.0.0.1:${server.address().port}`;
  await seed({ 'admins/tia': {}, 'admins/bea': { name: 'Bea' }, 'settings/tia': { pushTokens: ['tia-phone'] }, 'settings/bea': { pushTokens: ['bea-phone'] } });
  await onReport(db, await read('reports/r'));
  server.close();
  assert.deepEqual(sent.map((m) => m.to).sort(), ['bea-phone', 'tia-phone']);
  assert.equal(sent[0].body, 'Harassment or hate');
});
