# Polished: Codebase Guide

Polished connects Cornell nail techs with students who want their nails done. Customers browse techs and ask for a time. Techs set their hours and prices, then accept, say no, or suggest a change. Both sides can chat, get notifications, and add a confirmed booking to their phone's calendar.

![How Polished fits together](docs/architecture.svg)

---

## Running it

1. Put `.env.local` (7 `EXPO_PUBLIC_*` keys) and `GoogleService-Info.plist` in the repo root. Both are git-ignored.
2. `npm install`
3. `npm run ios`. Google sign-in needs a development build, so Expo Go won't work. If you've pulled changes to `app.json` or packages, run `npx expo prebuild --clean` first.

`npm start` starts Metro only. `npx expo start --web` runs in the browser, but Google sign-in may not work there.

---

## Where things live

| Path | What it does |
|---|---|
| `app/` | Every file is a screen (Expo Router). `[id]` = URL parameter, `(tabs)` = tab bar group. |
| `app/_layout.tsx` | Auth guard: no user → `/auth`, unfinished profile → `/setup`, otherwise → tabs (or `/apply`, for new users who do nails). |
| `app/apply.tsx`, `app/admin.tsx`, `app/artist-setup.tsx` | Becoming an artist: apply, an admin reviews, then the artist adds services, hours and prices. |
| `app/book/[id].tsx` | Sending a request to an artist. |
| `app/booking/[id].tsx` | One booking: where it stands, the address, and every button (say yes, cancel, review…). Notifications open this. |
| `app/respond/[id].tsx` | The artist accepting a request or suggesting a change. |
| `app/report.tsx`, `app/reports.tsx` | Reporting someone, and where admins read reports, see no-shows, delete reviews and suspend people. |
| `app/account.tsx` | Who you blocked, help and terms, and deleting your account. Opened from Profile. |
| `contexts/AuthContext.tsx` | `useAuth()` → `user`, `userProfile`, `isTech`, `isCustomer`, `isAdmin`, `saveProfile`, `refreshProfile`. Also the main types. |
| `components/ProfileEditor.tsx` | The Profile tab: view mode, plus edit mode with collapsible sections. |
| `components/SetupWizard.tsx` | The step-by-step form behind `/setup` (new users) and `/artist-setup` (approved artists). |
| `components/ApplicationCard.tsx` | Shows where your application stands, on Home and Profile. |
| `components/ui.tsx` | Shared building blocks: `Screen` (a page with a back arrow and title), `Button`, `Input`, `Chip`, `ChipGroup` (pick one), `CheckRow`, `Toggle`, `CenterMessage`, `Stars`, and common styles (`ui.card`, `ui.label`…). Use these before writing new ones. A change here changes every screen. |
| `components/home/` | The pieces of Home: the artist's dashboard, the artist cards, and the status cards. |
| `components/FormScroll.tsx` | The scrolling part of any screen you type in. Keeps the box you're typing in above the keyboard. Use it instead of `ScrollView` on forms. |
| `components/PhotoEditor.tsx`, `components/PhotoRow.tsx` | Adding and removing photos (portfolio, application, inspo), and showing them with tap for full screen. |
| `components/SafetyMenu.tsx` | The "•••" on an artist page, chat or booking: report or block. |
| `components/profile/` | Form pieces (hours, days off, pricing, location…) shared by setup and the Profile tab. |
| `lib/profileForm.ts` | The profile form's fields, required-field rules, and conversion to and from a saved profile. |
| `lib/booking.ts` | The rules of a booking, with no Firebase: deadlines, overlaps, open times. |
| `lib/appointments.ts` | Reading bookings, and every step one can take. All booking writes go through here. |
| `lib/bookingText.ts` | How each status reads to the customer and to the artist. |
| `lib/notifications.ts` | Asking for permission, saving this phone, and opening the right screen from a tap. |
| `lib/safety.ts` | Blocking, reports, no-shows and suspending. |
| `lib/words.ts`, `lib/checkWords.ts` | The bad-word list, and the alert when something matches. |
| `lib/applications.ts` | Sending, reading and reviewing artist applications. |
| `lib/techs.ts` | Loading artists and reading their prices. |
| `lib/chat.ts`, `lib/reviews.ts` | Reading and sending messages, and reading, writing and deleting reviews. |
| `lib/review.ts`, `components/ReviewerSignIn.tsx` | The username and password sign-in for Apple's reviewers. `functions/review.js` is the server half. |
| `lib/time.ts` | `"HH:MM"` helpers, Ithaca time, start times in a schedule. |
| `lib/` (other) | `utils` (names, dates), `showError` (the "That didn't work" alert), `useUserName`, `useBlocks` and `useNow` (values that keep a screen up to date), `calendar` (Add to calendar), `portfolio` (photo upload), `pages` (opens the web pages in `site/`). |
| `site/` | The public help, terms and privacy pages. Plain HTML, on Firebase Hosting. |
| `functions/` | Runs on Firebase's servers, not in the app. `messages.js` is what notifications say, `jobs.js` is what happens, `accounts.js` deletes and suspends accounts, `index.js` is when. |
| `constants/theme.ts` | Colors, spacing, type. Use these instead of hard-coded values. |
| `constants/nailTechOptions.ts` | Every option list (locations, tools, designs, services, payment methods, tiers). |

`@/` means the repo root, so `@/lib/utils` is `lib/utils.ts`.

---

## Key ideas

- **Roles.** `users/{uid}.roles` holds `"user"` (customer), `"nailTech"`, or both. Screens change based on this. Tech-only users get a dashboard on Home instead of the tech list.
- **Save profiles with `saveProfile`.** `AuthContext` reads `users/{uid}` at sign-in, without a live listener. `saveProfile` writes and updates the app in one step, and fields set to `undefined` are removed. If something else writes to the doc, call `refreshProfile()`.
- **Lists are live.** Appointments, techs, threads and messages use `onSnapshot`, and each effect returns its unsubscribe function.
- **Availability → slots.** A tech's schedule is `{ Monday: [{ start: "14:00", end: "18:00" }] }`. The booking screen offers a start time every 30 minutes, as long as the artist's usual appointment (`appointmentMinutes`, or 90 if they haven't picked one) fits and doesn't run into their `busy` times. Days inside `daysOff` have no times, and neither does anything while `paused` is on. Hours that overlap can't be saved.
- **Two ways to price.** Artists use tiers they can rename, or one starting price (`usePricingTiers: false` and `startingPrice`). With a starting price a booking has no exact total, so it reads "From $40" until the artist suggests one. Removal is its own service, or an add-on to another one, always at the artist's `removalAddOn` price.
- **Inspo photos are private.** They're in Storage at `inspo/{uid}/…`, which only that person can open directly. The booking holds their links (5 at most), and that's how the artist sees them.
- **Times are always Ithaca time**, even if the phone is in another time zone. Use `ithacaTime` and `ithacaDay` from `lib/time.ts` for bookings, never the phone's local date.
- **A booking's steps.** `pending` → `confirmed`, or `pending` → `countered` (the artist suggested a change) → `confirmed`. It can end as `declined`, `cancelled` or `expired`. Requests run out after 48 hours and suggestions after 24, or at the appointment if that's sooner. The app works that out itself with `currentStatus()`, so an old request can still say `pending` in the database.
- **No double bookings.** Asking doesn't block a time. Accepting does, and it writes the booking and its `busy` time together or not at all. A suggested change holds its time with `heldAt`. The rules refuse a confirmed booking without a matching `busy` time. `bookingChanges` in the artist's `settings` catches two phones accepting at the same moment.
- **The address is only visible once it's confirmed.** It's in `details/{id}`, not on the booking or the profile, and goes away if they cancel.
- **Notifications come from `functions/`.** A booking's status changing is what sends one, so the app never sends them itself. Booking works without it. Only notifications, reminders, and telling others when a customer accepts a suggested change need it.
- **Chat thread IDs** are the two user IDs sorted and joined with `_`, so both people always open the same thread.
- **Becoming an artist needs approval.** Everyone starts as a customer in `/setup`. People who do nails apply in `/apply` (3+ photos and a short description). An admin approves or declines in `/admin`, and a decline includes a reason so they can fix it and send it again. Once approved, finishing `/artist-setup` adds the `"nailTech"` role, which puts them in the artist list. The rules refuse that role without an approved application. Artists from before this keep theirs.
- **Blocking works both ways.** A block is a private doc at `blocks/{by_who}`. The rules check it on every message and booking request, whoever made it. It also ends anything open or upcoming between the two people. The other person only sees "You can't message them".
- **Reports go to the admins.** Admins can only read a chat if someone in it reported it, and only see a booking if someone in it reported it or marked a no-show. They never see its address in the app. An admin can't close a report about themselves.
- **No-shows are private.** Either person can mark one after a confirmed booking starts. Only they and the admins see it.
- **Suspending.** `suspended/{uid}` makes the rules refuse anything they send. `functions/` then disables their sign-in, takes artists off the list and ends their bookings. An open app can stay signed in for up to an hour, but nothing it sends goes through.
- **Deleting an account needs `functions/`,** because it touches other people's bookings and chats. Past bookings stay for the other person without the name, notes, photos or address. Reports stay, and so do chats someone reported.
- **The word filter runs in the app.** `findBadWord` stops slurs and threats everywhere, and swearing on anything public. Reports aren't filtered, so people can quote what was said. Someone with a changed app could get around it, which is what reporting is for.
- **Apple's reviewers get their own world.** They can't have a Cornell account, so `functions/review.js` signs them in as `reviewer` and makes sample people, bookings and chats, starting over at each sign-in. The sample artist accepts every request. The rules only let `reviewer` see and reach people marked `sample`, and stop everyone else from reaching those. What to tell Apple is in `docs/APPLE-REVIEW.md`.
- **Unsaved photos are cleaned up.** Photos upload as soon as they're picked. `useUploadCleanup` deletes them if the form closes without saving, so call the function it returns *before* saving, not after.
- **Add to calendar.** Confirmed bookings have an "Add to calendar" button. It opens the iPhone's own New Event screen (`expo-calendar`) with the booking filled in. iOS 17 and later need no calendar permission for this, and sign-in only asks for name and email. Once they save the event, `techCalendarEventId` / `clientCalendarEventId` is set to `"added"` and the button becomes "In your calendar".

---

## Data (Firestore)

| Collection | Main fields |
|---|---|
| `users/{uid}` | `roles`, `firstName`, `lastName`, `location`, `profileCompleted`, `nailTechProfile` { bio, tools, designs, portfolio, availabilities { schedule, appointmentMinutes, daysOff, paused }, usePricingTiers, pricingTiers, startingPrice, removalAddOn, paymentMethods, maxAppointmentsPerWeek, policies }, `sample` (only on the made-up people for Apple's reviewers) |
| `appointments/{id}` | `clientId`, `techId`, `dateTime`, `createdAt`, `status`, `duration` (minutes, once confirmed), `offer` (the suggested change), `price` (the total, if it came from one), `closedBy`, `closeReason`, `reminded`, `appointmentType`, `pricingTier`, `tierName`, `tierPrice`, `startingPrice`, `addOns`, `removalPrice`, `note`, `inspo` (photo links), `altTimeRequest`, `techCalendarEventId` / `clientCalendarEventId` (set once that person saves the event) |
| `busy/{appointmentId}` | `techId`, `start`, `end`, `heldAt`. Any Cornell user can read it, so never put a name in it. |
| `details/{appointmentId}` | `techId`, `address`, `payment` |
| `settings/{uid}` | Private to that person: `address` and `payment` they typed last, `pushTokens`, `bookingChanges` |
| `reviews/{appointmentId}` | `techId`, `clientId`, `appointmentId`, `rating` 1–5, `comment` |
| `threads/{a_b}` + `/messages` | `participantIds`, `lastMessage`, `lastMessageAt` · messages: `text`, `senderId`, `createdAt` |
| `applications/{uid}` | `uid`, `name`, `email`, `bio`, `photos`, `instagramHandle`, `status` (pending / approved / declined), `declineReason`, `createdAt`, `reviewedBy`, `reviewedAt`. Only that person and admins can read it. |
| `blocks/{by_who}` | `by`, `who`. Only the blocker can read it. |
| `reports/{id}` | `by`, `about`, `from` (profile / chat / booking / review), `refId`, `reason`, `details`, `status` (open / done). Only admins can read it. |
| `reportedChats/{a_b}` | `by`. Lets admins read that chat. |
| `reportedBookings/{appointmentId}` | `by`. Lets admins see that booking. A no-show does the same. |
| `noShows/{appointmentId_by}` | `appointmentId`, `by`, `who` |
| `suspended/{uid}` | `by`, `wasArtist` (so undoing it puts them back on the list) |
| `admins/{uid}` | Empty doc. Having one makes you an admin. Only added in the Firebase console. |

Portfolio photos go in Storage at `portfolios/{uid}/…`. The first photo is the cover. Inspo photos go in `inspo/{uid}/…`.

**Who can see and change what** is set in `firestore.rules` and `storage.rules`, and tested in `tests/rules.test.mjs`. New fields and collections must be added there too, or saving them fails. Any Cornell user can read `users` docs, so never put anything private in one.

---

## Known gaps

- The weekly limit is only checked when the tech accepts, and they can go over it. Customers aren't told a week is full.
- Calendar events aren't updated if a booking is cancelled later.
- Bookings accepted before `busy` times existed don't block anything.
- The help, terms and privacy links in the app don't open until `site/` is published.
- No notifications until Expo has an Apple push key (`npx eas-cli@latest credentials --platform ios`). The Expo project is already linked in `app.json`.

---

## How do I…

- **Add a screen:** create `app/name.tsx` and go to it with `router.push('/name')`.
- **Load or save data on a screen:** call a function in `lib/`, or add one there. Screens don't talk to Firestore themselves (only sign-in and the profile in `AuthContext` do).
- **Add an option** (location, tool, payment…): edit `constants/nailTechOptions.ts`.
- **Add a tech profile field:** add it to `NailTechProfile` (`AuthContext.tsx`) and to `ProfileForm`, `formFromProfile` and `profileFromForm` (`lib/profileForm.ts`). Add an input in `components/profile/`, place it in `SetupWizard.tsx` and `ProfileEditor.tsx`, and show it in `tech/[id].tsx`.
- **Test with a non-Cornell account:** add the email to `DEMO_EMAILS` in `app/auth.tsx`, and to `allowed()` in both rules files.
- **Run the tests:** `npm test`. `tests/booking.test.mjs` checks deadlines and open times, and `tests/words.test.mjs` the word filter. The rest run on local emulators (needs Java): who can do what (`rules.test.mjs`), the app's real booking code as different people (`booking-flow.test.mjs`), blocking, reports and no-shows (`safety.test.mjs`), notifications (`functions/jobs.test.js`), deleting and suspending accounts (`functions/accounts.test.js`), and the login for Apple's reviewers (`functions/review.test.js`). None of them touch real data.
- **Publish `site/`:** `npx firebase-tools deploy --only hosting --project <project id>`. If the app starts collecting or sharing something new, update `site/privacy.html` too.
- **Deploy `functions/`:** `cd functions && npm install`, then from the project folder `npx firebase-tools@latest deploy --only functions --project <project id>`. If it asks how long to keep container images, 1 day is fine and keeps storage free.
- **Set the App Review password:** `npx firebase-tools@latest functions:secrets:set REVIEW_PASSWORD --project <project id>`, before deploying `functions/` the first time. Use 16 or more random characters, or it won't work. To change it, run it again and deploy again. The function also needs permission to sign people in: in Google Cloud, under IAM & Admin → Service Accounts, open the "Compute Engine default service account", and on its Permissions tab give that same account the "Service Account Token Creator" role. Do it on that one account, not the whole project.
- **Make someone an admin:** in the Firebase console, add a doc to `admins` whose ID is their user ID (Authentication → Users). They need to reopen the app.
- **Make someone a tech by hand:** in the Firebase console, add `"nailTech"` to their `roles`.
