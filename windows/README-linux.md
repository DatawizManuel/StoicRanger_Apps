# Stoic Ranger Shooting for Linux — 1.8.0

The same app as on Windows, Android and iPhone (Gun Database, Training Log, Shooting Drills, Score a target with the
new hole finder of 1.5.0, marking two shots in one hole of 1.6.0, the optional app lock of 1.7.0), working from and into the same shared **database.xlsx**. Same features as Windows 1.8.0: with a fingerprint reader set up (fprintd) and a desktop keyring, the fingerprint is the default unlock. The app lock keeps its key copies in your desktop keyring when there is one.

## Install

1. Copy the whole folder (`StoicRanger-linux-x64.tar.gz.0xx` parts, `install.sh`, `uninstall.sh`, `database.xlsx`,
   this README) to the computer.
2. In a terminal in that folder: `bash install.sh`. It asks
   - where to install (a folder "Stoic Ranger" is made inside the folder you pick; an update offers the current place),
   - where your **database.xlsx** is: pick its folder, e.g.
     `/datadisk/Claude/01_StoicRangerApps/01_SR Shooting/02_Data/pc-dashboard/03_registry`. If there is none, the
     empty one from this package is copied there. **An existing database.xlsx is never overwritten**; the app merges
     it at the first start (nothing is lost on either side). If the app already syncs with Nextcloud, that is kept.
3. Start "Stoic Ranger Shooting" from the applications menu or the desktop.

## Where things are

- Settings and the app's own copy of the data: `~/.config/Stoic Ranger/` (`config.json`, `data/` with db.json,
  backups). Same files and rules as `%APPDATA%\Stoic Ranger` on Windows.
- Backups of database.xlsx: `<folder of database.xlsx>/backups` before every write (newest 30 kept).
- **LibreOffice**: while database.xlsx is open in LibreOffice (its `.~lock.database.xlsx#` file exists), the app
  does not write the file and tries again when you leave a part or switch windows, exactly like with Excel on
  Windows. Close it in LibreOffice to let the app save.
- **Nextcloud sync** (Data › Synced to my Nextcloud): the app password is kept in your desktop keyring (GNOME Keyring /
  "Passwords and Keys", or KWallet on KDE), never in a file. If no keyring is available or it is locked, the app
  says so and stores nothing (it never falls back to a weak built-in key). Alternative: use a database.xlsx in a
  folder the Nextcloud desktop client syncs.
- Printing / PDF: the print dialog's "Save to PDF" makes the PDF (A4, A5/A6 dope cards).
## Linux notes

- **Package**: x64 Linux with a desktop (tested in the cloud on Debian/Ubuntu-type systems with Electron 33.2.1, the
  same version as on Windows). No root, no AppImage/FUSE, no extra packages needed. `zenity` (GNOME) or `kdialog`
  (KDE) gives the installer real windows; without them it asks in the terminal.
- **Install / update**: copy the whole folder, open a terminal in it and run `bash install.sh`
  (or right-click install.sh › *Run as a Program*). It checks the parts (SHA-256), asks where to install
  (default `~/.local/opt`), and adds an entry to the applications menu and a desktop shortcut. Running the newer
  install.sh updates in place; the settings and data are kept.
- **Uninstall**: `<install folder>/uninstall.sh`. It never touches your data or settings.
- **Sandbox**: on systems that block user namespaces for normal apps (e.g. Ubuntu 24.04) the installer offers to
  set up Chromium's sandbox helper (admin password once). Without it the app starts without that extra sandbox
  (the start script decides automatically).
