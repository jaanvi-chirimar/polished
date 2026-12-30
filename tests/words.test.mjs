// The word filter (lib/words.ts). No emulator needed. Run with: npm run test:logic
import assert from 'node:assert/strict';
import { test } from 'node:test';
import './app.mjs';

const { findBadWord } = await import('../lib/words.ts');
const { formFromProfile, validateProfile } = await import('../lib/profileForm.ts');
const inPublic = (text) => findBadWord([text], true);
const inChat = (text) => findBadWord([text], false);

test('normal nail talk is never stopped', () => {
  const fine = [
    'Spicy red cocktail nails, 10/10!!', 'Grape polish with a peacock feather', 'Classic French, Class of 2027', 'Assorted glass gems',
    'Therapist-level listener', 'Meet at Hancock St, apt 455', 'Dickson Hall, room 1', 'Scunthorpe', 'Ship it!', 'I’ll send you nude polish pics',
    'Saki', 'Retro 90s set', '', null, undefined,
  ];
  for (const text of fine) assert.equal(inPublic(text), null, text);
});

test('slurs and threats are stopped everywhere, however they’re spelled', () => {
  for (const [text, word] of [
    ['you FAGGOT', 'FAGGOT'], ['what a slut', 'slut'], ['r3tard.', 'r3tard'], ['sluuuuts', 'sluuuuts'], ['whöre', 'whöre'],
    ['just KYS!!', 'KYS'], ['Kill  yourself', 'kill yourself'], ['send nudes?', 'send nudes'],
  ]) {
    assert.equal(inChat(text), word);
    assert.equal(inPublic(text), word);
  }
});

test('swearing is fine in a chat but not on a profile or review', () => {
  for (const text of ['holy shit these are cute', 'sh!t', 'Fuck yes!']) {
    assert.equal(inChat(text), null, text);
    assert.ok(inPublic(text), text);
  }
  assert.equal(findBadWord(['Great set', null, 'total bullshit'], true), 'bullshit'); // any of the boxes
});

test('the profile form says which word to take out, next to the box it’s in', () => {
  const start = formFromProfile({ uid: 'tia', email: null, roles: ['user', 'nailTech'], profileCompleted: true, firstName: 'Dick', lastName: 'Lopez', location: 'Collegetown' });
  const errors = validateProfile({ ...start, bio: 'I do bitchin nails, no shit', tools: ['Gel'], latePolicy: 'Don’t be a bitch' });
  assert.equal(errors.services, 'Please take out “shit”');
  assert.equal(errors.policies, 'Please take out “bitch”');
  assert.equal(errors.firstName, undefined); // a real name
  assert.equal(errors.location, undefined);
});
