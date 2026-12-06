# Stoic Ranger Map Manager for Linux — 0.2.0

The same tool as on Windows 0.2.0: downloads the offline maps for **SR Field Kit** (map + terrain with contour
lines), keeps them organised in your Nextcloud folder and plans routes. It has no database.xlsx.

## Install

1. Copy the whole folder (`StoicRangerMaps-linux-x64.tar.gz.0xx` parts, `install.sh`, `uninstall.sh`, this README).
2. In a terminal in that folder: `bash install.sh`. It asks where to install (a folder "Stoic Ranger Map Manager"
   is made there). Maps and routes are never touched by install or uninstall.
3. Start "Stoic Ranger Map Manager" from the applications menu or the desktop.

## Use

- **Settings › Map folder**: the folder the Nextcloud desktop client syncs, e.g. `~/Nextcloud/StoicRanger_Maps`
  (found by itself when it exists). Everything else as in the Windows README (Add a region, Maps, Routes,
  maximum file size, light/dark).
- Settings: `~/.config/Stoic Ranger Map Manager/config.json`. Downloads are written in a temporary folder first,
  checked (SHA-256), then moved in; `maps.json` is written last.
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
