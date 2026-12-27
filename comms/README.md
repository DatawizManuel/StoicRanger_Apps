# SR_Comms (Android) — 0.6.0

"StoicRanger_Comms", launcher name **SR_Comms**, package `at.stoicranger.comms`. Secure messenger for a closed
Stoic Ranger group (up to 100 people), like Signal or Threema, but on the group's own server: a Matrix homeserver
(Synapse) on the Raspberry Pi 5 at home, reached only through Tailscale. End-to-end encryption is Matrix's own
(Olm/Megolm through the Rust crypto library vodozemac); there is no self-made cryptography.

Guides (kept current and versioned with every change, Manuel 2026-12-15):
[Admin guide](docs/SR_Comms_Admin-Anleitung.md) · [User one-pager](docs/SR_Comms_User-OnePager.pdf)
([source](docs/SR_Comms_User-OnePager.html), PDF made by `node tools/make-docs.mjs`).

## Versions

- **0.6.0** (versionCode 6, 2026-12-27; Manuel: "OK - build the new versions"): REMARKS #44 and #43.
  - #44 SR Recon Teams without unlocking SR_Comms (contract v3 §5): with the switch "Teams für SR Recon auch gesperrt"
    (Einstellungen › Verknüpfte Apps, default on) `groups`, `positions`, `shareState` and `share` answer while the lock
    screen is up. How, without weakening the lock: the lock is a screen over the running app, the master key and the
    Matrix keys are in memory once the passcode opened it since start (as in 0.3.0–0.5.0). While that runs ("live"),
    the page keeps syncing and decrypting and answers as when unlocked. Not live (cold start, nothing decrypted):
    `groups` from a cache of ids, names and member counts (Keystore-encrypted, no content, no keys), `positions` = the
    last answer still in memory (or none), `shareState` likewise; `share` with minutes 0 is stored and applied before
    any share resumes; starting a share answers `{"error":"locked","needs":"unlock"}`. `positions` carries `asOf`
    (last successful sync). `status` carries `link: 2`, `linkWhileLocked`, `live`. Chats, messages, the recovery key
    and the master key never go through the link; log out and the "00" wipe clear consent and cache.
    What is not possible: new positions while SR_Comms has not been unlocked since the phone/app started (the
    encrypted events can only be read with keys behind the passcode); Recon then shows the age.
  - #43 fingerprint as the default unlock: the passcode setup already pre-ticks it and the lock screen asks for the
    finger straight away; new: a passcode set without fingerprint asks once "Fingerabdruck ab jetzt verwenden?"
    (never after an explicit "Aus" in the settings, `prefs.bioAsked`).
- **0.5.0** (versionCode 5, 2026-12-27; Manuel: "baue alle neuen Versionen mit backlog"): REMARKS #40 and the Comms
  side of #36 (link for SR Recon), #35 (report templates), shared maps (Manuel 2026-12-27: every map only once on the
  phone), and a lock-out fix. #38 (FalconClaw push-to-talk) stays open: how its button reaches Android needs the device.
  - Link for SR Recon (contract `recon/LINK-CONTRACT.md` §4): `LinkProvider` (`content://at.stoicranger.comms.link`,
    exported only behind the Stoic Ranger LINK signature permission; answers only `at.stoicranger.recon` signed with the
    same key; data methods only after the user's one-time "SR Recon erlauben" in Einstellungen › Verknüpfte Apps,
    asked in the app when Recon first tries; while SR_Comms is locked, not open, or 30 s in the background: `locked`).
    `status`, `groups` (green groups only: "Nur Grün" and every other member green), `positions` (newest live position
    per member from the server or the radio, at most 8 h old, never the own; nothing stored for Recon), `shareState`,
    `share` (15/60/480 min, every 30 s / 2 min / 10 min, `0` stops; the chat shows "von SR Recon eingeschaltet" + Stopp).
    Java asks the page (`js/link.js`) through `evaluateJavascript` and waits up to 8 s; no cache in Java.
    `shareState` for a permanent share answers `until: null, permanent: true`.
  - Sighting cards (intent `at.stoicranger.comms.action.SIGHTING`, extras `card` + text): after the lock screen,
    SR_Comms' own picker with green chats and "Nur Grün" groups only; the user confirms and sends. The card is
    reduced to its documented fields and shown formatted (grid, movement, bearing, distance, map, copy position);
    over the radio only the text goes.
  - Report templates (`js/reports.js`, design `12_comms/report-templates-mockup`): Anhängen › Meldung › 9-Liner
    MEDEVAC or Lagemeldung; position automatic (MGRS 8-digit, accuracy, age), "Neu bestimmen", "Auf Karte wählen",
    "Von Hand" (MGRS/UTM/degrees); review with "Eilt" (loud alert on the receiving phone; push stays content-free);
    drafts in the encrypted state (`drafts`), frequency and call sign remembered; card with receipts ("Quittiert: Name
    hh:mm", receipts are `m.notice` events with `at.stoicranger.comms.report_ack`, hidden as chat lines), Funk-Ansicht
    (one line at a time, grid spelled "Drei Zwo Tango · Papa Tango …"). Content key `at.stoicranger.comms.report`
    plus a plain-text body. Green-only like locations. Over the radio: plain text, no card, no receipts.
    Open choices (mockup recommendations used, Manuel may change): only these two templates (SALUTE/METHANE later),
    no orange contacts, German labels, no Field Kit "send in SR_Comms" button.
  - Shared maps: SR Recon holds the map files (Recon link v2: `maps`, `openFile maps/NAME` read-only, seekable). When
    Recon shares them, SR_Comms reads its maps from there (`ReconMaps.java`), offers no own download ("Karten in SR
    Recon laden" opens Recon), and own copies of the same maps are no longer drawn. "Eigene Kopien löschen, die SR
    Recon hat" deletes an own file only after the same size and the same SHA-256 read through Recon. Recon missing or
    not allowing: own maps and downloads as before.
  - Live sharing keeps its interval per chat (`iv`, default 1 min); team map positions carry user id and accuracy.
  - Lock-out fix: 0.3.0/0.4.0 were built against an API 23 android.jar, which dropped `dataExtractionRules`, so an
    Android 12+ phone-to-phone move could copy the lock/state prefs without their Keystore key (locked for good, even
    with the recovery key). The build now needs an API 34 android.jar (stops otherwise). On start, prefs whose
    Keystore key is missing (undecryptable by anyone) are cleared: SR_Comms starts like a fresh install, sign-in plus
    recovery key bring everything back from the Pi. Nothing is ever opened without the key.
- **0.4.0** (versionCode 4, 2026-12-27): REMARKS #37 (Meshtastic) and the Comms part of #36 (team live positions).
  The radio-audio route (#38, text as audio through Kenwood / POClink via FalconClaw) is not in it: Manuel's
  FalconClaw test on 2026-12-27 failed, parked.
  - Meshtastic radio as second channel, completely without internet: `Mesh.java` (BLE GATT client: scan with the
    Meshtastic service filter, MTU 512, FromNum notify, ToRadio/FromRadio queue, auto-reconnect) only moves bytes;
    the page does protobuf (`js/mesh.js`, field numbers checked against github.com/meshtastic/protobufs by
    `tools/test-mesh-proto.sh`) and everything else (`js/radio.js`).
  - Own encryption on top of Meshtastic (tweetnacl 1.0.3, public domain): every packet sealed with XSalsa20-Poly1305,
    team key per group, X25519 key per pair for direct messages; Ed25519 signatures on SOS, SOS end, direct messages,
    key renewals, roster and tiles. 10-byte readable header (version/type, key id, random message id, part), nonce =
    SHA-512(header). Optional padding to 64/128/207 bytes. Port 256 (private app): the Meshtastic app sees nothing.
  - Team key: made by a room admin of a "Nur Grün" group, sent as encrypted room event `at.stoicranger.comms.mesh_key`
    (accepted only from green room admins); members publish `at.stoicranger.comms.mesh_id` (accepted only from green).
    Renewed every 30 days and on "Funkgerät verloren"; members without server get it over the radio (sealed per
    person, signed by the admin). Old key read for 7 more days. QR join in person (`SRMESH1:` / `SRMESH2:`) for people
    without a Matrix account in that room ("nur Funk" chat).
  - Radio setup through admin messages to the own node: owner `SR-xxxx`, EU_868 Long Fast hop limit 3, no own GPS
    broadcasts, channel 0 "SR" with a 32-byte team channel key, position precision 0. Firmware check (2.5+).
  - Channel choice: first way Server or Funk, automatic fall-back to the radio, per-chat override (Auto / Funk /
    Server). Messages sent over the radio are copied into the Matrix room by their sender when the server is back
    (marker `at.stoicranger.comms.mesh`, shown once).
  - 8 quick tiles per team (admin-editable), SOS over server and radio (repeated every 30 s until 2 receipts, alarm
    without content on the lock screen), radio silence (nothing is sent on any way), receipts, reachability, range
    test (PING/PONG with SNR), radio battery and link-lost warnings.
  - Live location 15 min / 1 h / 8 h / **permanent** (until "Stopp", survives a restart), valid only in the chat where
    it was switched on, banner with Stopp; over the radio at most every 2/5/10/15 min and only after > 50 m movement.
    Team map (server live locations + radio positions + SOS) on the offline map, list with distance and direction.
  - Limits: no background service (the Bluetooth link lives only while SR_Comms runs; the platform-23 build tools
    can't declare a foreground service type); not tested with a real radio; no iPhone yet (Bluefy test planned).
- **0.3.0** (versionCode 3, 2026-12-22): REMARKS #28–#32.
  - Own passcode for the whole app (#31), asked at start and after 30 s in the background; replaces the phone-lock
    prompt. At least 6 characters, never starting with "00". The secret part of the stored state (session, crypto
    store key, trust levels, recovery key) is additionally encrypted with a master key that only the passcode, the
    recovery key or the fingerprint unlocks (PBKDF2-HMAC-SHA256 600,000 / AES-256-GCM, inside the Keystore layer;
    `Lock.java`, `LockCore.java`).
  - Recovery key (Matrix secret storage key, 12 groups of 4): shown once at setup, must be written down. It protects
    an encrypted backup on the Pi (cross-signing keys, trust levels, message key backup). Needed after 3 wrong
    passcodes, after the emergency wipe, after logging out and on a new phone; then everything comes back and other
    members don't have to verify again. "Neuer Wiederherstellungsschlüssel" in the settings.
  - 3 wrong passcodes in a row → only the recovery key opens, then a new passcode (#29). Counted before checking.
  - Emergency wipe "00" + passcode (#30), opt-in with warning: wipes session, keys, encrypted stores, Nextcloud login,
    settings, temp files, fingerprint key and passcode on the phone, and logs the device out on the Pi (finished on
    the next start if offline). Offline maps stay. "00" + wrong passcode = a wrong attempt.
  - Fingerprint unlock optional and switchable off (#32): off = only the passcode opens SR_Comms. Needs the passcode
    once after each phone restart; switches itself off when the phone's fingerprints change (`Bio.java`, as in Field Kit).
  - Vault folder selectable (#28), same as Field Kit's vault folder (default `/Stoic Ranger/vault/`, packages in
    `comms/`); a vault moved in Field Kit is followed through `moved.json`. Takes Field Kit's `vaultFolder` from the
    app link when Field Kit offers it.
  - Update from 0.2.0: recovery key and passcode are set once at the first start; chats and trust levels stay
    (see MIGRATIONS.md).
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
  0.3.0 adds (101 checks in all): recovery key + passcode at setup, lock screen, 3 wrong passcodes → recovery key →
  new passcode, change passcode, "00" wipe (device logged out on the server, nothing left locally), login again with
  the recovery key (cross-signing, trust levels and old messages back), vault folder following `moved.json`.
  `tools/test-lock.sh`: JVM test of the passcode core (`LockCore`, 21 checks).
  0.4.0 adds (126 checks in all) the radio with simulated Meshtastic nodes (one per phone, only hearing their own
  channel key): team key over the encrypted room (fake key from a non-admin ignored), mesh ids, pairing and radio
  setup, text / long text in parts / tiles / direct message over the radio without server, receipts, SOS with
  receipt and end, permanent live position over the radio + team map, range test, radio silence, copy into the room
  when the server is back (no duplicates). `tools/test-mesh.mjs` / `tools/test-mesh-proto.sh`: protobuf codec checked
  against Meshtastic's own .proto files with protobufjs, sealing/opening, signatures, padding, parts (50 checks).
  0.6.0 adds (173 checks in all): Recon calls under the lock screen (positions with asOf, groups + name cache,
  shareState, stop), switch off → locked again, stops taken once, the one-time fingerprint question.
  0.5.0 adds (165 checks in all, `tools/e2e-link.mjs`): the Recon link through `SRC.link` with the Java side stood
  in by `window.SRLinkSim` (consent asked and stored, green groups only, share refused outside green groups and for
  wrong minutes, share 15 min every 30 s, positions of the other member with ISO time/accuracy and never the own,
  shareState, stop, locked, switched off), sighting card through the picker (only green targets, escaped) to the
  other phone, 9-Liner (automatic MGRS position, steppers/chips, draft kept and restored, review, Eilt, plain text,
  receipt, Funk-Ansicht spelled grid, line by line), Lagemeldung, maps sheet with Recon sharing / without consent / uninstalled.
- **Not tested between real apps yet:** the Recon link and the sighting intent need SR Recon 0.1.1 on the same phone
  (signature permission and caller check only work on Android); reading maps from Recon likewise.
- **Not tested with a real Meshtastic radio yet** (Bluetooth pairing, GATT reads, admin messages on real firmware).
- **Not tested on a real phone yet:** the Android shell (passcode lock screen and its Java side, fingerprint prompt, wipe on the phone, camera, notifications with the ntfy
  app, file picker, Nextcloud / Vault packages, map downloads, invite link), and the server on the Pi with Tailscale.
- Taking over SR Field Kit's Nextcloud login needs the same signing key as Field Kit (this debug APK has another).
  Maps come from SR Recon when it is installed and allows it (0.5.0); otherwise they are downloaded from Nextcloud
  `/StoicRanger_Maps/` into SR_Comms.

## Build

```
cd web-src && npm ci && npm run build      # Matrix SDK + Rust crypto (WASM) + QR libs → www/lib (reproducible, pinned)
cd .. && tools/build-debug.sh              # debug APK without Gradle (cloud; needs an API 34 android.jar in $TOOLS); on a PC: ./gradlew assembleRelease
tools/test-all.sh                          # all tests (Docker for the throwaway server)
```

Release builds must be signed with the Stoic Ranger key (same as Field Kit). The keystore never goes into this
repository; `debug.keystore` is made locally and ignored by git.

## Layout

- `server/` – Pi package: `docker-compose.yml`, `homeserver.sr-comms.yaml`, `setup.sh`, `make-config.py`,
  `invite.sh`, `set-retention.sh`, `remove-user.sh`.
- `app/` – Android shell (Java, no lambdas; `Mesh.java` = Bluetooth link to the radio) and the app in
  `app/src/main/assets/www` (`js/app.js`, `js/native.js`, `js/mesh.js` + `js/radio.js` for the radio, `lib/nacl-fast.min.js`,
  0.5.0: `js/link.js` SR Recon link, `js/reports.js` report templates; Java `LinkProvider.java`, `ReconMaps.java`).
- `web-src/` – bundles the npm libraries into `www/lib`. `tools/` – build, icons, docs and tests. `docs/` – guides.
