# Stoic Ranger Dashboard 0.3.1 (Windows)

One overview of all your Stoic Ranger apps on the PC, from the shared **database.xlsx**:
SR Shooting, SR GunSafe, SR Field Kit, SR Physical Fitness and SR Daily Thoughts.

**The dashboard only reads database.xlsx. It never writes, moves or deletes it**, so it cannot damage your data.
To change something, use the app on the phone (or SR Shooting for Windows) or Excel.

## Install or update

1. Copy this whole folder to the PC (all `SRDashboard-app.zip.00x` parts must be there).
2. Double-click **Install.cmd**.
3. Choose where to install (an update offers the folder it is in now).
4. Choose which **database.xlsx** to show. The installer offers the one the dashboard or SR Shooting for Windows
   already uses. Cancel = choose it later in the app (File › Choose database.xlsx, or Data file › Choose another file).
5. The dashboard starts. Shortcuts: desktop and Start menu, "Stoic Ranger Dashboard".

No admin rights needed. Uninstall: Windows Settings › Apps › Stoic Ranger Dashboard (or `uninstall.ps1` in the
install folder). Your database.xlsx and the settings stay.

## What it shows

- **Overview**: one tile per app, rounds per month by gun (12 months), the latest entries of all apps,
  activity across apps (Week / Month / 3 months / 6 months / Year, by days, weeks or months), and all guns
  with total rounds, rounds since cleaning, ammo that fits and last shot. Click a gun for its **gun card**
  (build, barrels, rounds, drills, service log, ammunition).
- **Analysis** (new in 0.2.0): looks across the apps for patterns, in six tabs, for 6 months, 12 months or all:
  - *Precision over time*: group size per gun (extreme spread of the marked shots on SR Shooting datasheets, in mrad,
    MOA with imperial display), average of the last 5, GunSafe cleanings/services marked.
  - *Barrel wear*: group size against the rounds on the barrel that day, trend per 1 000 rounds, barrel life.
  - *Ammunition & lots*: groups per ammunition and lot (lot = one GunSafe purchase), V0 and its spread, € per round.
  - *Fitness × shooting*: Physical Fitness sessions per week, drill times and body weight on one time line; drill
    time after 4+ sessions in 14 days against fewer.
  - *Volume & costs*: rounds (or ammunition cost, from GunSafe purchase prices) per month and gun, per trainer.
  - *Find patterns*: r between factors on the day (rounds in 30 days, days since shooting, box breathing, fitness
    sessions, weight, barrel rounds) and results (group size per gun, drill times). Click a cell for its dots.
  Every tab starts with one sentence and a label (Clear pattern, Weak pattern, No pattern, Too few data = under 8).
  A link is not a cause. Tabs without data say what they need (e.g. datasheets with marked shots).
- **Shooting**: rounds and trainings per period, rounds by gun, barrel life, drill results, groups from datasheets,
  all trainings (search, sort).
- **GunSafe**: guns with owners, rounds since cleaning, ammo stock by calibre and per gun, price per round, purchases.
- **Field Kit**: drop card from Drop & wind (same solver as the app), breathing minutes, saved points.
- **Physical Fitness**: plan block and week, sessions per week, weight, drinks today, last session, other activities.
- **Daily Thoughts**: the thought of the day (the same one as on the phone) and your favourites.
- **Data file**: which file, when it changed, every sheet found with its rows, and which apps have no sheets yet.
- **Settings**: which apps to show, theme (system / light / dark), units (metric; imperial only changes the display),
  start page (Overview, Analysis or an app), the file.

The period buttons (Week, Month, Year, 12 months, All) set the figures of the tiles and pages.

## App lock (0.3.0)

Optional, **off by default**: Settings › App lock › Turn on app lock. Same design as SR_Comms and SR Field Kit.

- Your own passcode (at least 6 characters, not starting with 00) opens the dashboard: at every start, after the time
  without use you choose (1, 5 (default), 15 or 30 minutes of no keyboard or mouse on the PC), when the PC's screen
  locks or the PC goes to sleep, and with **Lock** in the title bar / File › Lock now (Ctrl+L).
- When you turn it on, a **recovery key** (24 characters) is shown once. Write it on paper. After **3 wrong passcodes
  in a row** only the recovery key opens the dashboard, then you choose a new passcode. The count survives a restart.
- **Windows Hello** (face, fingerprint or PIN of Windows) is the **default unlock** (0.3.1) when Windows Hello is set up
  on the PC: the lock screen asks for it straight away, the passcode stays the fallback.
  Can be switched off in Settings › App lock (then only the passcode opens the dashboard).
- **Emergency wipe** (opt-in, with a warning): "00" typed in front of the correct passcode on the lock screen wipes
  the dashboard's own settings on this PC (which database.xlsx it reads, display choices, the lock itself, the
  window's saved browser data). The dashboard then starts like a fresh install. **database.xlsx is never touched**,
  nor Nextcloud or the other apps. "00" with a wrong passcode is just a wrong passcode.
- While locked the window shows only the lock screen; the file is not read and cannot be opened from the dashboard.
- What the lock does **not** do: it does not encrypt anything. The dashboard keeps no data of its own, and
  database.xlsx stays plain Excel for the phones and Excel (rule 10). Whoever can use your Windows account can still
  open database.xlsx in Excel; the lock only stops the dashboard from showing it.
- The passcode and recovery key are not stored; `lock.json` holds the lock's key wrapped with them (PBKDF2 600,000
  rounds, AES-256-GCM), additionally sealed with Windows' key store for your account (DPAPI). If that store is lost
  (e.g. a new Windows account), delete `lock.json`: the lock is then off and nothing else is lost.

## When it reads the file

At start, by itself when the file changes (checked every 10 seconds, e.g. after the Nextcloud desktop client
brought a newer copy from the phones), when the window comes to the front, and with **Reload** / F5.
A file that is being saved or is damaged is refused; the last good figures stay and the status bar says so.

Entries deleted on a device (the hidden `_Deleted` sheet) are left out. An app without sheets in the file shows
"No … in this file yet": link it to the shared file on the phone (or sync it with Nextcloud) and it appears.

## Files

- Settings: `%APPDATA%\Stoic Ranger Dashboard\config.json`; app lock: `lock.json` beside it (only when the lock is on).
  These are the only files the dashboard writes.
- Install folder: holds `SRDashboard.exe` and `uninstall.ps1`.

## For the developer

- Page code: `www/` (`js/data.js` reads the sheets and works out the figures, `js/analysis.js` the Analysis figures, `js/app.js` draws the pages).
  `js/quotes.js` is made from SR Daily Thoughts' content by `tools/make-quotes.mjs`; `js/ballistics.js` is SR Field Kit's solver.
- App lock: `lockcore.js` (passcode / recovery key / attempts, plain Node), `applock.js` (Electron side: lock.json,
  idle and screen-lock timer, Windows Hello via PowerShell `UserConsentVerifier`, fprintd on Linux, wipe), `www/js/lock.js` (screens).
- Tests: `node dashboard/tools/test-data.mjs`, `xvfb-run -a node dashboard/tools/test-desktop.mjs`,
  `node dashboard/tools/test-lock.mjs`, `xvfb-run -a node dashboard/tools/test-lock-ui.mjs`.
- Example file with all five apps: `node dashboard/tools/make-example.mjs out.xlsx [real database.xlsx]`.
- Build: `dashboard/tools/build-win.sh` (runs the tests first).
