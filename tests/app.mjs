// Lets tests run the app's own lib/ files in Node: finds "@/…" imports, and points Firebase at the emulator.
import { registerHooks } from 'node:module';

const root = new URL('../', import.meta.url).href;

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@/firebase/config') return next(new URL('firebase.mjs', import.meta.url).href, context);
    if (specifier === 'firebase/firestore' && context.parentURL?.startsWith(`${root}lib/`)) {
      return next(new URL('firestore.mjs', import.meta.url).href, context);
    }
    if (specifier.startsWith('@/')) return next(`${root}${specifier.slice(2)}.ts`, context);
    return next(specifier, context);
  },
});
