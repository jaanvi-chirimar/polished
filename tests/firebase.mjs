// Stands in for firebase/config.ts in tests. `signInAs` switches whose phone the app code is running on.
export let db;
export function signInAs(context) {
  db = context.firestore();
}
