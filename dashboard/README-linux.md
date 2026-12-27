# Stoic Ranger Dashboard for Linux — 0.3.1

The same read-only overview of all Stoic Ranger apps as on Windows 0.3.1, with the Analysis page and the new optional **app lock** (see README of the Windows package), from the shared **database.xlsx**.
The dashboard **only reads** the file: it never creates, changes, moves or deletes a database.xlsx.

## Install

1. Copy the whole folder (`SRDashboard-linux-x64.tar.gz.0xx` parts, `install.sh`, `uninstall.sh`, this README).
2. In a terminal in that folder: `bash install.sh`. It asks where to install (a folder "Stoic Ranger Dashboard" is
   made there) and which database.xlsx to show: it offers the one the dashboard or Stoic Ranger Shooting for Linux
   already uses; Cancel = choose later in the app (Data file › Choose another file).
3. Start "Stoic Ranger Dashboard" from the applications menu or the desktop.

## Where things are

- Settings: `~/.config/Stoic Ranger Dashboard/config.json` (file path, window, theme, units, apps shown);
  app lock (when on): `lock.json` beside it.
- The file is read again when it changes (checked every 10 s, e.g. after the Nextcloud client brought a new copy),
  when the window comes to the front, and with F5. "Open in LibreOffice" opens it in the spreadsheet program.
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
- **App lock**: as on Windows (Settings › App lock, off by default). Fingerprint unlock (default since 0.3.1, can be switched off) uses `fprintd`
  (`fprintd-verify`) when a reader with an enrolled finger is there. The lock file is additionally sealed with the
  desktop keyring (GNOME Keyring / KWallet); without a keyring it is protected by the passcode only, and Settings
  says so. Locks also when the screen locks or the PC sleeps where the desktop reports it.
