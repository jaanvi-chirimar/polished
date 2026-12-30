// Firestore for the app code in tests: the real thing, plus a way to line two phones up.
/* eslint import/export: off -- runTransaction below replaces the real one on purpose */
import { runTransaction as run } from 'firebase/firestore';

export * from 'firebase/firestore';

let expected = 0;
let arrived = [];

/** The next `count` transactions wait for each other, so everyone has looked before anyone writes. */
export function lineUp(count) {
  expected = count;
  arrived = [];
}

export async function runTransaction(...args) {
  if (expected > 0) {
    expected--;
    await new Promise((resolve) => {
      arrived.push(resolve);
      if (expected === 0) arrived.forEach((go) => go());
    });
  }
  return run(...args);
}
