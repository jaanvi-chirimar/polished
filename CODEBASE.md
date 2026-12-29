# Polished: Codebase Guide

Polished connects Cornell nail techs with students who want their nails done. Customers browse techs and book appointments. Techs set their hours and prices, then accept or decline requests. Both sides can chat, and either person can add a confirmed booking to their phone's calendar.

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
| `app/_layout.tsx` | Auth guard: no user → `/auth`, unfinished profile → `/setup`, otherwise → tabs. |
| `contexts/AuthContext.tsx` | `useAuth()` → `user`, `userProfile`, `isTech`, `isCustomer`, `saveProfile`, `refreshProfile`. Also the main types. |
| `components/ProfileEditor.tsx` | The Profile tab: view mode, plus edit mode with collapsible sections. |
| `components/ui.tsx` | Shared building blocks: `Button`, `Chip`, `BackHeader`, `CenterMessage`, `Stars`, and common styles (`ui.card`, `ui.input`…). Use these before writing new styles. |
| `components/profile/` | Form pieces (hours, portfolio, pricing, location…) shared by setup and the Profile tab. |
| `lib/profileForm.ts` | The profile form's fields, required-field rules, and conversion to and from a saved profile. |
| `lib/appointments.ts` | Live appointment lists with the other person's name filled in. |
| `lib/techs.ts` | Loading a tech and reading their pricing tiers. |
| `lib/time.ts` | `"HH:MM"` helpers, Ithaca time, open slots, schedule summaries. |
| `lib/` (other) | `utils` (names, dates, chat thread IDs), `calendar` (Add to calendar), `portfolio` (photo upload). |
| `constants/theme.ts` | Colors, spacing, type. Use these instead of hard-coded values. |
| `constants/nailTechOptions.ts` | Every option list (locations, tools, designs, payment methods, tiers). |

`@/` means the repo root, so `@/lib/utils` is `lib/utils.ts`.

---

## Key ideas

- **Roles.** `users/{uid}.roles` holds `"user"` (customer), `"nailTech"`, or both. Screens change based on this. Tech-only users get a dashboard on Home instead of the tech list.
- **Save profiles with `saveProfile`.** `AuthContext` reads `users/{uid}` at sign-in, without a live listener. `saveProfile` writes and updates the app in one step, and fields set to `undefined` are removed. If something else writes to the doc, call `refreshProfile()`.
- **Lists are live.** Appointments, techs, threads and messages use `onSnapshot`, and each effect returns its unsubscribe function.
- **Availability → slots.** A tech's schedule is `{ Monday: [{ start: "14:00", end: "18:00" }] }`. The booking screen offers a start time every 30 minutes, as long as a full appointment (`APPOINTMENT_MINUTES`, 90) fits.
- **Times are always Ithaca time**, even if the phone is in another time zone. Use `ithacaTime` and `ithacaDay` from `lib/time.ts` for bookings, never the phone's local date.
- **Chat thread IDs** are the two user IDs sorted and joined with `_`, so both people always open the same thread.
- **New users pick their role in `/setup`**, not on the sign-in screen.
- **Add to calendar.** Confirmed bookings have an "Add to calendar" button. It opens the iPhone's own New Event screen (`expo-calendar`) with the booking filled in. iOS 17 and later need no calendar permission for this, and sign-in only asks for name and email. Once they save the event, `techCalendarEventId` / `clientCalendarEventId` is set to `"added"` and the button becomes "In your calendar".

---

## Data (Firestore)

| Collection | Main fields |
|---|---|
| `users/{uid}` | `roles`, `firstName`, `lastName`, `location`, `profileCompleted`, `nailTechProfile` { bio, tools, designs, portfolio, availabilities.schedule, pricing, removalAddOn, paymentMethods, maxAppointmentsPerWeek, policies } |
| `appointments/{id}` | `clientId`, `techId`, `dateTime`, `status` (pending / confirmed / declined), `appointmentType`, `pricingTier`, `tierName`, `tierPrice`, `addOns`, `removalPrice`, `note`, `altTimeRequest`, `techCalendarEventId` / `clientCalendarEventId` (set once that person saves the event) |
| `reviews/{appointmentId}` | `techId`, `clientId`, `appointmentId`, `rating` 1–5, `comment` |
| `threads/{a_b}` + `/messages` | `participantIds`, `lastMessage`, `lastMessageAt` · messages: `text`, `senderId`, `createdAt` |
| `applications/{uid}` | `uid`, bio, location, tools, designs, `whyApply`, `status` |

Portfolio photos go in Storage at `portfolios/{uid}/…`. The first photo is the cover.

**Who can see and change what** is set in `firestore.rules` and `storage.rules`, and tested in `tests/rules.test.mjs` (`npm run test:rules`). New fields and collections must be added there too, or saving them fails. Any Cornell user can read `users` docs, so never put anything private in one.

---

## Known gaps

- **Double-booking is possible.** Slots don't check existing appointments.
- The weekly limit is only checked when the tech accepts, and they can go over it. Customers aren't told a week is full.
- The rules don't check that a booking's saved price matches the tech's.
- Customers can't cancel. Calendar events aren't updated if a booking changes later.
- Anyone can pick "Nail Tech" at sign-up, so `/apply` can be skipped. Nothing in the app approves applications.

---

## How do I…

- **Add a screen:** create `app/name.tsx` and go to it with `router.push('/name')`.
- **Add an option** (location, tool, payment…): edit `constants/nailTechOptions.ts`.
- **Add a tech profile field:** add it to `NailTechProfile` (`AuthContext.tsx`) and to `ProfileForm`, `formFromProfile` and `profileFromForm` (`lib/profileForm.ts`). Add an input in `components/profile/`, place it in `setup.tsx` and `ProfileEditor.tsx`, and show it in `tech/[id].tsx`.
- **Test with a non-Cornell account:** add the email to `DEMO_EMAILS` in `app/auth.tsx`, and to `allowed()` in both rules files.
- **Make someone a tech by hand:** in the Firebase console, add `"nailTech"` to their `roles`.
