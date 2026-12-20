# Life OS for Android — native rebuild plan

Life OS is moving from a Capacitor shell (a WebView loading the live site) to a
real Android app written in Kotlin with Jetpack Compose. The website stays as
it is. Both talk to the same Supabase project, so a change on one shows up on
the other after a sync.

## What does not change

- **The database.** Same tables, same columns, same JSON payloads in
  `encrypted_data`. The native app reads and writes exactly what the web app
  does, so neither has to migrate anything.
- **The security boundary.** Data on Supabase is plaintext JSON protected by
  Supabase Auth and RLS (`auth.uid() = user_id`). The app uses the publishable
  key and the signed-in user's session, never the service-role key.
- **The sync rules.** Local-first, like `src/lib/data`: reads come from a local
  mirror, writes go to the mirror and a FIFO mutation queue, and the sync
  engine pushes the queue, then pulls rows newer than a per-table
  `updated_at` cursor. Un-pushed local rows are never overwritten by a pull.
  `user_id` is stamped on every upsert. Money moves that touch several rows
  (transfers, savings) commit in one local transaction.
- **The money rules.** `src/lib/money.ts` (what counts as spending, saving,
  investing), `src/lib/pots.ts` (pots as `pot:<id>` accounts, `move_savings`
  RPC with the same offline fallback) and `src/lib/categories.ts` are ported
  one-for-one, with JVM unit tests so the two stay in agreement.
- **The install.** Same application id (`com.elvisnkrumah.lifeos`) and the same
  release key from CI secrets, so the native APK installs over the Capacitor
  one as an update. Same Firebase project, so push keeps working.

## Stack

| Concern | Choice |
| --- | --- |
| Language / UI | Kotlin, Jetpack Compose, Material 3 |
| Navigation | Navigation Compose, type-safe routes, predictive back |
| Local mirror | Room (one `rows` table keyed `table:id`, plus `mutations`, `meta`) |
| Backend | supabase-kt (Auth, Postgrest, Storage) over Ktor/OkHttp |
| Background sync | WorkManager (periodic + on reconnect), plus on foreground |
| Preferences | DataStore |
| App lock | androidx.biometric (fingerprint, face or screen lock) |
| Push | Firebase Cloud Messaging, token stored in `fcm_tokens` |
| Reminders | AlarmManager / WorkManager local notifications |
| Widgets | Jetpack Glance |
| Fonts | Plus Jakarta Sans (UI), Lora (Scripture), bundled |
| DI | A small hand-written `AppGraph`; no framework |

Single Gradle module (`app`) to start, split by package:
`core/data`, `core/sync`, `core/auth`, `core/ui`, `feature/<module>`.

## Status

P0 and the first slices of P1–P3 compile, pass their unit tests, and ship
as a signed "Life OS Preview" APK from CI (`native-preview-<run>` releases).
Not yet tried on a phone.

## Phases

Each phase ends with a signed APK from CI that installs over the last one.
Nothing is removed from the web app at any point.

### P0 — Foundation
- [x] Gradle project in `native/`, version catalog, CI workflow `native-apk.yml`
      (builds a side-by-side "Life OS Preview" APK, `com.elvisnkrumah.lifeos.dev`)
- [x] Theme: the Morph palette (light, dark, follow system) and optional
      wallpaper colours (Material You); Plus Jakarta Sans
- [x] Sign-in (email + password, same Supabase Auth user)
- [x] Room mirror, repository, sync engine, WorkManager trigger
- [x] App shell: bottom bar Home · Wallet · Faith · Planner · More,
      edge-to-edge, predictive back, splash screen
- [x] App lock with biometrics; recents preview hidden
- [x] Settings (native list): theme, app lock, notifications, sync, account, about
- [x] Notification channel and permission prompt
- [x] FCM push into the same `fcm_tokens` table, Firebase set up by hand from
      google-services.json (no plugin), so a missing config means no push, not
      a crash. Works in the production build; the `.dev` preview isn't a
      registered Firebase app, so it may get no token
- [x] Local reminders: Daily Word 06:00, evening check-in 20:30, rescheduled
      after reboot; on/off in Settings

### P1 — Money core
- [x] Wallet: balances (MoMo, Bank, Cash, pots), transaction list, add income
      or expense with kind + category, delete (both legs of a transfer)
- [x] Transfers between accounts, with fee
- [x] Set balance (reconcile)
- [x] Pots: create, edit, archive; put in / take out via `move_savings`, with
      the same all-or-nothing local fallback offline; balances recovered from
      the ledger if a pot row is missing
- [x] Budgets (category or all spending, daily/weekly/monthly, pace warnings)
- [x] Recurring rules and the due queue (log with an editable amount, or skip).
      The native app never auto-posts; rules marked auto-post on the web are
      offered for confirmation instead, so the two can't both post one occurrence
- [x] Wallet search and filters
- [ ] Spending insights and charts

### P2 — Faith
- [x] Daily Word card (bundled passages, rotation by day of year)
- [x] Bible reader (bundled KJV + WEB), book picker, swipe between chapters
- [x] Chapter picker (chapters read shown), mark read from the reader, the
      five reading plans with today's chapters, translation switch
- [x] Today: Daily Word, reflection, one step, disciplines with a streak
- [x] Prayer list: add, prayed count, answered with testimony, reopen
- [ ] Stewardship (tithe tracking), choosing which disciplines to track

### P3 — Plan and reflect
- [x] Planner: a day's tasks, add, tick, swipe to delete, move between days
- [x] Goals: by horizon, weekly move, momentum, mark met / reopen;
      this week's moves pinned in the Planner
- [x] Board: a swipeable page per column, cards with priority, due date,
      time block, important/urgent; move column from the card
- [ ] Board views: schedule, Eisenhower matrix, week; time-block reminders
- [x] Journal: entries with mood, read, edit, delete

### P4 — The rest of money
- [x] Debts: owe / lent, repayments and top-ups that also log the cash and
      move the balance in one atomic write; settle, reopen, history
- [x] Investments: holdings by class, trade log with weighted-average cost,
      realised and unrealised return, cash side of a cedi trade recorded as
      `investment` / `investment_return`; live GSE and crypto prices and FX
      from the same public sources as the website
- [x] Earnings, Subscriptions
- [x] Weekly review: this week against last (spending, set aside, earned,
      tasks, journal), reflection saved to the journal. The AI coach waits for P5

### P5 — Online-only
- [x] Vault: documents (private Storage bucket, open with a one-hour link),
      passwords and notes encrypted on the phone with the same passphrase
      scheme as the web (tested against an entry WebCrypto wrote); key held in
      memory only and dropped when the app locks; no screenshots on that screen
- [x] Contacts (your contact details, the web's vault note)
- [x] Assistant: chat through `/api/ai/chat`, tools run on the phone against
      the local data, writes wait for a confirm tap. `/api/ai/chat` now also
      accepts `Authorization: Bearer <access token>` (getRequestUser); the app
      can only use it once that change is deployed to the live site
- [x] Weekly-review coach in the app; `/api/insights/*` accept the app's sign-in
- [ ] Spending insights and the money advisor screens in the app

### P6 — Android extras
- [x] Home-screen widgets (Glance): Daily Word, balances; redrawn when
      balances change; amounts can be hidden since widgets sit outside the lock
- [x] Quick Settings tile and launcher shortcuts (Add transaction, Move money,
      Daily Word), opening straight to the sheet behind the app lock
- [x] Backup to a file through the system file picker, in the website's
      export format; restore upserts as you, then syncs
- [x] Haptics on toggles and completed actions

### P7 — Cutover
Done: the native app is the Android app; the Capacitor shell is gone.

- [x] `native-apk.yml` can build the production APK (same package and key as
      the Capacitor app) — only by hand: Actions → "Build native Android app"
      → Run workflow → tick "release". It publishes `android-native-v<run>`
- [x] Merged into `main` (#7); the website accepts the app's Bearer sign-in
- [ ] Parity pass on the phone against the web app, module by module
- [x] Production APK (android-native-v13) built and installed over the old app
- [x] Retired `android/`, `capacitor/`, `capacitor.config.ts`, `android-apk.yml`,
      the Capacitor npm packages and the web code that only served the shell

## Known gaps and decisions

- **Deletes made on another device** are not seen by an incremental pull
  (rows are hard-deleted server-side). Same as the web today. The native
  engine re-checks ids with a full refresh of each table once a day.
- **More than 1000 rows.** PostgREST caps a response at 1000 rows; the web
  pull would silently stop there. The native pull pages through `updated_at`.
- **Local mirror at rest.** Room lives in app-private storage, protected by
  Android's file-based encryption. The web additionally encrypts IndexedDB
  with a device key; adding SQLCipher here is a hardening task, not done yet.
- **Supabase URL and publishable key** come from `LIFEOS_SUPABASE_URL` /
  `LIFEOS_SUPABASE_KEY` (CI secrets), falling back to `../.env` locally.
  Both are public by design; the service-role key never enters the app.

## Generated assets

- `app/src/main/assets/daily_words.json` is exported from
  `src/lib/faith/daily.ts` + `daily-more.ts` (535 passages). Re-export it when
  those change.
- `public/bible` is copied into the APK by the `copyBible` Gradle task on
  every build.

## Building

CI builds and signs it (`.github/workflows/native-apk.yml`). Locally:

```
cd native
./gradlew assembleDebug
```

Needs JDK 21 and the Android SDK (platform 36, build-tools 36.0.0).
