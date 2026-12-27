# SR GunSafe 0.3.0 (Stoic Ranger Gun Safe)

## 0.3.0 (2026-12-27): fingerprint is the default unlock (remark #14)
Manuel: "Use Fingerprint as default unlock method unless it is switched off - for all apps", then "OK - build the
new versions" (2026-12-27).
- Turning the app lock on: "Unlock with fingerprint (passcode as fallback)" is ticked by default (only shown when the
  phone has a fingerprint and a screen lock). One fingerprint confirmation in the same step turns it on. Unticked,
  or the fingerprint prompt cancelled: passcode only.
- From then on the lock screen asks for the fingerprint straight away; the passcode stays the fallback and is needed
  once after a phone restart (and after Android's own lock-out of the sensor).
- A lock set up in 0.2.x without fingerprint: after the next passcode unlock the app asks once "Use your fingerprint
  from now on?". "Not now" (or Back) is kept and never asked again. A user who switched fingerprint off in the
  settings is never asked: 0.3.0 remembers every explicit answer (`bioAsked`). The only case the app cannot tell
  apart is a 0.2.x lock whose fingerprint was switched off there: it gets the one question.
- Switch it off any time under Settings › App lock › Unlock with fingerprint. iPhone web app: no fingerprint, its
  own password as before.

## 0.2.1 (2026-12-27): no lock-out after moving to a new phone
- Found in Daily Thoughts 0.4.0 and the same in GunSafe 0.2.0: the cloud build used an API 23 android.jar, so the
  APK had no `dataExtractionRules`. On Android 12+ a move to a new phone could then copy the app lock's settings
  without their Keystore key, and the app would stay locked even with the recovery key.
- Fix 1: built against an API 34 android.jar, so the manifest keeps `dataExtractionRules` (only db.json is copied
  to a new phone, never the lock or the Nextcloud login) and the round icon.
- Fix 2: lock settings whose Keystore key is missing are dropped at start (Lock.isSet), so such an app opens
  without the lock instead of staying locked for good. The data is not touched. No other change.

## 0.2.0 (2026-12-27): app lock for the whole app (remark #12)
Built on Manuel's word ("baue alle neuen Versionen mit backlog", 2026-12-27). Same design and code as SR Field Kit
0.10.0 and SR_Comms 0.3.0, so all Stoic Ranger apps behave the same.
- **Optional, off by default:** Settings › App lock › Turn on. Own passcode (at least 6 characters, not starting with
  00) opens the app on every start and after the chosen time in the background (at once, 30 s default, 1 min,
  5 min). Lock button in the header ("lock now") while the lock is on.
- **Fingerprint** for everyday unlocking (own Android Keystore key), can be switched off; after a phone restart the
  passcode is needed once.
- **3 wrong passcodes in a row:** only the recovery key (24 characters, shown once when the lock is turned on; "New
  recovery key" in the settings) opens the app, then a new passcode.
- **Emergency wipe "00"** (opt-in, with a warning and the passcode): "00" + the correct passcode on the lock screen
  wipes SR GunSafe on this phone: db.json, its previous copy and backups, the SR Shooting cache files, the Nextcloud
  login and storage setting with its Keystore key, the link permission, the fingerprint key, cache, WebView storage
  and the lock itself; the app then starts like a fresh install. **Not wiped:** data on Nextcloud (comes back once
  Nextcloud is set up again) and SR Shooting's own data.
- Turning the wipe on and turning the lock off both need the passcode. Back on the lock screen: "Press back again
  to close". The settings dialogs are overlays that phone Back closes first.
- The lock guards the app; it does **not** encrypt db.json (as in Field Kit, open to change: the master key exists,
  so encryption can be added later without a new passcode). database.xlsx on Nextcloud / the PC stays a plain Excel
  file (rule 10). The link for SR Shooting (LinkProvider) keeps answering while GunSafe is locked, as in Field Kit.
- iPhone web app 0.2.0: the lock is Android only; the web app keeps its own password (asked once per device), the
  App lock section says so.
- Code: Lock.java, LockCore.java, Bio.java (ported from Field Kit), js/lock.js, js/lockgate.js. Cloud build compiles
  BiometricPrompt against tools/stubs (never packed into the APK). Tests: `bash gun-safe/tools/test-lock.sh`
  (LockCore on the JVM), `node gun-safe/tools/test-lock-ui.mjs` (lock screens, 36 checks), `node gun-safe/tools/test-app.mjs` (77).
- Not in this version: #13 serial numbers and other sensitive gun data (parked, Manuel has not decided).

## 0.1.3 (2026-11-14): Excel layout kept (shared contract section F)
- When GunSafe writes database.xlsx, the drop-down lists, column widths, frozen header rows and named ranges of the
  sheets already in the file stay (same code as SR Shooting 1.4.0). Tested with the PC database.xlsx on a real
  Nextcloud: all 10 drop-down lists of SR Shooting's sheets are still there.
- Checked with SR Shooting 1.4.0: it reads the same data from a file GunSafe wrote, and keeps GunSafe's sheets and
  GunSafe's rows in `_Deleted` when it writes. GunSafe does not use the Shooters sheet or Rounds_Log.

## 0.1.2 (2026-11-14): delete on all devices (shared contract section E)
- A delete now reaches every device and the PC: it is written to the shared hidden `_Deleted` sheet of the database
  file (App GS, sheet, ID, label, time). An entry is gone everywhere when it was not changed after the delete; a
  later change wins. Other apps' deletes in that sheet are kept. A row deleted only in Excel still comes back.
- Every entry now carries its last change time (`Updated` column).
- Settings › **Recently deleted**: everything deleted in the last 30 days (also deletes that came from another
  device), with **Undo** (brings it back on all devices; a gun or ammunition comes back with its parts and log).
- Settings › **Replace this phone's data with the Nextcloud copy** (backup first, nothing merged).
- Data format 2 (backup before the change; the old local list of deleted IDs became tombstones).

## 0.1.1 (2026-11-14): sync fixes, tested against a real Nextcloud 30
- Rows typed in Excel without an ID come in once (matched by name, or date, gun and rounds …), never again at the
  next syncs. The same new ID made on two phones before a sync: both entries are kept, one gets a new ID.
- Every upload is read back and compared; if different it is sent once more, and if still wrong the previous file
  is put back. Only a valid xlsx (zip) is uploaded.
- A sync with no real change uploads nothing (empty fields no longer count as a change).
- Works with SR Shooting 1.3.x: barrel changes on its guns show at once (applied at SR Shooting's next start); when
  Nextcloud was chosen in SR Shooting, GunSafe asks for the app password once (apps never pass it on).
- Labelled "Settings" button, and the emblem says "Home" in every part.
- Checked: SR Shooting 1.3.1 reads the same data from a file GunSafe wrote, and keeps GunSafe's sheets when it writes.

## 0.1.0

Android app (package `at.stoicranger.gunsafe`, versionCode 1) for the guns in your safe:

- **Inventory**: every gun with its owners (a separate owners list, several owners per gun), total rounds,
  rounds since the last cleaning and the cleaning date. Filter by owner.
- **Service & cleaning**: a cleaning records the date and sets rounds since cleaning back to 0. A service can add
  or remove parts, keep the barrel, switch to a barrel you already have or fit a new one (added to the database),
  and has a **Cleaning done** checkbox.
- **Ammo stock**: stock per ammunition and per gun (all ammo of the gun's calibres, plus extra calibres per gun).
  Purchases with rounds, total price (EUR) and shop give the cost per round and a price chart. Take-outs need a
  date and a purpose ("handed over to Ines for training xy").
- **Link with SR Shooting** (only after "Allow"): its guns, barrels, ammunition and rounds fired are shown, and the
  rounds fired there reduce the stock (from the first purchase of that ammo on). A barrel change on an SR Shooting
  gun is saved in SR Shooting. Both apps then share one `database.xlsx`.
- **Storage**: on this phone only, or on this phone and synced to your Nextcloud (WebDAV, app password kept
  encrypted with the Android Keystore, never shown to the page). Syncs on open, a few seconds after each change and
  with "Sync now"; three-way merge, ETag checks, a backup of the file in `backups/` (newest 30) before each upload.
  One storage setting for all linked apps: switching here (Nextcloud or phone only) switches SR Shooting too.
- **Database file**: `gunsafe.xlsx` (or the shared `database.xlsx` when linked) with GS_ sheets that can be edited
  in Excel; all other sheets in the file are kept. Save it or open one (merged in, nothing deleted).

Phone Back: closes a confirm box first, then goes back through the pages, then home; on home press Back twice.

Not in this version (decided later, together for all apps): app lock, serial numbers and purchase details.

## Needs from SR Shooting (next SR Shooting version)
Provider `content://at.rangebook.app.link` calls `gunsafe` and `putBarrels`, a `Munition ID` column in the
rounds log, keeping other apps' sheets in database.xlsx, and the storage calls of contract v1. Until then GunSafe
works on its own and says "SR Shooting needs an update". Contract: `00_docs/SHARED-DB-CONTRACT.md`.

## Build and test
    node gun-safe/tools/test-app.mjs          # 77 browser tests (Playwright/Chromium)
    bash gun-safe/tools/test-nextcloud.sh <database.xlsx>   # real Nextcloud 30 in Docker, the app's own WebDAV code
    KEYSTORE=/path/debug.keystore bash gun-safe/tools/build-debug.sh
    unzip -p gun-safe/build/outputs/*.apk classes.dex | strings | grep -c LambdaMetafactory   # must be 0
The build script needs `aapt aapt2 apksigner dalvik-exchange ecj android-sdk-platform-23` (Ubuntu) and fails if the
APK contains Java lambdas. The keystore is never in this repository.
