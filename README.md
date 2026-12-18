# Analog

**The training log you own.** A free, open-source, private workout tracker that looks like a paper lifting logbook. Android, Windows, and a web app for iPhone, iPad and any browser. No account, no ads, no tracking, nothing paywalled. Your data lives on your device, and nothing leaves it unless you opt in.

- Adaptive volume: mesocycles that change weekly sets per muscle from your pump, joint, workload and recovery feedback, with the reason for every change shown.
- A progression engine that explains itself: linear, double, triple, RIR-based, % of training max, top set + back-offs, time progression for holds, scheduled and reactive deloads.
- 21 set types including AMRAP and AMTAP (time to failure), supersets, tri-sets, giant sets and circuits.
- Unlimited programs and exercises. 876 built-in exercises from free-exercise-db.
- A rest timer on the lock screen with −15 / +15 / Skip, and a bell that rings on time with the screen off.
- Share cards, program links and QR codes. Strong and Hevy import. JSON and CSV export. Automatic daily backups.

The product spec and design language live in [docs/SPEC.md](docs/SPEC.md) and [docs/BRAND.md](docs/BRAND.md). They are the source of truth. What changed in 0.8.0 and why: [docs/DEVLOG.md](docs/DEVLOG.md) and [docs/DECISIONS.md](docs/DECISIONS.md).

## Status

See [docs/STATUS.md](docs/STATUS.md) for what is tested, what isn't, and what's left. Short version: the engine, database and flows are covered by Vitest; every screen has been walked in a browser at phone and desktop widths in both themes; the Android project syncs and the Windows shell compiles. The APK and the Windows installers are built by CI.

## Stack

Vite, React 18, TypeScript, Tailwind CSS, Dexie (IndexedDB), Vitest. Android through Capacitor 8, Windows through Tauri 2, everything else as an installable PWA. One web app in `src/`, two thin native shells in `android/` and `src-tauri/`, and a service worker in `pwa/sw.js`. Each shell implements `src/platform/types.ts`; the web one is `src/platform/web.ts`.

## Run it

You need Node 20+ (22 in CI).

```bash
npm install
npm run dev
```

The app opens at http://localhost:1420. It runs fully in the browser: the data lives in the browser's IndexedDB, and wide windows get the desktop layout. Development builds add the admin console and the kitchen sink under More.

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

## Web app (iPhone, iPad, any browser)

The same build runs as an installable, offline web app.

```bash
npm run build
npm run preview
```

`npm run preview` serves `dist/` at http://localhost:4173 with the service worker on (the dev server leaves it off). To publish it, put `dist/` on any static HTTPS host: `.github/workflows/pages.yml` deploys it to GitHub Pages on every push to `main` (turn it on once under Settings → Pages → Source: GitHub Actions). All paths are relative, so it works from a sub-path such as `https://<owner>.github.io/<repo>/`.

To install it: on iPhone or iPad, open it in Safari, then Share → Add to Home Screen. On Android, Chrome offers Install app. On a computer, Chrome and Edge show an install button in the address bar.

What the web app does, compared with the native apps:

| | Web app |
| --- | --- |
| Logging, programs, history, stats, imports, share cards, backups, sync | Everything, offline. The data lives in the browser's IndexedDB |
| Rest timer | In the app as everywhere. With notifications allowed and the app in the background, the countdown shows as a notification with −15 / +15 / Skip (Android, desktop), and "Rest over" alerts you on time. iOS pauses web apps in the background, so on iPhone the rest ends in the app (bar and bell) when you come back, and the buttons aren't shown (iOS doesn't support them) |
| Keep the screen on | Screen Wake Lock (iOS 16.4+, Chrome, Edge) |
| Haptics | Vibration on Android; none on iOS (Safari has no API) |
| Exports and share cards | The share sheet on phones and tablets; a Save dialog or a download on computers |
| Automatic backups | Kept in the browser's own storage (the last seven). Clearing the site's data removes them with the database, so export now and then or turn on sync |
| Sync | Pairing code and sync file everywhere; a cloud folder in Chrome and Edge on a computer (File System Access) |
| Program links and QR codes | A shared link is `…/#d=…` on the web app's own address, so any phone camera opens it |
| Updates | Automatic: a new version downloads in the background and switches in the next time the app is in the background |

The pairing-code sync talks to the relay Worker, which only accepts origins it knows. `https://analog-app.github.io` and `https://anzrtone.github.io` are built in; for any other host, add it to `WEB_ORIGINS` in `worker/wrangler.toml` and redeploy the Worker.

## Android

You need JDK 21 and the Android SDK (Android Studio's SDK Manager: Platform 36 and the build tools; set `ANDROID_HOME`).

```bash
npm run build
npx cap sync android
cd android && ./gradlew assembleDebug
```

The APK lands in `android/app/build/outputs/apk/debug/`. `npm run android:open` opens the project in Android Studio.

A release APK needs your own signing key: put `storeFile`, `storePassword`, `keyAlias` and `keyPassword` in `android/keystore.properties` (never committed), or set `ANALOG_KEYSTORE`, `ANALOG_KEYSTORE_PASSWORD`, `ANALOG_KEY_ALIAS` and `ANALOG_KEY_PASSWORD`, then `./gradlew assembleRelease`. `ANALOG_VERSION_NAME` and `ANALOG_VERSION_CODE` set the version (CI fills them in from package.json and the run number).

The launcher icons and splash are drawn from `assets/*.png` by `scripts/android-res.ps1`.

## Windows

You need Rust (stable) and the WebView2 runtime (built into Windows 10 and 11).

```bash
npm run desktop:dev
npm run desktop:build
```

`desktop:build` makes the NSIS installer and the .msi under `src-tauri/target/release/bundle/`, and `src-tauri/target/release/analog.exe` runs as a portable app. Automatic backups go to `Documents\Analog Backups`. The .exe is unsigned, so SmartScreen warns on first run (*More info → Run anyway*).

If drive C: is short on space, point the temporary folders at another drive first (PowerShell):

```powershell
$env:TEMP="D:\tmp"; $env:TMP="D:\tmp"; $env:npm_config_cache="D:\tmp\npm"
```

## Release

CI (`.github/workflows/build.yml`) runs typecheck, lint, tests and the web build on every push and pull request, then builds the Windows installers and the APK. To publish a release:

1. Bump the version in `package.json`, `src-tauri/Cargo.toml` and `android/app/build.gradle`, then run `cargo update -p analog` in `src-tauri` so `Cargo.lock` matches. CI builds with `--locked`, so a stale lockfile fails the build.
2. Add the release at the top of `RELEASES` in `src/features/devlog/releases.ts` (a test fails until you do) and give it a `date`.
3. Commit, tag `vX.Y.Z` and push the tag. CI attaches the installers, the portable .exe, the APK and `SHA256SUMS.txt` to a GitHub release, and publishes a build attestation for each file.

Check a download came from this repo's CI:

```bash
gh attestation verify Analog-X.Y.Z.apk --repo anzrtone/analog
```

Releases need these repository secrets: `ANDROID_KEYSTORE_BASE64` (the keystore, base64), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. A tag build fails without them, or if the APK comes out debug-signed or debuggable. Other builds fall back to a debug-signed APK and say so in a warning.

## Layout

```
src/engine/      pure logic carried over from 0.1.0: progression/, meso/, math/, import/, prs/, stats/, timer/, volume/
src/db/          Dexie schema, repositories, backup, importer, the tour's sample database
src/services/    workout and program flows (engine ↔ database)
src/features/    navigation, state, timers, automatic backups, share cards, welcome, tour, dev log
src/screens/     one file per screen
src/components/  design system (PlateRing, SetRow, Stamp, RestTimer, sheets, charts, …)
src/platform/    the bridge: android.ts (Capacitor), desktop.ts (Tauri), dev.ts (browser)
src/theme/       tokens from BRAND.md §14, Paper and Carbon
android/         Capacitor project; app/src/main/java/app/analoglog/ holds the rest-timer plugin
src-tauri/       Tauri shell: files.rs writes exports and backups
scripts/         browse.mjs (headless Edge for screenshots), walks/, android-res.ps1
```

## Privacy

The user-facing version is [the privacy page](https://anzrtone.github.io/analog/privacy/) (`public/privacy/index.html`); keep the two in step.

Everything is stored on your device, in the app's own IndexedDB, and Analog works the same whether or not you ever use anything below. Nothing goes online unless you opt in, and every one of these is off until you turn it on:

- **Release check.** Asks GitHub's public release list for the newest version, when you press **Check** on the dev log or turn on the daily check. No cookies, no referrer, nothing about you.
- **Device sync** (More, then Sync between devices). Merges your own devices through a pairing code, a cloud folder you already use, or a file you carry. With a pairing code the data is encrypted on your device before it is sent, and the relay stores only ciphertext it cannot read; the code never leaves your devices. Stopping sync offers to delete the server copy, and otherwise the relay removes it after 60 days. Cloud-folder and file sync involve no Analog server, but they aren't encrypted: your log, including your name and body measurements, is written as readable JSON, so your cloud provider and anyone who can open the folder can read it. On Android the folder is the public `Documents/Analog`, where other apps with file access can read or change it. See `worker/` for the relay's source.
- **Welcome answers.** The questions you answer on first run stay on the device. Sharing them anonymously is a separate switch, off by default, and turning it off asks the server to delete them.
- **Install count.** Another separate switch, off by default: it sends one record per install, a random id, your platform, the version and the day, so the developer knows roughly how many people use Analog. Nothing about you or your training. Turning it off deletes the record.

The Worker keeps no IP addresses and no user agents; addresses are used in memory for rate limits and never written down. Only the developer can read the totals and the shared answers (`npm run stats`), and the answers are returned without the random id.

Progress photos stay out of backups and out of sync.

## Licences

Analog is free software, licensed under the [GNU Affero General Public License v3.0](LICENSE) (`AGPL-3.0-only`). Copyright (c) 2026 The Analog contributors. Every source file carries an SPDX header. If you modify Analog and run it as a network service, or distribute it, you must offer your users the corresponding source under the same licence (AGPL §13). The in-app About screen links to the source. Exercise data: [free-exercise-db](https://github.com/yuhonas/free-exercise-db) (Unlicense). Fonts: Newsreader, IBM Plex Mono, Inter (SIL OFL 1.1). Icons: Lucide (ISC). Body diagram artwork: react-native-body-highlighter (MIT, `src/components/body/LICENSE`). Every runtime dependency is MIT, Apache-2.0, BSD or ISC.

Analog is a training log, not medical advice.
