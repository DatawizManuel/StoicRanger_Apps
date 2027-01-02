# SR Field Kit (Android) — 0.13.0

"Stoic Ranger - Field Kit", launcher name **SR_Field Kit**, package `at.stoicranger.fieldkit`.
Android port of the web Field Kit (stoic-ranger.com, Release 1.5) plus the Shooting helpers spec, in the
Stoic Ranger app look. Works fully offline, no accounts, no tracking. Since 0.2.0 it has the INTERNET permission,
used only for the user's own Nextcloud (optional sync; since 0.3.0 also maps and routes), off until set up; the
WebView itself stays offline (other web requests are blocked, only the Java side talks to the Nextcloud).

## Versions

- **0.13.0** (versionCode 19, 2027-01-02; Manuel: "perfect - build it"): remark #38 Pace count, a new home row.
  - Pace number = paces (every second step, one foot) per 100 m of map (horizontal) distance, per terrain
    (slope × ground) and march tempo (slow/careful, normal march, fast march, running).
  - Runs typed in by hand, or recorded with GPS: Start → walk → End, then paces, slope and ground. Recording is a
    foreground service (PaceRec.java, GPS_PROVIDER every second, raw fixes in files/pace-track.csv), so it keeps going
    with the screen off; Android shows a notification. New permissions: FOREGROUND_SERVICE,
    FOREGROUND_SERVICE_LOCATION, POST_NOTIFICATIONS (asked once; recording works without it). An ended but unsaved
    run is offered again after the app was closed.
  - js/pace.js measures the zig-zag path: drops fixes worse than 25 m and impossible jumps, Kalman filter + backward
    (RTS) smoothing weighted by accuracy, sums legs of 4 m or more. Simulated 500 m zig-zag walks with ± 4-7 m noise:
    within 3 % (raw GPS sum ≈ 6× too long). Track outline drawn without a map (Manuel asked whether a map is needed:
    no). Not yet tried on a real walk.
  - Every run is kept; the number is the average of the runs in use. A run more than 10 % or 2 paces/100 m from
    the average asks "Use it for the average?"; kept either way, can be switched later; runs can be deleted (asks).
  - Field card "My pace numbers" (Survival, 85 × 55 mm, front: numbers with runs count, back: more rows + how to use),
    "Show field card" and "Print field card" (prints only this card).
  - db.json key `sr-pace` (this phone only, not synced). "00" wipe also removes a track being recorded.
  - Remark #37 (keep the map light in dark mode) does not apply to Field Kit any more: it shows no map since 0.12.0.
  - Tests: new tools/test-pace.mjs; test-app.mjs 31 field cards.
- **0.12.1** (versionCode 18, 2026-12-27): ready for SR Recon 0.1.4, which reports a take-over one map file per
  `navTaken` call (same fp, smallest file first, so big maps fit on a nearly full phone). NavLink now adds these calls
  up (deleted = every file checked and deleted so far; kept = files whose latest check failed); a repeated call for a
  file already gone is harmless. Nothing else changed.
- **0.12.0** (versionCode 17, 2026-12-27; Manuel: "build the new versions"): remarks #35 and #36.
  - #36 Navigate is removed from Field Kit: no Navigate page or home row, no "Show Navigate again", no own map
    downloads (js/nav3.js, js/navmove.js, css/map.css gone; position, bearings, converter, sun & moon, map and routes
    are in SR Recon). Rule 1: points, routes, settings and maps that Navigate left on a phone stay in Field Kit, and
    SR Recon still takes them over through the unchanged link (navData, openFile, navTaken, contract v2; works with
    Recon 0.1.0 to 0.1.3). New js/handover.js: a "Hand over to SR Recon" card on home while there is Navigate data
    that Recon has not taken over yet (Install SR Recon / Allow / Open SR Recon); ⋯ › Linked apps shows the take-over.
    `www/map/` stays in the source because the Map Manager build uses it.
  - #35 Fingerprint is the default unlock: setting up the app lock has "Unlock with fingerprint" ticked (one
    fingerprint confirmation); a lock set up before 0.12.0 without fingerprint asks once after the next passcode
    unlock ("Use fingerprint from now on?"). "No" or switching it off in ⋯ › App lock is remembered
    (localStorage `fk-lock-bioask`). The vault fingerprint stays its own switch.
  - Tests: test-app.mjs (Navigate tests removed), new tools/test-handover.mjs (replaces test-navmove.mjs),
    test-lock-ui.mjs (+#35).
- **0.11.1** (versionCode 16, 2026-12-27): fix for a lock-out after moving to a new phone. 0.10.0 and 0.11.0 were
  built against an API 23 android.jar, which dropped the manifest's `dataExtractionRules`; Android 12+ then copies all
  app data at a phone move, including the app lock's settings but never their Android Keystore key, so the app stayed
  locked even with the recovery key. Now built against an API 34 android.jar (rules kept: only db.json moves), and a
  lock or Nextcloud password left without its Keystore key is dropped at start (app opens unlocked like a fresh
  install, set a new passcode; type the Nextcloud password again). Vault fingerprint already checked its key.
- **0.11.0** (versionCode 15, 2026-12-27): Navigate moves to SR Recon, remarks #33 and #31 (Manuel: "Yes, build
  0.11.0", 2026-12-27), and one map store for all apps (Manuel 2026-12-27). Contract: 13_recon/releases/v0.1.1/LINK-CONTRACT.md.
  - **Link for SR Recon** (#33, NavLink.java, LinkProvider): `navData` (the Navigate keys of db.json unchanged, plus
    `fp`), `openFile maps/<name>` (read-only, only files `sr-maps` lists), `navTaken` and `status` link 2 with
    `unlocked`. Only the package at.stoicranger.recon with the Stoic Ranger key, and only after "Allow" in Field Kit
    (card on home when Recon asked, ⋯ › Linked apps); until then `no-consent`. `navData` answers `locked` while the app
    lock is closed (lock time in the background counted too); `openFile` and `navTaken` answer while locked (public
    map data; a long copy must not break off). Each hand-out is recorded (prefs `fk-links`).
  - **One map store:** with SR Recon installed and sharing its maps, maps are kept once, in Recon. Field Kit reads a
    map it no longer has itself from Recon's provider (`MapFiles.read` falls back to Recon's file), lists Recon's files,
    and "Check Nextcloud" / Import / Delete give way to "Open maps in SR Recon". After a take-over Recon calls
    `navTaken`; Field Kit compares each listed file with Recon's copy (size and SHA-256) and deletes its own copy only
    when they match. If Recon is gone later, the Maps page says so and Nextcloud download works as before.
  - **Navigate moves out** (#31): the Navigate page shows the take-over state. "Navigate moved to SR Recon" is offered
    only when Recon took over exactly the data now in Field Kit (fingerprint unchanged), and asks once more. Then the
    Navigate row and page show "Navigate moved to SR Recon" with Open SR Recon. Nothing is deleted (points and routes
    stay in db.json, `sr-nav-moved`); "Show Navigate again" (page or ⋯ › Linked apps) brings it back. Drop & wind,
    Breathe, Field cards, Night & signal, Vault don't use Navigate and keep working (test-navmove.mjs, since 0.12.0 test-handover.mjs).
- **0.10.0** (versionCode 14, 2026-12-27): remarks #29 and #30 (Manuel: "build it", 2026-12-27).
  - **App lock** (#30), optional, off by default: ⋯ › App lock › Turn on. Same design as SR_Comms 0.3.0 (Lock.java,
    LockCore.java, Bio.java; page js/lock.js, js/lockgate.js). Own passcode (at least 6 characters, not starting with
    00) opens the app on every start and after the chosen time in the background (at once, 30 s default, 1 min,
    5 min); lock button in the header for "lock now". Fingerprint for everyday unlocking (own Keystore key, separate
    from the vault's), switchable; after a phone restart the passcode is needed once. After 3 wrong passcodes in a
    row only the recovery key opens the app (24 characters, shown once when turning the lock on, "New recovery key"
    in the settings), then a new passcode. Opt-in emergency wipe: "00" + the correct passcode on the lock screen
    wipes SR Field Kit on this phone (db.json, its previous copy and backups, Nextcloud login and its Keystore key,
    map download job, fingerprint keys of app lock and vault, cache, WebView storage, the lock itself) and the app
    starts like a fresh install. Not wiped: data on Nextcloud, the vault on Nextcloud, offline maps (public map
    data), the vault's own safeguard counters (#27/#28). Turning on the wipe and turning the lock off both need the
    passcode. Back on the lock screen: "Press back again to close".
    The lock guards the app; it does **not** encrypt db.json (decided 2026-12-27, open to change: the master key
    already exists, so encryption can be added later without a new passcode). Locking the app also locks the vault;
    the vault keeps its own password, recovery key, 3-attempt limit and "00" wipe as a second layer.
  - **Vault folder for SR_Comms** (#29): the link provider's `storage` answer now has `vaultFolder` (the folder from
    the vault settings, else `<data folder>vault/`), read from db.json. SR_Comms 0.3.0+ already reads it when it takes
    over the Nextcloud login from Field Kit, so the folder no longer has to be typed in by hand there.
- **0.9.0** (versionCode 13, 2026-12-22): vault safeguards, remarks #27 and #28, as Manuel decided on 2026-12-19/21.
  - **3 wrong passwords** (#27): after 3 wrong vault passwords in a row the password field disappears and only
    "Use recovery key" is offered (then a new password). Counted on the phone (app-private prefs `fk-vault-guard`)
    and in keys.json (`fails`), so every phone sees the block. A correct password resets the count; a new password
    (after the recovery key, or ⚙ › Change vault password) ends the block. Fingerprint unlock is not affected.
    Honest limit: someone who copies keys.json can still guess offline; the counter only stops guessing in the app.
  - **Emergency wipe with 00** (#28), opt-in under ⚙ with a warning and the vault password to confirm. Typing `00`
    in front of the correct vault password does not open the vault. Instead the phone forgets it: fingerprint key,
    vault settings, temporary copies and the Nextcloud app password are removed, and `wrapPw` is removed from
    keys.json (`pwOff` set), so the password stops working on every phone. Files and the recovery key stay. The
    screen looks like a normal lock; the next use of the vault always needs the recovery key, then a new password.
    Offline at the time: a marker (`strip`, survives the wipe) finishes it the next time this phone reaches that
    Nextcloud (after the login is entered again); it only removes the password seen at the wipe, never a newer one.
    Vault passwords can no longer start with `00` (setup and password change).
  - Fix: ETags. Android asks for gzip by itself and Apache then answers `ETag "…-gzip"`, which Nextcloud's If-Match
    refuses (412). keys.json writes (change password, new recovery key, the new safeguards) now use the plain ETag
    (OC-ETag first). Found by the real-Nextcloud test.
- **0.8.0** (versionCode 12, 2026-11-27): vault remarks #24 and #26, as Manuel chose on 2026-11-25/27.
  - **Fingerprint unlock** (#24b): ⚙ › "Unlock with fingerprint". The vault key is then also kept on the phone,
    encrypted with an Android Keystore key that works only right after a fingerprint check (Bio.java,
    BiometricPrompt, Android 9+). When the vault locks, the fingerprint prompt comes up by itself (when you come back
    to the app, not while it is in the background); "Use password" falls back. After a phone restart the vault
    password is needed once, then fingerprint unlock is armed again with one touch. Adding a fingerprint on the phone
    destroys the Keystore key, so fingerprint unlock switches itself off. Typical case: Samsung Secure Folder, where
    switching apps locks the vault.
  - **Back to the link** (#24c): link and password were already kept (encrypted) under Sent links. New: after
    unlocking, the link you were sending in the last 15 minutes opens again, with "Share link again" / "Share
    password" showing what you already sent.
  - **Vault folder** (#26): ⚙ (and the locked / setup screens) › Vault folder on Nextcloud › Change. Default as
    before (`<data folder>/vault/`). With a vault already there: "Move the vault there" (one WebDAV MOVE, never
    overwrites; Nextcloud keeps sent links working, tested) or "Start a new empty vault there"; a folder that already
    holds a vault: "Switch to that vault" (own password). A moved vault leaves `moved.json` in the old folder, so other
    phones show "The vault has moved" instead of offering a new vault there.
  - Cloud build: BiometricPrompt is compiled against a stub (tools/stubs/, never packed into the APK) because the
    cloud has only an API 23 android.jar. No iPhone web zip any more (Manuel 2026-11-24).
- **0.7.0** (versionCode 11, 2026-11-24): the **Vault** (new home row), plus backlog #21 and #22, as discussed with
  Manuel on 2026-11-22/24 (ideas file 00_docs/ideas/ENCRYPTION-IDEAS.md, mockup 07_field-kit/vault-mockup/).
  - **Vault:** any file (up to 100 MB) is encrypted on the phone and stored in `<Nextcloud folder>/vault/` with a random
    name, so Nextcloud only sees scrambled data. Vault password (separate from Nextcloud) plus a recovery key on paper;
    no reset without one of them. Locks after 1/5/15 minutes without use, when you leave the app (a share menu or file
    picker the vault opened itself may take up to 2 minutes) and when you leave the Vault page. While open: no
    screenshots, blank preview in recent apps. Open shows photos and text inside the app; other types "Open with
    another app" (temporary copy, wiped on lock and on every app start); "Save a copy" saves an unencrypted copy only
    after a warning. Settings: lock time, decrypt page address, change password, new recovery key.
  - **Send encrypted:** a separate copy encrypted with its own generated password (six words and a number), uploaded to
    `vault/shared/`, a Nextcloud public link (read only) that expires after 1, 7 or 30 days. "Share link" and "Share
    password" open the phone's share menu separately (send them different ways, e.g. email and Signal). Cancel link
    deletes link and copy; expired copies are deleted at the next unlock. The link opens the decrypt page
    (folder `vault-page/vault/`: index.html, vault.css, vault.js, .htaccess, for stoic-ranger.com/vault/; website design) with `#<nextcloud host>/<token>`; the receiver needs no app
    and no account. One click needs the Nextcloud app WebAppPassword with stoic-ranger.com allowed (tested on Nextcloud
    35); without it the page offers download + pick.
  - Crypto: WebCrypto in the page, AES-256-GCM, PBKDF2-SHA256 600,000 rounds; formats in js/vault.js. Vault.java only
    moves bytes (chunked bridge, no single huge strings), talks WebDAV and the share API. Web app (iPhone): the Vault row
    says it works in the Android app.
  - **#21** Drop & wind: "Update" button; changing values only marks the table/graph as out of date (Export PDF
    calculates first). **#22** "Out to" is a number field (100 to 3000 m).
- **0.6.0** (versionCode 10, 2026-11-24): backlog #18, #19 and #20 (Shooting helpers › Drop & wind), as in the
  mockup Manuel approved on 2026-11-24.
  - **From my database | Own load** (#18): when linked with SR Shooting, a toggle at the top. "From my database":
    pick gun and ammunition; the load values (drag model, BC, V0, bullet, sight height, zero) come from SR Shooting
    and are locked, and the "Load" list is gone. "Own load": presets and every field free, as before. Own load keeps
    its own values while the database side is used. Not linked: only Own load. Field Kit still only reads SR data.
  - **Trajectory graph** (#20) below the table: bullet path out to "Out to", line of sight, bore line (height over
    bore), every point where the path crosses the line of sight (the zero distance labelled "Zero …", each with
    "0 cm"), and the drop in cm at every 100 m (every 50 m for tables up to 500 m). Under it a close-range view
    (0 to about 150 m, height every 25 m, sight height). Light/dark and imperial display follow the settings.
  - **Export PDF** (#19): pick A4 (full page with all inputs, table, graph and close-range view), A5 (half sheet) or
    A6 (dope card: corrections in big print, small graph, cut line). Save PDF (choose a folder), Share (mail,
    Nextcloud, messenger…) or Print on that paper size. The PDF is made on the phone (js/pdfmin.js, no library).
- **0.5.0** (versionCode 9, 2026-11-22): remarks #16 and #17.
  - **Sub-tabs no longer jump back** (#17): with Nextcloud set up, every sync wrongly reported "new data" (the merged
    copy had its keys in another order than the phone's copy), reloaded the page, and the reload synced again: an
    endless reload every few seconds that always opened the first sub-tab. Now the compare ignores key order, the page
    reloads only when data really came in, never twice within 15 s, and opens the same topic, sub-tab and scroll
    position again.
  - **Map downloads keep running in the background** (#16): the files are fetched by Android's own download service
    (DownloadManager). It goes on with the app closed or the phone in standby, waits for Wi-Fi when "Wi-Fi only" is on
    (a download can be started on mobile data and starts on Wi-Fi), continues after network drops where it stopped,
    and shows its progress in the notification bar. When all files of a region are there, the app checks each part
    and the whole file (SHA-256), joins split maps (FK-2) and only then replaces an older copy; this happens when
    Android reports the download as complete, or the next time the app is opened. Stop in the app removes the
    download and its files. Note: Android's download service keeps the request, including the Nextcloud login
    header, in its own download list until the download is finished or stopped; the app removes it then.
- **0.4.0** (versionCode 8, 2026-11-10): remarks #11 and #13.
  - **Night & signal** (#11): Morse message, SOS and strobe with the flashlight now run inside the app on their own
    thread with exact timing (the page's timers were slowed down by the phone and cut the message off). The page
    only starts and stops it and shows the letter being sent. The light is always switched off at the end, on Stop,
    on an error and when the app goes to the background; the flashlight is looked up once instead of on every blink.
  - **Maps in parts** (#13): reads `maps.json` format FK-2 from the Stoic Ranger Map Manager 0.2.0, where a big map is
    saved in parts (`<file>.001`, `.002`, …). All parts are downloaded one after the other into the one `.part` file,
    each part is checked (SHA-256), then the joined map is checked against the whole file's checksum and only then
    replaces an older copy. A part that is not on Nextcloud yet (the PC client still uploading) gives a clear
    message. FK-1 maps download as before.
- **0.3.0** (versionCode 7, 2026-11-08): remarks #3 to #7 and #9.
  - **Navigate › Map & routes** (#7, #9): offline map (OpenStreetMap vector map by Protomaps, Mapterhorn terrain for
    hill shading and contour lines drawn on the phone; libraries in `www/map/lib`, shared with the Stoic Ranger Map
    Manager, see `map/lib/THIRD-PARTY-LICENSES.txt`). The map libraries load only when the Map tab opens.
    *Maps*: reads `<map folder>/maps.json` (format FK-1, default folder `/StoicRanger_Maps/`) from the Nextcloud set
    up under ⋯ › Where your data is stored, downloads map + terrain file per region into `files/maps/` (`.part`
    first, SHA-256 checked, old copy replaced only when the new one is complete, free space checked), Wi-Fi-only
    option (on by default), Update when Nextcloud has a newer build, Delete, Import a `.pmtiles` file by hand.
    *Route*: waypoints by tapping the map (Edit), by coordinates, from saved points or my position; rename,
    reorder, delete, reverse; legs with distance and magnetic bearing (degrees + NATO mils); **tick off** passed
    waypoints: bearing and distance run from the last ticked waypoint to the next, Undo, ticks kept in db.json;
    Follow GPS shows distance/bearing from you and can tick off automatically within 25 m (accuracy ≤ 30 m).
    GPX 1.1 import (file; tracks thinned to 50 points) and export, load from / save to `<map folder>/Routes/`.
    *Position from bearings*: two landmarks (tap on map or saved point) + compass bearings (degrees or mils
    magnetic, or degrees true) → your position, with angle of cut; use as my position or save as point.
    Declination field on the map is the same as in Position & grid (now kept in db.json).
  - **Navigate › Convert** (#3): MGRS (1 m, 8- and 6-figure), UTM, decimal degrees, degrees-minutes(-seconds) both
    ways; save as point, use as target, show on map, set as my position (`map/mgrs.js`, checked against pyproj).
  - **Drop & wind › Use sensors** (#4): barometer → pressure altitude (ICAO standard atmosphere, what the solver's
    air density needs), GPS altitude if there is no barometer; ambient temperature only where the phone has the
    sensor. Typed values are never changed without the tap.
  - **Shooting helpers › Level** (#5): flat (bubble, both axes) or upright (cant), set zero / clear zero.
  - **Night & signal** (#6, new home tile): dim red full screen with its own brightness (Back closes it and gives
    the brightness back to the phone), red night mode for the whole app, flashlight on/off, SOS, Morse message
    (4 to 12 words/min, repeat), strobe; screen white/red as light where there is no flashlight. The flashlight is
    switched off whenever the app goes to the background.
  - Android: `MapFiles.java`, `Sensors.java`, `NcClient.download` (streaming + SHA-256); bridge `mapList`,
    `mapRead`, `mapDelete`, `mapFree`, `mapDownload`/`mapCancel` (progress to `FKMapProgress`), `netState`,
    `pickFile`, `sensors`, `hasTorch`, `torch`, `setBrightness`; map files are read by the page at
    `/maps/<name>?o=&l=` (served by `shouldInterceptRequest`). New permission `ACCESS_NETWORK_STATE`. Still no
    lambdas (build check). Map files are not in the Android backup.
  - Not tested on a real phone or a real Nextcloud yet; the map tests use small made-up test maps.

- **0.2.0** (versionCode 6, 2026-11-07): **optional Nextcloud sync** (remark #2), following
  `00_docs/SHARED-DB-CONTRACT.md` v1. ⋯ › About › "Where your data is stored": on this phone only (default) or on
  this phone, synced to my Nextcloud (address, user name, app password, folder). Field Kit writes its own sheets
  (`FK_Points`, `FK_Breathing`, `FK_DropWind`, `FK_Settings`, hidden `_FK_Data`) into `fieldkit.xlsx`, or into the
  shared `database.xlsx` when linked with Stoic Ranger, and keeps every other sheet unchanged. Three-way merge,
  tombstones for points deleted on the phone, backup to `<folder>/backups/` before each upload (newest 30 kept),
  If-Match upload with retry on 412. App password encrypted with the Android Keystore (`SyncStore.java`).
  Linked apps share one storage setting through `LinkProvider` (`at.stoicranger.fieldkit.link`: `storage`,
  `setStorage`). Saved points now carry a permanent uid. SheetJS 0.18.5 (Apache 2.0, `js/SheetJS-LICENSE.txt`).
- **0.1.4** (versionCode 5, 2026-11-06): **the real cause of the Back problem.** The cloud build turns Java lambdas
  into `LambdaMetafactory` calls (dx instead of d8), which Android does not have, so the app crashed the moment Back
  ran its first lambda, and a crash looks like the app closing. The same crash hit printing, sharing, "keep screen
  on" and opening settings. Every lambda is now an anonymous class, and `tools/build-debug.sh` stops the build if
  `LambdaMetafactory` appears in classes.dex again. Daily Thoughts 0.2.0 has none, which is why its Back worked.
- **0.1.3** (versionCode 4, 2026-11-06): Back done exactly the way SR Daily Thoughts does it, the only Stoic Ranger
  app where Back works on Manuel's phone: the same `onBackPressed` as Daily Thoughts (0.1.2's key and dispatcher
  handling removed), and the whole Back logic in `js/fk.js`, loaded first and independent of every other script:
  close what is open → `history.back()` through the pages visited → home → "Press back again to close".
  ⋯ › About › "Back button log" shows each Back press and any script errors.
- **0.1.2** (versionCode 3, 2026-11-06): Back still closed the app on Manuel's phone with 0.1.1. Now the Back key is
  caught in `dispatchKeyEvent` before the system can act, the Android 13+ back callback is registered through the
  public interfaces (0.1.1's reflection call could fail silently), the page's Content-Security-Policy is gone (the
  other Stoic Ranger apps have none), and an unanswered Back never closes the app. Every Back press is logged to
  `files/back-log.txt`; ⋯ › About › "Back button log" shows it.
- **0.1.1** (versionCode 2, 2026-11-06): phone Back no longer closes the app (remark #1). Back closes an open
  overlay (About, wind sheet, card viewer), then goes to the last page visited, then home; on home the first Back
  shows "Press back again to close" and only a second Back within 2 s closes the app. Android also gets Back through
  the Android 13+ back dispatcher, and a minimal Back handler (`js/fk.js`) loads before everything else.
  Checked against Stoic Ranger Shooting 1.2.0's link provider (same interface).
- **0.1.0** (versionCode 1): first draft.

## Tools (home screen, in this order)

1. **Shooting helpers**: Drop & wind (Stoic Ranger solver: point mass, G1/G7 drag tables), Convert MIL/MOA,
   Scope clicks, Range (mil relation), Angle (rifleman's rule), Par timer for dry fire.
2. **Navigate**: position as MGRS/UTM (location only when "Use my position" is tapped), bearing to a point,
   saved points, sun and moon for any date.
3. **Breathe**: six patterns with sound cues, minutes per day and streak.
4. **Field cards**: 30 business-card references incl. the DOPE card built from Drop & wind; print on A4.
5. **Printables**: range card A4/A5/A6, training datasheet A4 (print or share the PDF), wind cheat sheet
   (generic, or generated for one gun and load).
6. "More to come".

Settings (⋯): look (phone / light / dark), units (metric default, imperial optional; MIL/MOA unchanged),
offer Stoic Ranger data in Drop & wind, delete all my data.

## Link with Stoic Ranger (consent, read-only)

When Stoic Ranger (`at.rangebook.app`) is installed, Drop & wind shows a box: *Use Stoic Ranger data* → Allow /
Not now, or *Dismiss* (bring back in Settings). After Allow, guns, ammunition and measured V0 are read through
`content://at.rangebook.app.link` (`call("ballistics")`), guarded by the signature permission
`at.stoicranger.permission.LINK` — both apps must be signed with the same key. The provider comes with
**Stoic Ranger Shooting 1.2.0**; with an older Stoic Ranger the box says it needs an update.

## Data

One file, `files/db.json` (see `www/js/store.js` and MIGRATIONS.md). Atomic write, previous copy `db.bak.json`,
backups in `files/backups/` (last 10) before a format change and before "Delete all my data". A file from a newer
version opens read-only; a damaged file is backed up and the previous copy is used.

## Layout

- `app/src/main/java/at/stoicranger/fieldkit/MainActivity.java` – WebView shell and the `FKNative` bridge
  (db, location prompt, keep screen on, print HTML/PDF, share PDF, Stoic Ranger status/link).
- `app/src/main/assets/www/` – the app: `index.html`, `css/kit.css` (web Field Kit), `css/app.css` (Stoic
  Ranger look), `js/kit.js` (the tools), `js/ballistics.js` (= Stoic Ranger `gun/js/ballistics.js`),
  `js/store.js`, `js/link.js`, `js/wsheet.js`, `js/app.js`, `printables/`.

## Build and test

```
node field-kit/tools/test-app.mjs          # web layer (routes, solver, MGRS, units, link, data, maps)
node field-kit/tools/test-handover.mjs     # 0.12.0 hand-over card to SR Recon, Navigate gone, data kept
node field-kit/tools/test-pace.mjs         # 0.13.0 Pace count: zig-zag track filter, runs, averages, outlier question, field card
node field-kit/tools/test-lock-ui.mjs      # 0.10.0 app lock screens with a fake lock bridge
bash field-kit/tools/test-lock.sh          # 0.10.0 app lock logic on the JVM (LockCore: PBKDF2, 3 attempts, 00 wipe)
node field-kit/tools/test-sync.mjs         # 20 checks against a fake Nextcloud (contract v1) in Chromium: routes, solver, MGRS, units, link, data safety
KEYSTORE=/path/to/debug.keystore VERSION_CODE=6 VERSION_NAME=0.2.0 field-kit/tools/build-debug.sh
```

The build needs no Gradle: aapt2, ecj, dalvik-exchange (or dx), apksigner (`apt install aapt apksigner
dalvik-exchange`). The Gradle files are there for Android Studio. Sign with the same debug key as Stoic Ranger
(never committed; `*.keystore` is ignored).

## Open points

- Tool colours are proposals: Shooting gunmetal, Navigate olive, Breathe bronze, Field cards coyote, Printables oxblood.
- The range card PDFs still carry "Manuel · Stoic Ranger" in the footer.
- Convert / Scope clicks / Range / Angle / Navigate follow the units switch; par timer has no units.
- Not tested on a real phone yet (printing, location prompt, share sheet).
