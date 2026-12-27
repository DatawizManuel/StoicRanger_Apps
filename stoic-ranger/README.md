# Stoic Ranger Shooting (Android)

One app with three parts: **Gun Database**, **Training Log** and **Shooting Drills** share one database on the
phone, kept in step with the shared **database.xlsx** (from 1.1.0). Daily Thoughts is its own app again (1.1.0). Name "Stoic Ranger Shooting" (from 1.2.0), launcher
label "SR_Shooting", package id `at.rangebook.app` (the SR_Database id, so 1.0.0 is an update of SR_Database 0.6.0
and keeps its data). Version 1.8.0, versionCode 19.

## How it fits together

- `MainActivity.java` is a WebView shell serving `app/src/main/assets/www` from
  `https://appassets.androidplatform.net/www/`. Its JS bridge `SRNative` stores `files/db.json` (atomic, with
  `db.bak.json` and `files/backups/`) and `files/thoughts.json` for Daily Thoughts (same rules, `thoughts.bak.json`,
  `files/backups-thoughts/`), saves, opens and shares files, shares text and prints, and keeps the linked
  database.xlsx (`xlsxInfo`, `xlsxRead`, `xlsxWrite`, `xlsxLink`, `xlsxUnlink`; merge base in `xlsxbase.json`).
- `www/index.html` is the home page: quick "+" buttons, the three parts with their key figures, the year at a
  glance, and Data (database.xlsx, backup of everything, restore, bring in old backups, Daily Thoughts favourites,
  theme, about). Back at home: the first press warns, a second within 2 s closes the app.
- Each part is its own page with its code taken over from the separate app (`www/gun/`, `training/`, `drills/`,
  `thoughts/`). `www/sr/hub.js` runs first on every page and gives the part the bridge it expects
  (`RBNative`, `TLNative`, `SDNative`, `DTNative`): `loadDb` returns the part's view of the one database in its
  old shape, `saveDb` merges the part's tables back. Shooters, guns and trainers exist once and are merged by
  `uid`; a part never deletes a record another part still uses. The emblem in each part's header goes home;
  the back button walks back in the part, then goes home.
- What the separate apps used to send each other is now read straight from the one file: rounds of live-fire
  trainings in the Gun Database rounds log, the trainings of a day in Shooting Drills, drill results in the
  Training Log.

See MIGRATIONS.md for the database format and how SR_Database data is converted.

## Build the APK

On a PC: Android Studio / `./gradlew assembleDebug`. In an environment without the Android SDK:
`tools/build-debug.sh` (aapt2, android.jar, d8, apksigner, ecj in `$TOOLS`, see the script). Sign with the same
`debug.keystore` as SR_Database (kept on the PC, never in the repository).

## Tests

`node tools/test-one-app.mjs [db.json]` runs the app in headless Chromium with a fake bridge: converts an
SR_Database file (the built-in demo data if none is given), opens every part, brings in Training Log, Shooting
Drills and Daily Thoughts backups (twice, nothing doubles), checks the parts see each other's data and that data
from a newer version is never written. Must pass before a release.

`bash tools/test-nextcloud.sh <database.xlsx made in Excel>` (1.3.1) starts a real Nextcloud 30 in Docker and runs
the Android WebDAV code (`DavHttp.java`, on the desktop JVM) and the app's sync against it. Must pass before a release.

## Install

1. Copy `stoic-ranger-1.1.0-debug.apk` to the phone and open it. Android shows it as an **update** of
   SR_Database: install. Your Gun Database data moves into Stoic Ranger on the first start (a copy of the old
   file is kept in the app's backups).
2. Training Log, Shooting Drills, Daily Thoughts: in the old app, More › Save a backup file. Then in Stoic Ranger,
   ⋯ (top right) › Choose a backup file. Entries are merged (same-name shooters and guns are used once);
   bringing the same file in twice adds nothing.
3. When everything is in, the three old apps can be uninstalled.

## Versions

- **1.8.0** (versionCode 19; Android, web, Windows and Linux 1.8.0; 2026-12-27): fingerprint is the default unlock (#31).
  - Android: turning the app lock on has "Unlock with fingerprint" ticked (one touch); the lock screen asks for the
    fingerprint straight away, the passcode is the fallback (and needed once after a phone restart). A lock set up
    without fingerprint (1.7.0) asks once after the next passcode unlock: "Use fingerprint from now on?". A "no", an
    unticked box or switching it off in Settings is kept (prefs "sr-lock" bioNo) and never turned back on by itself.
  - Windows/Linux: Windows Hello (fingerprint, face or Hello PIN) or the Linux fingerprint reader (fprintd), the same
    default and the same way as SR Dashboard 0.3.0 (Hello through PowerShell's UserConsentVerifier, `fprintd-verify`).
    A yes opens the app with a copy of the lock key kept under DPAPI / the desktop keyring (`cfg.lock.bk`); without
    a keyring there is no fingerprint unlock. iPhone web app: passcode only (would need WebAuthn PRF passkeys).
  - Tests: `node tools/test-lock-bio.mjs` (web build with a fake Android lock bridge), the "PC:" part of
    `windows/tools/test-desktop.mjs` (faked reader). Not tried with real Windows Hello or a real reader.
- **1.7.0** (versionCode 18; Android, web, Windows and Linux 1.7.0; 2026-12-27): optional app lock (#30), the same
  as SR Field Kit 0.10.0 and SR_Comms, so all Stoic Ranger apps behave alike. Off by default; Settings › App lock.
  - Own passcode (at least 6 characters, not starting with 00) on every start and after the chosen time away from the
    app (at once, 30 s, 1 min, 5 min); "Lock now". On Android also fingerprint for everyday unlocking (passcode once
    after a phone restart). 3 wrong passcodes in a row: only the 24-character recovery key, then a new passcode.
  - Opt-in emergency wipe: "00" + the passcode wipes SR Shooting on this device only (data, backups, sync state, the
    database.xlsx link, the Nextcloud login, the Claude key, settings, the lock). Never Nextcloud, never the
    database.xlsx file itself, never the other apps. The data is not encrypted: the lock keeps the app closed.
  - Where it lives: Android `Lock.java` / `LockCore.java` / `Bio.java` (Keystore), Windows/Linux `windows/main.js`
    (key copies also under DPAPI / the keyring), web app `web/native-web.js` (WebCrypto). Screens: `www/sr/lock.js`,
    `www/sr/lockgate.js` (hides the page until the lock screen is up). Same key format everywhere (PBKDF2-SHA256
    600,000 rounds, AES-256-GCM).
  - iPhone web app: its one-time site password stays (asked once per device, before anything else); the app lock is
    a second, own gate on every start. A wipe also forgets the site password, so it is asked again.
  - Lock prefs without their Keystore key (a phone-to-phone transfer) are dropped instead of locking out for good
    (same fix as SR Daily Thoughts 0.4.0); the backup rules copy no settings at all.
  - Tests: `stoic-ranger/tools/test-lock.sh` (JVM), `node tools/test-lock-web.mjs` (web build), the lock part of
    `windows/tools/test-desktop.mjs`.
- **1.6.0** (versionCode 17; Android, web, Windows and Linux 1.6.0; 2026-12-22): Score a target, marking hits by hand (#29).
  - A tap next to an existing marker now **adds** a hole (overlapping holes in a tight group); before, any tap within
    1.8 × the bullet radius removed the marker. A marker is only picked by a tap on its own hole (at least 9 screen
    px); zoom in, or tick **Every tap adds a hole**, for touching holes.
  - A tap on a marker **selects** it: a bar offers **+ Another shot here** (a second shot through the same hole, the
    marker shows ×2 and the shot numbers), **One shot less** and **Remove hole**. A **long press** on a marker also
    adds another shot there; **dragging** a marker moves it.
  - **Shots fired** box: warns while the marked shots differ from it ("9 of 10 shots marked: 1 missing …") and sets
    Rounds fired on the sheet when the hits are sent. A hole with ×2 gives two hits at the same spot (the data keeps
    one hit per shot, as before).
  - New built-in target **BDS / Krüger Nr. 9 pistol precision** (10-ring Ø 50 mm, 25 mm per ring, 10 rings: the
    rings measured on Manuel's photos, same spacing as ISSF precision pistol). Existing databases get it once at the
    next start (flag `settings.targetsAdded160`); a deleted one does not come back.
  - Test `node tools/test-target-editor.mjs`. No data format change.
  - PC dashboard (rule 7, #26, not part of the app packages): the shooter is out there too (filter, columns,
    forms, Shooters tab, datasets); other shooters' old entries show "Shot by <name>".
- **1.5.0** (versionCode 16; Android, web, Windows 1.5.0; 2026-12-05): new on-phone hole finder (#28).
  Gun Database › Analyse › Score a target › *Find holes on phone* is a new finder, `gun/js/holes.js`: it compares
  each spot with the paper or black print around it in colour and brightness (white-, wood- and dark-backed holes,
  on paper and on the black), removes printed numbers and ring lines by shape, counts touching holes by the
  measured single-hole size and leaves out the table/bag around the sheet. On Manuel's 22 photos of BDS precision
  targets (100-300 m): 221 of 228 holes found, 5 false marks (1.4.0: 59). Test `node tools/test-holes.mjs`
  (photos in the project files, not in this public repository). No data format change.
- **1.4.0** (versionCode 15; Android, web, Windows 1.4.0; 2026-11-14): delete on all devices, shooter out of the
  data (#20), Excel layout kept (#25).
  - **Delete on all devices** (SHARED-DB-CONTRACT.md, section E): a delete becomes a tombstone (`deleted` in db.json,
    hidden sheet `_Deleted` in database.xlsx) that every device applies, so a later sync no longer brings the entry
    back, also not from an old Excel file that still has the row. Changed entries carry `updated`; the later of a
    change and a delete wins, which is also how **Undo** works. Settings › **Recently deleted** lists deletes of the
    last 30 days with Undo (tombstones themselves are kept a year). A gun deleted in any part is really deleted now
    (it used to stay when trainings used it); those trainings keep its name.
  - **Replace this device's data** with the Nextcloud copy (or the linked database.xlsx): emergency button in
    Settings, a backup of the device's data first.
  - **One shooter, no shooter in the data** (#20): no Shooters table/sheet, no Shooter field or column in trainings,
    drill results and datasheets, no shooter filter or field in the Gun Database (dashboard, download, datasheet
    form and print), Training Log or Shooting Drills. Once, with a backup first (`backups/db-before-1.4.0-shooter-*`),
    entries of another shooter get "Shot by <name>" in their remarks/notes and keep their rounds; older files and
    backups with shooters still import the same way.
  - **Excel layout kept** (#25): drop-down lists, column widths, frozen rows and named ranges of an existing
    database.xlsx survive every write; a drop-down follows its column when columns move.
  - Rounds_Log in database.xlsx holds only rounds entered by hand: the rounds the app makes from trainings are in
    Trainings already (the PC dashboard counted them twice).
- **1.3.1** (versionCode 14; Android, web, Windows 1.3.1; 2026-11-14): the sync fixed after the first test with a
  real Nextcloud (backlog #21–#24). A database.xlsx made in Excel or by the PC dashboard (no Source uid) no longer adds
  its rows again at every sync: they are matched to the app's entries by ID or name; the copies 1.3.0 made are merged
  back into one, once, with a backup first. Brought-in entries replace the example data. After every upload the file
  is read back from Nextcloud and must be identical, else it is sent again and, if still wrong, the previous version
  is put back. Size from PROPFIND when a server leaves it out of HEAD. The WebDAV code is now `DavHttp.java` (plain
  Java), tested against a real Nextcloud 30 in Docker (`tools/test-nextcloud.sh`). Home page: a labelled
  **Settings** button and a line saying where the data is (tap it for Settings); each part's emblem now says **Home**.
- **1.3.0** (versionCode 13; Android, web, Windows 1.3.0; 2026-11-07): remarks 12 to 15.
  - **Where the data is stored** (Data): this device only, or synced to the user's **Nextcloud** (address, user, app
    password, folder). The device keeps its own copy and works offline; database.xlsx is synced over WebDAV when the
    app opens, when a part or the app is left, and with Sync now: three-way merge, upload with If-Match (412 → read,
    merge, retry), a copy to `<folder>/backups/database-YYYYMMDD-HHMMSS.xlsx` before each upload (newest 30 kept).
    Android: `Nextcloud.java` (plain HTTP/1.1 over TLS, because HttpURLConnection refuses WebDAV methods; password
    AES-GCM with an Android Keystore key). Windows: `main.js` (fetch in the main process, password with
    safeStorage/DPAPI). The sync logic is shared: `www/sr/nextcloud.js` + `sr/hub.js`. The iPhone web app cannot reach
    Nextcloud (Nextcloud blocks other websites): there database.xlsx is saved/opened by hand, e.g. in the Nextcloud app.
  - **Shared contract** (`00_docs/SHARED-DB-CONTRACT.md`): database.xlsx keeps every sheet Shooting does not own
    (FK_, PF_, GS_, DT_ and hidden `_XX_Data`); Rounds_Log has an optional `Munition ID` column; the link provider
    answers `gunsafe`, `putBarrels` (queued in `files/link-inbox.json`, applied when the app opens), `storage` and
    `setStorage` (one storage setting for linked apps, newest `changed` wins; on start the app takes a newer one).
  - **One shooter** (#14): the Training Log has no shooter choice any more (own shooter; older trainings of others
    stay theirs, rounds kept). **+ Rounds** on the home page: rounds for a gun/barrel without a training, with
    ammunition and a note ("Shot by shooter xy"); they count in the round totals and the home overview.
  - Windows (#12): the installer and first start look for database.xlsx in `01_SR Shooting\02_Data\pc-dashboard\03_registry`
    first (the old `02_shared\…` second); an update keeps the Nextcloud setting.
- **1.2.1** (versionCode 12, Android only): the phone's Back button works (and saving/sharing files): the cloud build
  crashed on Java lambdas, now replaced by anonymous classes; the build checks for it.
- **1.2.0** (versionCode 11): renamed **Stoic Ranger Shooting** (launcher "SR_Shooting"; package id, data files and
  web storage unchanged). The home page gets an **Overview** like the PC dashboard (Guns, Training, Drills, Dope
  cards; filter by year, shooter, gun; read-only, the filter stays on the device) and the **paper datasheet** (save
  the empty sheet as PDF, print it, bring a filled-in sheet back by photo). New read-only **link for SR Field Kit**
  (`LinkProvider.java`, `content://at.rangebook.app.link`, signature permission `at.stoicranger.permission.LINK`;
  `call("ballistics")` returns guns, loads and the measured V0 per gun and load). Backups are now saved as
  `sr-shooting-backup_<date>.json` (every older name still imports). Tests: `bash tools/test-link.sh` checks the link data.
- **1.1.0** (versionCode 10): the shared database.xlsx (link one on the phone under home › Data; changes come in
  at start and when the app comes back, go out when you leave a part or the app); Back button fixed (it closed the
  app) and a second Back at home closes it; Daily Thoughts taken out (its data stays, favourites can be saved for
  the Daily Thoughts app). Installs over 1.0.x.

- **1.0.1** (versionCode 9): Daily Thoughts gets its own file `thoughts.json` (its favourites are copied over from
  `db.json` on the first start, `db.json` is backed up and left as it was); the old Daily Thoughts password screen
  is gone, the web app asks for one password for the whole app. Installs over 1.0.0.
- **1.0.0** (versionCode 8): the four apps in one. Earlier versions: SR_Database 0.1.0–0.6.0 (this project),
  SR_Training Log 0.1.0–0.4.0, SR_Shooting Drills 0.1.0–0.2.0, SR_Daily Thoughts 0.1.0–0.1.2.
