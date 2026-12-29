# Polished

A nail booking app for Cornell. Customers find nail techs and book appointments. Techs set their hours, prices and policies, then accept requests. Built with React Native (Expo) and Firebase.

See [CODEBASE.md](CODEBASE.md) for how the code is organized.

## Run it

1. Install Node, Xcode and CocoaPods.
2. Put `.env.local` and `GoogleService-Info.plist` in the repo root. They're git-ignored, so ask for them.
3. Run:
   ```bash
   npm install
   npm run ios
   ```

## Firebase setup

In the [Firebase console](https://console.firebase.google.com):

1. **Authentication → Sign-in method:** enable **Google**.
2. **Firestore Database:** create it. The app creates its own collections.
3. **Storage:** enable it for portfolio photos.
4. **Firestore → Rules:** paste in [firestore.rules](firestore.rules) and publish.
5. **Storage → Rules:** paste in [storage.rules](storage.rules) and publish.

Change the rules in these files first, never only in the console. `npm run test:rules` checks them on your computer without touching the live database (needs Java; tested with 21).
