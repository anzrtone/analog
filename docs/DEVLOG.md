# Dev log

Newest first. What was built, why it ended up the way it did, and what still hasn't been checked.
For the plain state of each part, see [STATUS.md](STATUS.md); for every judgement call, [DECISIONS.md](DECISIONS.md).

---

## 2026-12-18 · 0.8.0: past workouts by hand, and the web app

**History that started before the app goes in by hand.** Until now, the only ways to get old workouts in were a Strong or Hevy CSV or an Analog backup. Someone coming from a notebook, a notes app or nothing at all had no way in, and nothing could be put on a day after it had passed. There are now three ways, and all of them go through code that was already there.

**An empty day on the calendar logs a workout.** Any day up to today asks "Log a workout you did on this day?" and opens the editor that 0.6.0 built for finished workouts, on a new finished workout from 6 to 7 pm that day (`createPastWorkout`; on today, the hour up to now, never before midnight). The editor was already the right tool for this: add exercises, type the numbers, tick what you did. The one new rule is about leaving. A workout logged this way that you leave with nothing ticked is deleted (`leaveFreshWorkout`), so a stray tap leaves no empty workout in History. The check runs when the editor closes, but only once the editor is off the page stack, because opening the exercise library on top of it also closes it. Done on a blank one offers Discard. A day with several workouts now also offers "Log another". The calendar steps back ten years at least, not just to the oldest workout, and it shows on an empty History too, so a new user can start filling in the past at once.

**A workout's day can be changed.** The time sheet is now "Date and time", with a date field over From and To. `moveWorkout` moves the ticked sets by as much as the start moved, in the same transaction. Sets carry their own `completedAt`, and "last time", PR baselines and the charts all read it, so moving the workout alone would have left its sets on the old day.

**Many at once is typed, not tapped.** Import has a second tab, "Type them in", reached also from under the History calendar, Today's "Bring your history" and More. Each workout starts with a date line (an optional time or span, then a name), followed by one `Exercise: sets` line per exercise. A set is written `80x5`, `80x5x3` (three sets of that), `x8`, `60s` or `1:30`, `@8` for RPE, a `w`/`d`/`f` prefix for warm-up, drop or failure, and `kg` or `lb` to override the unit (`src/engine/import/text.ts`). It's read as you type, with a count and the lines it couldn't read. Then the result is an `ImportResult` like any CSV, so exercise matching, saved aliases, the one-transaction commit and the duplicate check all come for free. Importing the same text twice adds nothing the second time. Numeric dates must be year first. `3/4/2024` means different days in different countries, and guessing wrong would quietly put a workout on the wrong day. A pasted Strong or Hevy CSV in the box is read as a CSV.

**The web app.** Shipped between 0.7.0 and this release, and first in a numbered version here. The same build installs from the browser on iPhone, iPad and any computer, works offline, and has a rest timer that notifies where the platform lets it. The details are in STATUS under "Web app (PWA)".

**Checked:** typecheck, lint, the full test suite (495 tests): the text format piece by piece and whole (dates, time spans across midnight, every set form, warnings for skipped lines and future dates), a past workout's hours on an ordinary day and early on today, a move carrying its sets, and typed text imported twice. In the browser at phone width: an empty History showing the calendar, a past day logged, its date moved to the year before, a set entered and Done, a blank one left and gone, and three typed workouts (one in the future, one bad line) read, matched and imported into History. **Not checked:** Android and Windows, and the native date picker on iOS Safari. **Known gaps:** logging a workout before others doesn't recheck the PR stamps on the later ones (editing an old workout never did, and CSV imports record none). Sets added to a past workout are pre-filled from your latest session, not from before that day. The History list shows no year on its dates.

---

## 2026-11-12 · 0.7.0: undo Finish, the week's first day, recent sets that open

**Finish is not a flag, so undo is a snapshot.** Finishing deletes the sets you never ticked, writes PR stamps and rolls the program run forward (new loads, the next day, and at the end of a week the adaptive plan). Clearing `endedAt` would bring back none of that. Just before finishing, `snapshotBeforeFinish` keeps the unticked sets, the run's state and the volume landmarks (the end of a block rewrites them) in a device-only setting, `undoFinish`: never exported, never synced. `reopenFinished` puts them back in one transaction and drops the workout's PR stamps. Only the latest finish can be undone, and only while nothing newer exists: a later workout was planned from the state undoing restores, so once one is started or logged the button gives way to Edit. Pump, soreness and pain answers given on the summary stay, since removing someone's answers seemed worse than leaving them.

**The week's first day is one setting, and weeks are keyed by the date they start on.** `weekStart` (0 Sunday to 6 Saturday, Monday by default, synced like the other display preferences) now drives the History month grid, the streak, Stats weeks and Today's "this week". A week is keyed by its first date (`weekKey`), not an ISO number, so keys sort in time order for any start day. Program days (Monday-numbered) and the ISO weeks behind weekly muscle volume are deliberately left alone. They answer different questions from the calendar.

**Recent sets open their workout.** A set under an exercise's Recent sets opens the workout it was logged in, or the logger if that workout is still going.

**Checked:** typecheck, lint, the full test suite (473 tests), including a program day finished and reopened with its run restored byte for byte, an undo refused once a later workout exists, and the week maths for every start day. In the browser: a recent set opening its workout, the week-start rows, a Sunday- and Saturday-first calendar, and Finish followed by Reopen on the summary, which brought the unticked set back. **Not checked:** anything on Android, undo with two devices syncing (a second device that synced between the finish and the undo may see the restored sets come back after it had removed them), and the Windows app.

---

## 2026-11-05 · Security fixes after the audit

**The relay had no ceiling on what it could cost.** Anyone could store 20 MB under a random name, and each IPv6 address was its own rate limit. Rate limits only slow one network down, so the Worker now has a spending ledger, one Durable Object that every billable write asks first (`worker/budget.js`). The budgets fit inside R2's free allowance, and any missing piece refuses the request. Bodies stream straight to R2, so a chunked upload is refused rather than buffered. A scheduled walk deletes expired blobs, so expiry no longer rests on a dashboard rule.

**The Worker could not start in the real runtime.** Its named constants count as entrypoints there, and the tests never noticed because they imported it into Node. The constants moved to `worker/limits.js`, and `tests/worker-live.test.ts` now runs it in workerd.

**Nothing from outside the app is trusted any more.** Settings are checked as they load, so a bad value can no longer stop the app opening. Merges skip damaged rows and refuse times more than a day ahead. Losing a good part of the history in one sync needs a yes and leaves a backup first. Restoring beats old graves, so the next sync does not undo it. Shared links open on a preview and save nothing until told to.

**Desktop and phone now share one navigation list.** Sync could not be reached on desktop at all: the sidebar had its own list, and the only link was on the phone's More tab. The sidebar now shows the same seven items as the phone, with the rest on More for both (`features/navItems.ts`).

**A release can no longer ship debug-signed.** A missing secret used to produce a warning and a debuggable APK on the release page. A tag build now stops, and a second check inspects the finished APK. Actions are pinned to commit SHAs, and the third-party release action is gone, so only GitHub's own tools run with write access. Each file gets a build attestation, and the Gradle wrapper and `Cargo.lock` are enforced. The tag path can't run without a real tag, so its scripts were tested against fake tools and the next release is its first real run.

**Stopping sync can now delete the server copy.** The dialog offers it, and warns that a device still paired puts it back on its next sync. If the server can't delete, the code stays, so it can be tried again. Cloud-folder and file sync now say plainly that they aren't encrypted, since "no server at all" read as more private than the relay.

**Smaller limits.** Android cloud backup now needs on-device encryption, so a phone with no screen lock gets no cloud backup. Desktop's "Open folder" only opens a real sync folder. Android now has a Content Security Policy: the build copies Tauri's into the page, so there's one policy to maintain. It keeps `ipc:`, because desktop applies both and would otherwise lose IPC.

**Checked:** typecheck, lint, the full test suite with the Worker in workerd, attacks on the local relay (`tests/hostile-input.test.ts` keeps the client ones), and in the browser: the preview, a damaged program reaching the error boundary, and poisoned settings across a reload. Also the Worker on Cloudflare, including delete on the live relay, and the built Windows app with the page's policy and Tauri's both active: IPC works, and "Open folder" refuses a program, a system folder and a missing path. **Not checked:** anything on Android, including the new policy and backup rules, and the real "Stop and delete" press from an installed app. A few smaller hardening items are still open.

---

## 2026-10-30 · 0.5.0: the install count, the survey answers, the sync tour

**One Worker, three jobs.** `worker/index.js` now also takes `POST /survey` and `POST /install` (opt-in, anonymous, `{withdraw:true}` deletes) and serves `GET /stats` to the owner only. Records are R2 objects whose fields live in custom metadata, so `/stats` reads a thousand of them per list call instead of one `get` each. The payloads are validated field by field (ids, lengths, the platform list, the date shape), limited to 4 KB, and share the write rate limit. `/stats` is off (404) until the `ADMIN_TOKEN` secret exists, compares the token in constant time, and never returns an install id. `npm run stats` (`scripts/stats.mjs`, with `ANALOG_ADMIN_TOKEN`) prints it.

**Survey answers now arrive.** `SURVEY_URL` is the relay's `/survey`, so the send code that was tested against a fake server since 0.2.0 has somewhere real to go. It is still opt-in and off by default; the consent page previews the exact JSON.

**Install count.** Its own switch (`shareInstall`, `installSentAt`, both device-only and never in a backup), in the welcome consent page and in Settings. Separate from the survey so it works when every question was skipped; the random id is made only when either switch is first turned on. One record per install, sent once; turning it off after a send asks the server to delete it.

**Sync tour.** Six notes on the Sync page, one target (the always-present way-to-sync switch), the rest centred because the setup panels, Sync now and the code come and go. Auto-starts 600 ms after the first visit once the welcome flow is done (`toursSeen`), "Re-tour" replays it. The tour framework no longer builds the throwaway sample database for a tour that never shows History, Stats or a workout, and a tour that begins on the page it is about does not push a second copy of it.

**Checked:** typecheck, lint, 319 tests, including the app's own posts answered by the real Worker over a fake bucket and read back through `/stats`. **Not checked:** the deployed Worker (redeploy and set `ADMIN_TOKEN` first), the tour in a real window, two real devices syncing, the Rust folder commands, Android's `Documents/Analog`.

---

## 2026-10-30 · 0.4.0: sync, and nothing goes online unless you say so

**Device sync, opt-in and off by default** (`src/sync`, `worker/`, More, then Sync between devices). Each device keeps a complete copy and syncing merges snapshots; there is no primary device and no account. Three ways carry the same snapshot into one `mergeBackup`:

- **Pairing code:** 20 Crockford characters (100 bits), stretched with HKDF into a relay name, an AES-256-GCM key and a separate write token. The snapshot is gzipped and encrypted on the device; the relay (a Cloudflare Worker over R2, `worker/index.js`) stores only ciphertext and a hash of the token. Deployed at the address in `RELAY_URL`; its origin is in the desktop CSP.
- **Cloud folder:** each device writes only `analog-sync-<device>.json` into a folder Dropbox, OneDrive, Google Drive, iCloud or Syncthing already syncs, and reads the others'. Rust commands in `files.rs`; Android uses the fixed `Documents/Analog`.
- **File:** save a snapshot on one device and merge it on the other.

**The merge.** Every synced row has an `updatedAt`, stamped in Dexie hooks (`src/sync/stamp.ts`) and moved forward monotonically; deletes leave tombstones (schema v3, kept 180 days). The newer edit wins per row, a tombstone beats an older copy and loses to a newer edit, and merging the same data twice changes nothing. Applying remote data runs under `skipSyncStamping()` so a merge never re-stamps rows. Preferences move as one group (`SYNCED_PREFS`, `prefsUpdatedAt`).

**Left where it is:** unfinished workouts, the bundled library, progress photos and every device setting (volume, folders, the sync code itself). Ordinary backups keep their exact 0.1.0 shape; only sync snapshots carry tombstones. A row builder bug found on the way: `workoutRow`, `setRow` and `workoutExerciseRow` dropped `updatedAt`, so a restore lost it; they now keep it.

**Privacy wording.** "Offline", "no servers" and "never leaves your device" are gone from About, Welcome, the tour, the README and the store text. Analog is described as private by default: the update check, sync and the anonymous survey are the only things that can go online, and each starts off. The AGPL text is untouched.

**Themes and support.** Blueprint, Darkroom and Ledger join Carbon and Paper, with a preview picker in Settings. A Support me button (bundled icon, no request until pressed) sits in Settings and the dev log.

**Checked:** typecheck, lint and Vitest, including new merge, transport and Worker tests against a fake database, fake `fetch` and fake R2; `cargo check` on the shell; the Worker answers a live GET with 404 and the right headers. **Not checked:** two real devices syncing, the Rust folder commands in the window, Android's `Documents/Analog` on a phone, the anonymous install count (not built), and the six-step sync tour (not built).

---

## 2026-10-30 · 0.3.0: nothing under the buttons

**Layout on Android (the audit).** The app is edge-to-edge, and several things ignored the system bars:

- `Sheet` set `pb-2` and `safe-pb` together, both `padding-bottom`, so the inset lost and "New set type" and the hold timer sat under the nav buttons.
- The page's bottom padding was a fixed 76 px, shorter than the tab bar plus the nav inset, so the last row ("Open link") hid behind it.
- `Sheet` was `fixed` inside the page, so a transformed or scrolling ancestor could place it; on desktop the "why this target" sheet opened far below the window.

The fix: `--sat`/`--sab`/`--sal`/`--sar` in `index.css` take the larger of `env(safe-area-inset-*)` and Capacitor's injected `--safe-area-inset-*`; `Sheet` is portalled to `<body>`, pads by the real inset and caps its height with `dvh`; the sticky footer, dialogs, welcome card and tour note do the same. Not checked on a device.

**Navigation.** My Gyms and Exercises join the tab bar (seven tabs; 11 px labels fit at 360 px). The library opened as a picker carries params, so `isTab` treats it as a pushed page and keeps the tab bar hidden there.

**Phone plate calculator.** `PlateLoad` (the bar diagram and per-side line from the desktop margin) now sits under each barbell, EZ-bar, smith or dip-belt exercise for the next unticked set.

**Charts.** `LineChart` is scrubbable: hover or drag shows the nearest point, its date, and for estimated max the top set behind it. Horizontal drags only, so the page still scrolls.

**Warm-ups.** The default ramp is two sets (50% × 5, 75% × 2) and the empty-bar set is off. Light, Standard and Thorough (the old ramp with the bar) live in Settings; `warmupBar` is a new setting.

**Import.** Tapping a "new custom exercise" row asks whether to pick from the library or make your own; the form returns the new exercise to that row. Dialogs with three or more buttons stack.

**Library order.** Alphabetical, then by how many workouts an exercise was ticked in (`sessionCounts`), unless a search is typed.

**Also in this release:** a rest hint with an X (`hintsDismissed` setting), custom ring colours for set types and set-type creation in the program builder, and custom body measurements.

Typecheck, lint and Vitest pass. The sheet and tab-bar changes were checked at 360 px in the browser, not on a phone.

---

## 2026-10-30 · 0.2.0: the rebuild

Analog 0.1.0 was React Native and Expo: a 9.6 MB Hermes bundle, SQLite through three different drivers (native, sql.js in the browser, a file under Electron), and an Android build that needed EAS or a full local SDK just to try. 0.2.0 is the same logbook rebuilt on the stack Promodoro already ships with: **Vite, React 18, TypeScript, Tailwind, Dexie (IndexedDB), Capacitor 8 for Android and Tauri 2 for Windows**. One web app, two thin native shells.

**What carried over unchanged**

- **The engine.** `src/domain` from 0.1.0 is now `src/engine`, copied file for file with its 143 tests: set types, units, e1RM/RPE, plate maths, warm-ups, progression, adaptive volume and the meso report, imports, PRs, stats, timers, Wrapped. Not a line of logic was rewritten.
- **The data.** The Dexie schema mirrors 0.1.0's tables and column names, and the backup file is byte-for-byte the same format (`app: 'analog', format: 1`). A 0.1.0 backup restores as it is (`src/db/restore010.test.ts` restores one).
- **The design.** BRAND.md is followed as before; its §14 now describes CSS variables and the Tailwind palette instead of the React Native theme object. Paper and Carbon, the plate rings, the ruled rows, the stamps.
- **The screens.** Every screen in SPEC.md was ported: Today, the workout logger with its sheets and rest timer, the summary, programs and the builder, program links and QR, the meso report, History, Stats, share cards, the exercise library, gyms and plates, body, import, backup, settings, about, the dev log, the welcome questions and the guided tour.

**What's new or different**

- **A real Android app** (`android/`, Capacitor). The lock-screen rest countdown with −15 / +15 / Skip, the exact end-of-rest alarm with the bell and two pulses, the AMTAP stopwatch with Stop and the workout note are a small Java plugin (`RestTimerPlugin`) that follows 0.1.0's Kotlin module and Promodoro's timer plugin. Taps made while the app sleeps are queued and replayed on resume. `analog://program` links open the import screen.
- **A smaller Windows app** (`src-tauri/`, Tauri 2): NSIS and MSI installers and a portable .exe instead of Electron. Exports use the native Save dialog; the end of rest shows a desktop notification when Analog is behind other windows.
- **Automatic backups.** A copy of everything after each finished workout and once a day at launch, the last seven kept (`files/backups` on Android, which Android Auto Backup carries to a new phone; `Documents/Analog Backups` on Windows). Backup and export lists them so any one can be restored.
- **Speed with years of history.** Previous performance walks an index three sessions at a time instead of loading every set; the first History page and last time's numbers stay well under the 500 ms budget with 20,800 workouts and 416,000 sets (`src/db/perf.test.ts`).
- **Progress photos live in the database** (a `photoFiles` table) instead of the app's folder; they still stay out of backups.
- **Health Connect is left out** of 0.2.0 (STATUS, "Later").

**How it was checked:** typecheck, lint and Vitest on every phase; each screen walked in a headless Edge at 390 px and 1300 px in Paper and Carbon by `scripts/browse.mjs` with screenshots in `docs/screenshots/`; `npx cap sync android`. **Not checked here:** the Android build itself (no Android SDK on this machine; CI builds the APK) and the Windows installers (the shell was compiled and its first launch checked; the installers are left to CI). See STATUS.md.

---

## 2026-10-29 · In-app dev log and release check

A **Dev log** screen (`src/app/devlog.tsx`, linked from More, About and Settings) lists what changed in each release. The notes ship inside the app (`src/features/devlog/releases.ts`), so they read offline.

- **After an update** the first launch shows a "What's new in Analog X" dialog with the newest release's notes, then remembers the version in `lastSeenVersion`. A first install shows nothing, because the welcome flow covers that.
- **The screen** is a card saying which version you're on, with a **Check** button, then one ruled notebook page per release: red margin line, red version, date, a "you are here" pill on the installed one, a one-line summary, and New / Better / Fixed tags on each note.
- **Checking for a newer release only happens when asked.** The Check button asks once, right then. The daily check ("Check once a day") is off by default; when it's on, the app asks GitHub's `releases/latest` at most once a day. The request carries no cookies and no referrer, and it sends nothing about the user. A newer version gets one "Analog X is out" dialog and a card on the dev log with GitHub's notes and a link. A 404 means no releases yet. Any other failure saves nothing, so the next launch tries again.
- About now says the release list is the only thing Analog ever asks the internet for, and only with the check turned on.
- `lastSeenVersion`, `updateCheckedAt` and `latestRelease` belong to the device, so backups leave them out.

**To ship a release:** bump `expo.version` in `app.json`, add an entry at the top of `RELEASES` (a test fails until you do), set its `date`, then publish a GitHub release tagged `vX.Y.Z`.

**Checked:** 11 Jest tests (versions, what's new, once a day, nothing sent on its own while off, 404/failure, parsing, dates, backups). In the browser at 1300 px and phone width: the page, the toggle, and Check getting GitHub's real "no releases yet" answer. **Not checked:** the "is out" card and dialog against a real release (there isn't one yet), the dialog after a real update, and Android.

---

## 2026-10-29 · Welcome questions and guided tour

Replaces the old one-page `src/app/welcome.tsx` (units, effort scale, health note) with a short wizard and a spotlight tour of the real screens. Built from the onboarding prompt first written for Promodoro, adapted to a training log. Not committed yet.

**Principles kept from the prompt:** every page is skippable, nothing is needed to use the app, answers stay on the device, and sending anything is a separate opt-in that defaults to off. No streaks and no guilt.

### Where it lives

| File | What |
| --- | --- |
| `src/features/onboarding/logic.ts` | Modes, pages, answer options, starter programs, `completeOnboarding`. No React Native, so Jest runs it |
| `src/features/onboarding/survey.ts` | The payload builder, `syncSurvey`, `postJson`, the Settings sharing switch |
| `src/features/onboarding/store.ts` | Which wizard is open, launch check, finishing, the sync runner |
| `src/features/onboarding/Welcome.tsx` | The wizard UI (`OnboardingHost`, mounted in `src/app/_layout.tsx`) |
| `src/features/tour/script.ts` | The tour as data, plus the `{name}` / `{program}` / `{day}` fillers |
| `src/features/tour/store.ts` | The running tour: a module-level store for `useSyncExternalStore` |
| `src/features/tour/host.ts` | Connects the store to the app: navigation, sample database, making programs |
| `src/features/tour/targets.ts` | `tourTarget('id')` and how targets are found and measured |
| `src/features/tour/sample.ts` | Four weeks of sample training, built from today's date |
| `src/features/tour/TourOverlay.tsx` | The spotlight and the note |

### Welcome flow

Shown once settings have loaded, when `onboarded` is false or `onboardingVersion` is below `ONBOARDING_VERSION` (now 1).

| Mode | When | Pages |
| --- | --- | --- |
| `full` | nothing the user made yet | hello, name, uses, heard, setup, consent |
| `returning` | the app has workouts, programs, measurements, photos or custom exercises from before onboarding | name, uses, heard, consent |
| `survey` | "Retake the welcome questions" in Settings | uses, heard, consent |

"User data" doesn't count the bundled exercise library or the default gym (`hasUserData`).

**How anaLOG differs from the prompt**

- **Icons, not emoji.** BRAND §8 rules out emoji, so the value props and every chip use Lucide icons (`OptionIcon` → `ICONS`).
- **The setup page** is "units and effort": kg or lb, RIR or RPE, with a looping demo of the app's best idea: a set gets ticked, its ring closes, it beats last time so the PR stamp lands, and next time's weight arrives with its reason. The demo follows the unit and effort picked above it.
- **The health note moved in.** Finishing (or skipping) sets `disclaimerAccepted`, which the old welcome page used to set.
- **Starter content is programs.** anaLOG has no sample content to swap out, so finishing `full` mode on an empty app only *adds* a starter program per picked use (`USE_STARTER`), in one transaction. "Log my own workouts" adds nothing. "Something else" becomes an empty program named from the user's words, clipped to 24 characters.
- **Closing `returning` counts as done**, so people with data aren't asked again on every launch.
- **Last-page labels:** "Let's go" (full), "Save" (survey), "Done" (returning).
- **Backdrop:** paper for `full`, dimmed for the other two.
- **No welcome reward.** anaLOG has no achievements; finishing the tour only records it in `toursSeen`.

**Answer ids** (stable, they're what gets stored and, with consent, sent):

- uses: `strength | muscle | fitness | program | log | sport | comeback | other`
- heard: `friend | social | reddit | youtube | search | store | shared-page | other`

### Guided tour

Starts when `full` mode finishes without "Skip all". 22 steps in five chapters: Today, Workout, Programs, History, Stats.

- **Targets** come from `tourTarget('id')` spread on a View. In the browser and desktop it's a `data-tour` attribute, and the first match that's actually visible wins. Tab screens left behind stay mounted but `aria-hidden`, so those are ignored. On Android it's a ref measured with `measureInWindow`, keeping only rects inside the window.
- **The spotlight** is a rounded rectangle with 8px padding and a `0 0 0 9999px` shadow. The target is tracked every frame. A target not found within 1.5 s is skipped in the direction the user was going. Backing up past step 0 turns around.
- **Make steps** build a program and then name its first day. The suggestion comes from the first "uses" answer (`USE_SUGGESTION`: muscle → "Hypertrophy block" / "Push day"). A new program already has an empty "Day 1", so naming the day renames that one instead of adding a second. Back passes over make steps that are done, so nothing gets made twice.
- **Sample data:** the workout, History and Stats steps read from a throwaway database (`openScratchDatabase` / `showDatabase`). Writes still go to the user's own database, and the sample is discarded when the tour ends. The sample has 12 sessions over four weeks, a push/pull/legs split with warm-ups, top sets, back-offs, drops and AMRAPs, weights that creep up so later sessions set PRs, bodyweight entries, and a half-done workout for the workout steps. It's seeded from today's date, so the same day always gives the same sample.
- **Ordering bug we hit:** swapping the database before navigating made the screen being left re-read the other database and flash empty. The fix is to navigate first, then swap back to real data one tick later (`showSample` in `host.ts`).
- **Keys:** Esc ends the tour, ← and → step through it (off on make steps), and system Back ends it. Ending it goes to Today.

### Anonymous survey sync

Built and tested against a fake server, but **`SURVEY_URL` is null, so nothing is ever sent.** With no URL:

- the consent page says "All set." and explains that answers never leave the device, with no toggle;
- the "heard" hint says word of mouth is everything instead of "this helps a lot";
- `runSurveySync` returns straight away.

When a URL is set, the payload is `{ v:1, installId, uses, usesOther?, heardFrom, heardOther?, platform, appVersion, answeredOn }`. The date is the day only, and the payload never carries the name. Sync runs on every launch and is idempotent: it sends once, withdraws when sharing is turned off, and treats any failure as "retry next launch". A change made while a request is in flight gets its own pass afterwards. `installId` is created only when the user opts in, and backups leave it out (`src/db/backup.ts`). Turning the URL on also means updating the "no servers" lines in About and in the store listing.

### Tests

`onboarding.test.ts` (12) and `tour.test.ts` (8) cover:

- mode choice;
- starter programs per use and the "something else" program;
- nothing picked keeps the earlier answers;
- existing data left untouched;
- what gets stored when finishing, and no install id without opt-in;
- "Skip all" saving only `onboarded`;
- the payload never containing the name;
- send, withdraw and retry, and changed answers re-sent under the same id;
- backups without the install id;
- skipping steps that point at something never made, filling placeholders, and Back over finished make steps;
- turning around at the start and skipping unreachable targets;
- sample data shown only where it should be, then gone, with real data intact and writes going to the real database.

Also checked by hand in the browser at phone width and at 1300 px: every page, finishing, the whole tour, Esc, and retaking from Settings.

### Not checked yet

- **Android.** Targets are measured but not scrolled to there, and none of it has run on a phone.
- **A real survey endpoint.** There isn't one.

---

## Earlier

From the commit history, oldest first.

| Commit | What |
| --- | --- |
| `8159dd8` | Expo scaffold, brand tokens with the contrast fixes, core domain logic |
| `e8a3063` | Progression engine and adaptive mesocycle algorithm |
| `a5ca917` | Importers, exporters, program sharing, stats |
| `994246a` | Database schema, migrations, repositories |
| `a8cf2f7` | Exercise library seeded from free-exercise-db |
| `427d6a9` | Native Android module, sounds, icons |
| `860a2fa` | Workout and program services, design-system components, starter templates |
| `2495fca` | App shell, workout logger, history, exercise library |
| `bd968e5` | Programs, stats, share cards, settings, gyms, import, backup, kitchen sink |
| `f00cba0` | Web preview of the design system, lazy DB connection, font weights |
| `9a59185` | Docs, build config, permission cleanup |
| `996edd4` | Web build on sql.js, in-app dialogs, prefilled sets |
| `e6d5022` | Desktop layout: the open logbook |
| `83541d7` | Electron desktop shell with a smoke test |
| `3c08c7b` | Docs and scripts for the browser and Windows builds |
| `bb15c43` | `desktop:start` script |
| `e1a7b04` | Faster database queries, debounced desktop saves, tactile press animations |
