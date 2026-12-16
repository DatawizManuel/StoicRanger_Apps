# SR_Comms (Android) — 0.2.0

"StoicRanger_Comms", launcher name **SR_Comms**, package `at.stoicranger.comms`. Secure messenger for a closed
Stoic Ranger group (up to 100 people), like Signal or Threema, but on the group's own server: a Matrix homeserver
(Synapse) on the Raspberry Pi 5 at home, reached only through Tailscale. End-to-end encryption is Matrix's own
(Olm/Megolm through the Rust crypto library vodozemac); there is no self-made cryptography.

Guides (kept current and versioned with every change, Manuel 2026-12-15):
[Admin guide](docs/SR_Comms_Admin-Anleitung.md) · [User one-pager](docs/SR_Comms_User-OnePager.pdf)
([source](docs/SR_Comms_User-OnePager.html), PDF made by `node tools/make-docs.mjs`).

## Versions

- **0.2.0** (versionCode 2, 2026-12-16): installs next to any SR Field Kit (SR_Comms no longer declares the LINK permission, only uses it); every APK signed with the shared Stoic Ranger key; clear reasons when "Von SR Field Kit übernehmen" is refused (REMARKS #23–#24); olive green logo background #4B5320 (#25); fix: a verification request right after a new member's first sync was lost, finished requests could pop up again after a restart.
- **0.1.0** (versionCode 1, 2026-12-15): first version, everything decided in REMARKS #1–#22.
  - Closed server package for the Pi (`server/`): Synapse 1.167.0 + Postgres 16 + ntfy 2.14.0 in Docker, listening on
    127.0.0.1 only, offered to the tailnet with `tailscale serve` (HTTPS, *.ts.net certificate) on 9443 / 9444
    (443 and 8443 are OpenTAKServer's). No federation, registration only with one-time invite codes, encryption in
    every room, retention 30 days by default (7/30/90/never, admin only), push without content.
  - Trust levels (#11, #13, #14): grey (unverified: gets no keys, cannot send), orange (call with 7 symbols over
    Signal/Threema/phone), green (QR in person). No automatic fall-back; downgrade to grey only by hand. Each member
    verifies the others for themselves. Keys go only to verified devices (`globalBlacklistUnverifiedDevices`).
  - Groups with "Nur Grün" (#16); group keys rotate daily, every 100 messages and when someone leaves.
  - Self-deleting messages per message (#12): sender picks immer / 1 Std / 1 Tag / 1 Woche, default immer.
  - Attachments up to 20 MB encrypted through the Pi; **Vault packages** up to 100 MB (#2): AES-256-GCM, file on the
    sender's Nextcloud with an expiring read-only link, link and key travel inside the encrypted message.
  - Location once or live 15 min / 1 h / 8 h (#18), only to green and "Nur Grün"; offline map in the Field Kit format
    (#19), "In Karten-App", "Position kopieren" with MGRS, clipboard marked sensitive and cleared after 60 s (#20).
  - Invite link `srcomms://invite?s=…&c=…` / QR (#17). Admin makes invite codes in the app or with `server/invite.sh`.
  - Hardening (#8): FLAG_SECURE, app lock with the phone's lock, incognito keyboard, state encrypted with an Android
    Keystore key, crypto store encrypted, no Android backup, page may reach only the group's server, release builds
    log nothing.

## What is tested, and what is not

- `tools/test-all.sh`: shell scripts, retention script, bridge contract (page ↔ Java, no lambdas, manifest rules) and
  the end-to-end test: the real web app in Chromium as four "phones" against a real copy of the server package
  (Postgres + Synapse + ntfy): 68 checks, all passing — invite codes, registration, QR verification with real QR
  decoding (green), 7 symbols (orange), encrypted chat, send rules, groups, self-delete, attachments, location,
  Back button, retention, content-free push through ntfy, restart with the encrypted store, log out.
- **Not tested on a real phone yet:** the Android shell (camera, fingerprint/PIN lock, notifications with the ntfy
  app, file picker, Nextcloud / Vault packages, map downloads, invite link), and the server on the Pi with Tailscale.
- Taking over SR Field Kit's Nextcloud login needs the same signing key as Field Kit (this debug APK has another).
  Using Field Kit's map files needs a Field Kit update (its link does not share maps yet); until then maps are
  downloaded from Nextcloud `/StoicRanger_Maps/` into SR_Comms.

## Build

```
cd web-src && npm ci && npm run build      # Matrix SDK + Rust crypto (WASM) + QR libs → www/lib (reproducible, pinned)
cd .. && tools/build-debug.sh              # debug APK without Gradle (cloud); on a PC: ./gradlew assembleRelease
tools/test-all.sh                          # all tests (Docker for the throwaway server)
```

Release builds must be signed with the Stoic Ranger key (same as Field Kit). The keystore never goes into this
repository; `debug.keystore` is made locally and ignored by git.

## Layout

- `server/` – Pi package: `docker-compose.yml`, `homeserver.sr-comms.yaml`, `setup.sh`, `make-config.py`,
  `invite.sh`, `set-retention.sh`, `remove-user.sh`.
- `app/` – Android shell (Java, no lambdas) and the app in `app/src/main/assets/www` (`js/app.js`, `js/native.js`).
- `web-src/` – bundles the npm libraries into `www/lib`. `tools/` – build, icons, docs and tests. `docs/` – guides.
