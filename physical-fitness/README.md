# Stoic Ranger - Physical Fitness (Android) 0.8.0

Shown as **SR_Physical Fitness** under the launcher icon (Stoic Ranger emblem on steel blue #3E5765). Package id
`at.stoicranger.fitness`, signed with the same key as the other Stoic Ranger apps. Works offline; all data stays on the
phone unless you switch on the optional Nextcloud sync (the only use of the internet permission).

Functional fitness on a time budget: whole body, stronger, more flexible, healthy.

- **0.8.0** (versionCode 10, 2026-12-27):
  - **Fingerprint is the default unlock** (remark #8, all apps). Turning the app lock on has *Unlock with fingerprint*
    ticked (one fingerprint confirmation; untick for passcode only). A lock set up before (0.7.x) without fingerprint
    asks once after the next passcode unlock: *Use fingerprint* or *Passcode only*. The lock screen then asks for the
    fingerprint straight away; the passcode stays the fallback (and is needed once after a phone restart).
    Switched off in Settings › App lock = stays off, never asked again. A cancelled fingerprint prompt asks once more
    after the next unlock; a fingerprint added or removed on the phone turns it off and it is asked again.
  - No data change (one more lock setting, `bioAsk`, in the private pf-lock prefs).
- **0.7.1** (versionCode 9, 2026-12-27): app lock fix (same as Daily Thoughts 0.4.0). The APK is now built against
  an API 34 android.jar, so the manifest keeps `dataExtractionRules`: moving to a new phone (Android 12+) copies only
  db.json, never the lock settings. Lock settings that arrive without their Keystore key are dropped at start, so the
  app can't stay locked for good. Build: put an API 34 android.jar in `$TOOLS` (default /home/user/tools).
- **0.7.0** (versionCode 8, 2026-12-27):
  - **App lock** (remark #7), the same as SR Field Kit 0.10.0 and SR_Comms 0.3.0. Optional, off by default:
    Settings › *App lock*. Your own passcode (at least 6 characters, not starting with 00) opens the app on every start
    and after the chosen time in the background (at once, 30 s (default), 1 min, 5 min); *Lock now* button.
    Fingerprint for everyday unlocking (switchable; the passcode is needed once after a phone restart). 3 wrong
    passcodes in a row: only the recovery key (24 characters, shown once when the lock is turned on) opens the app,
    then a new passcode. Opt-in emergency wipe: "00" typed in front of the correct passcode on the lock screen wipes
    the app on this phone (data and backups, Nextcloud login, settings, fingerprint key, the lock itself; drinking
    reminders stop). Data already on your Nextcloud stays. Locking pauses a running timer. Back on the lock screen:
    press twice to close.
  - The lock only blocks the app: db.json on the phone is not encrypted (same decision as Field Kit, open to change)
    and fitness.xlsx on Nextcloud stays plain Excel. The iPhone web app keeps its own password page instead.
  - No data change. The lock lives in the app's private settings (pf-lock), not in db.json.
- **0.6.0** (versionCode 7, 2026-12-25):
  - **Interval timer** (remark #6): Today › *Interval timer*, or *⏱ Timer* on every timed exercise of a session
    (holds, carries for time …), there already set as the plan says (sets, seconds, rest; per-side exercises run
    left and right). Sets, work seconds and rest seconds adjustable. Start with a tap or by saying "go" (also
    "los", "start"; switch on *Start by saying "go"*, the phone asks once for the microphone). Tap to pause, tap or
    "go" to go on. The screen stays on while it runs. Big countdown with a ring, set n of total, a dot per set; work
    blue, rest gold. Beeps in the last 5 seconds of every set and every rest, a tone at each change. From a session,
    every finished set is ticked in the log. Back pauses a running timer, a second Back closes it.
  - No data change (the free timer's last values are kept on the phone only).
- **0.5.0** (versionCode 6, 2026-12-15):
  - **Change start date** (remark #5): on the **Plan** tab, next to the dates at the top, *Change start date* opens a
    date picker. The current block keeps its number, its starting levels from the assessment and its settings; only
    the dates of the 12 weeks move. Logged sets stay with their week and session. Before 0.5.0 the date could only be
    picked when a plan was created (*New plan* made it the next block). The change syncs like any other edit
    (`start` in `PF_Plans`).
  - Data format stays 2 (nothing converted).
- **0.4.0** (versionCode 5, 2026-11-17):
  - **Drinking reminders** (Settings › Drinking reminders, remark #4): typical start and end of the day and the
    number of reminders per day (0 = off). They are spread evenly over the day, none right at the start, the last at
    the end (08:00–20:00 with 4: 11:00, 14:00, 17:00, 20:00). A reminder is a phone notification and only comes when
    you are behind: today's drinks below the goal's share of the day passed (at 14:00 half the goal, at 20:00 the
    whole goal). Tapping it opens the Dashboard. Android 13+ asks once for permission to show notifications. The
    alarm is set again after a reboot, an app update or a clock change; Android may deliver it a few minutes late
    (battery saving). The settings travel in `PF_Settings` (day_start, day_end, drink_reminders). The iPhone web app
    shows the settings but cannot send reminders.
  - Data format stays 2 (the reminder setting is added with defaults, nothing converted).
- **0.3.0** (versionCode 4, 2026-11-15):
  - **Drinks** (Dashboard): *Add drink* +250 ml, +500 ml or another amount (date and time can be changed). No drink
    types and no advice: today's total against your daily goal, and the average of the 7 days before today. Tap a
    drink of today to remove it.
  - **Weight** (Dashboard): *Log weight* (one entry per day; the date can be changed, the same date updates that
    day). Graph with 1M / 3M (default) / 1Y / All: the measurements are the bold blue line (dots on 1M and 3M), the
    7-day average is a thin grey trend line, your goal a dashed gold line. Now, change since start, kg to go and an
    estimated date at the current trend (after a week of entries). All entries can be edited or deleted.
  - **Settings › User profile**: start weight and date (the first point of the graph and the base for "since
    start"), height, weight goal, drinking goal per day. Metric. Room for more fields later.
  - **Excel / Nextcloud**: new sheets `PF_Drinks` and `PF_Weight`, the profile in `PF_Settings`. Kg and ml are
    written as numbers. Rows typed in Excel without id are matched (a weight on the same date is that day's entry),
    so they are not added again at every sync.
  - **Building standard** (as SR Daily Thoughts 0.3.1 / SR Shooting 1.4.0): only this app's sheets are changed inside
    the existing xlsx zip, every other part stays byte for byte; every upload is checked (only an xlsx is sent, the
    file is read back and must be identical, else sent once more, else the backup is put back); WebDAV as raw
    HTTP/1.1 over TLS with the certificate checked. **Delete on all devices**: deletes go to the shared hidden
    `_Deleted` sheet; **Settings › Recently deleted** keeps 30 days with *Undo*; **Replace this phone's data with
    the Nextcloud copy** (backup first). A *Your data: …* line on the home page, the Setup tab is now *Settings*.
  - Data format 2 (adds drinks, weights, profile). Older data is converted after a backup; 0.2.0 phones see a
    synced file from 0.3.0 as "newer" and change nothing until they are updated.
- **0.2.0** (versionCode 3, 2026-11-07):
  - **Muscle groups to target**: at the start of a block (New plan, Next block) tap groups to leave out (chest, back,
    shoulders, arms, forearms & grip, core, glutes & hips, thighs, calves & shins, neck & traps). Exercises that mainly
    work them are left out, the time goes to the others. Changed in Setup during a block: the app asks *current
    block from this week* or *only new blocks*.
  - **Optional Nextcloud sync** (Setup › Where your data lives): *this phone only* (default) or *synced to my
    Nextcloud* (address, user, app password, folder, file). Works offline, syncs on start, after each change and with
    *Sync now*. Three-way merge (never overwrites, never deletes because a row is missing), upload with If-Match on the
    ETag (412: merge and retry, 3 tries), a backup copy in `<folder>/backups/` before each upload (newest 30). The app
    password is encrypted with the Android Keystore on the phone only. Linking with other Stoic Ranger apps is
    consent only; linked apps share `database.xlsx` and one storage setting (shared contract v1,
    `00_docs/SHARED-DB-CONTRACT.md`). Same Java as SR Daily Thoughts 0.3.0.
  - **Excel file** now `fitness.xlsx` with sheets `PF_…` and a hidden `_PF_Data`; other sheets in the file are kept.
    0.1.x files still import.
- **0.1.1** (versionCode 2, 2026-11-06): the phone's Back button closed the app. Cause: the cloud build tool (dx)
  turns Java lambdas into calls to `LambdaMetafactory`, which Android does not have, so the app crashed the first
  time one ran: on Back, and also on Excel export/import, share, print and the backup before a migration. The Java
  code now uses plain classes, and the build refuses an APK that still has such calls. No change to data or screens.
- **0.1.0** (versionCode 1, 2026-11-03): first version.

- **Setup**: sessions per week, minutes per session, training days; equipment on/off: kettlebells, dumbbells and
  sandbags by weight, long loop bands by strength, pull-up bar, mini band, bench/box/chair, hand gripper, wrist roller.
  Saving changes while a plan runs asks: *current plan from this week on* or *only new plans*. Light / dark / like the phone.
- **Assessment training** instead of beginner/intermediate/advanced: 7 strength tests (swing, goblet squat, press,
  pull-ups, push-ups, sit-ups, dead hang) and 4 mobility checks set the starting level of every movement.
- **12-week plan**: pick the start date (default Monday next week; later: Plan › *Change start date*). Phases Foundation (1–4), Build (5–8),
  Strength (9–11), Test (12); weeks 4 and 8 lighter. Sessions A / B / C fill movement slots (hinge, squat, push,
  pull, single leg, core, rotation, carry, power, grip, neck, feet, shoulder health) with exercises your equipment
  allows, as many as fit the minutes (warm-up and cool-down included). *Swap* changes an exercise from that week on.
- **Session log**: per set reps / seconds / metres and kg, tick a set (empty fields take the target), add sets,
  note, *Finish session*.
- **Next block**: proposed from what you logged (sessions done per week, share of planned work hit per movement):
  schedule and starting level per movement (easier / same / harder), every value can be changed; start date.
- **Exercises**: 125 exercises with an animated drawing (red muscles, worked muscles blue), front/back muscle map,
  steps, cues, common mistakes, easier/harder version, your history. Groups: bodyweight, kettlebell, bands, sandbag,
  dumbbells, grip, loaded carries, feet/ankles/shins, neck, power & speed, mobility.
- **Daily mobility block**: one drill per area (hips, hamstrings & back, shoulders, feet & ankles, neck) plus one
  from the assessment's tight spot; tick what you did, *Suggest another*. Optional: never changes the plan.
- **Other training**: walking, hiking, rucking, running, cycling, swimming, ski touring, rowing, climbing, martial
  arts, yoga, other; duration, distance, elevation, pack weight, heart rate, effort 1–10.
- **Dashboard**: drinks and weight (0.3.0), sessions, sets, weight moved, other training (h, km), mobility days, minutes per week (plan +
  other), adherence, strength trend per exercise, assessment history.

## Data (on the phone; optionally synced to your Nextcloud)

`files/db.json` in the app's private storage, written atomically, previous copy `db.bak.json`. Every row has a
permanent id and a change time. App updates keep the data; a new data format is converted step by step and a copy
of the old file is kept first (`files/backups/`). Data from a newer app version opens read-only. See MIGRATIONS.md.

**Excel** (Settings → Data): *Export* / *Share* writes `fitness-YYYY-MM-DD.xlsx` with one sheet per table
(PF_Settings, PF_Assessments, PF_Plans, PF_Sessions, PF_Sets, PF_Activities, PF_Mobility, PF_Drinks, PF_Weight, PF_Deleted, hidden shared _Deleted) plus PF_Exercises,
PF_README and the hidden _PF_Data (full copy for the apps). It opens and can be edited in Excel without the app. *Import* merges a file into the phone (another phone,
or your Excel edits): rows are matched by id, the newer change wins, rows without id are matched by date (or added), nothing on the
phone is deleted unless it was deleted in an app (PF_Deleted / _Deleted). A copy of the phone's data is kept before every import.

## Install the test build

1. Copy `sr-physical-fitness-0.8.0-debug.apk` to the phone and open it in the Files app; allow installs from that app.
2. Play Protect may warn about an unknown app: *Install anyway* (debug build, Stoic Ranger test key).
3. Open **SR_Physical Fitness**: Settings → Assessment → Create plan. Drinks and weight are on the Dashboard; start weight and goals under Settings › User profile.

## Build

- Normal PC: Android Studio, or `./gradlew assembleDebug`.
- Without the Android SDK manager (cloud): `KEYSTORE=<path to debug.keystore> tools/build-debug.sh`
  (Ubuntu: `apt install aapt apksigner dalvik-exchange android-sdk-platform-23 ecj`).
  The keystore is never committed.

## Tests

- App lock: `bash tools/test-lock.sh` (JVM: PBKDF2, recovery key, 3 attempts, "00" wipe) and `node tools/test-lock-ui.mjs` (lock screen, Settings › App lock, Back, timer).

- `node tools/test-app.mjs [screenshot dir]`: whole flow in light and dark (setup, assessment, plan, session log,
  swap, mobility, activity, settings change on a running plan, every view and every exercise page, Excel round trip
  and Excel edit, reload; 0.3.0: profile, drinks, weight log + graph per timeframe, goal and trend, delete + Undo,
  Excel rows without id, zip patch keeps other parts byte-identical, shared _Deleted).
- `node tools/test-data-safety.mjs`: fake Android bridge: save, keep unknown fields, backup + migration, newer data
  read-only, damaged file → previous copy, foreign file refused, all drawings without errors, plans fit time and
  equipment for many settings.
- `node tools/test-sync.mjs`: Nextcloud sync with two fake phones and one fake file (first sync into another app's
  workbook, second phone, deletions, edits on both sides, Excel edits, 412 retry, offline, settings, drinks/weights/profile on both phones, delete + Undo across phones, Replace with the
  Nextcloud copy, switching off).
- `tools/test-nc.sh`: WebDav.java + NcFile.java on the JVM against `tools/webdav-mock.js` (401, 404, If-None-Match,
  If-Match, 412, backups, keep newest 30, non-xlsx refused, damaged upload re-sent, backup put back).
- `bash tools/test-reminders.sh`: reminder times and the "on track" rule (ReminderPlan.java) on the JVM.
- `bash tools/test-nextcloud.sh [database.xlsx]`: a real Nextcloud 30 in Docker, the Android WebDAV code behind
  `tools/nc-test/NcBridge.java`, two phones, the PC database.xlsx checked part by part (`tools/check-xlsx-parts.py`).
- `node tools/sheet.mjs out.png [regex|group] [both|0|1|map] [cols]`: contact sheet of the drawings.

## Drawings

All drawings are vector graphics generated by code (`js/figure.js`): a posed anatomical figure with muscle shapes,
equipment and the worked muscles in blue, animated between start and end position. Poses are in `js/ex/*.js`.
Fonts: Barlow (SIL OFL). Excel: SheetJS Community Edition (Apache 2.0).
