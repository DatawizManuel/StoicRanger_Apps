# SR_Comms — data and migrations

Standing rule: data is never lost. Migrations only add or convert, after a backup.

## On the phone (0.1.0)

| Where | What | Protection |
|---|---|---|
| SharedPreferences `src-state` | page state (0.3.0: secret values sealed with the passcode master key): `session` (server, user id, device id, access token), `storeKey` (key of the crypto store), `levels` (trust levels per user), `prefs` (settings), `lastServer` | every value AES-256-GCM with an Android Keystore key |
| IndexedDB `srcomms-<deviceId>::matrix-sdk-crypto*` | the device's Matrix keys and group keys (Rust crypto store) | encrypted with `storeKey` |
| SharedPreferences `src-nc` | Nextcloud address, user, folder; app password | password AES-256-GCM (Keystore) |
| SharedPreferences `src-push`, `src-shell`, `src-mapdl`, `src-mapnames` | push token/endpoint, server host, lock/keyboard switches, map download job, map names | nothing secret |
| `files/maps/*.pmtiles` | offline maps (Field Kit format) | — |

Chat history is not stored on the phone: it is fetched from the Pi at start and decrypted with the stored keys.
Log out deletes the session, the trust levels and the crypto store. Nothing goes into Android backups.

0.2.0: new key `seenTx` in `src-state` (ids of verification requests already shown, last 300). Nothing converted.
An update from 0.1.0 signed with the Stoic Ranger key installs over it; a differently signed test build must be uninstalled first (log in again, the account stays on the server).

0.3.0 (own passcode, #31): new prefs `src-lock` (passcode and recovery-key copies of the master key, each also
Keystore-encrypted; attempt counter; wipe switch), `src-bio` (fingerprint copy, Keystore key "src-bio" that needs a
fingerprint), `src-wipe` (only while a wipe's server logout is pending). New state key `ssss` (recovery key, sealed).
Conversion when the first passcode is set: the secret values `session`, `storeKey`, `levels`, `seenTx` get a second
layer (master key, prefix `k1:`). Before that, the whole `src-state` is copied to `src-state-bak`; every converted
value is read back and compared; only then the copy is deleted. On any error the copy is put back and nothing changes
(the app asks again). The old `lock` switch in `src-shell` is no longer used (left in place). Nothing else converted.
On the server: the account gets secret storage + a key backup (account data / room_keys), encrypted with the recovery
key; the Pi cannot read them.

0.4.0: new secret state key `mesh` (radio keys, peers, messages, live shares). Nothing converted.

0.5.0: new secret state key `drafts` (report drafts, sealed like the others); new prefs `src-link` (consent for SR
Recon, "Recon asked"); `prefs` gains `rpCall`, `rpFreq`; live shares in `mesh.lives` gain `iv` and `by`
(defaults when missing). Nothing converted. Own map files stay; they are deleted only when the user taps "Eigene Kopien
löschen, die SR Recon hat", and only files with the same size and SHA-256 as Recon's copy. One clean-up: prefs
`src-lock`, `src-state`, `src-state-bak`, `src-nc` are cleared on start ONLY if the Android Keystore no longer holds
the key they are encrypted with (a phone-to-phone copy): they cannot be decrypted by anyone, and left in place they
lock SR_Comms for good. Sign in again, the recovery key restores everything from the Pi.

0.6.0: prefs `src-link` gain `whileLocked` (default on), `groups` (Keystore-encrypted group ids/names/member counts
for SR Recon) and `stops` (share stops from Recon while SR_Comms was not running); `prefs` gains `bioAsked`. Nothing
converted. The "00" wipe and log out now also clear `src-link`.

Future versions: new keys only; `prefs` gains new fields with defaults (`Object.assign(defaults, saved)`).

## On the Pi (server 0.1.0)

`~/sr-comms/.env` (Postgres password, ntfy base URL, ports) and `~/sr-comms/data/` (Synapse config and signing key,
Postgres database, ntfy cache). Back up both together (see the admin guide). Synapse migrates its own database when
its image is updated; back up before every update.

0.4.0 (radio, #37/#36): new secret state key `mesh` in `src-state` (sealed with the passcode master key like
`session`): own radio identity (X25519 + Ed25519 key pairs), team keys per room (current + previous for 7 days),
radio keys of green contacts, people joined by QR, messages that came or went over the radio (last 14 days, at most
200 per chat), positions over the radio, SOS state, live shares to resume. New settings in `prefs`: `meshPrim`,
`meshAuto`, `meshPad`, `silence`, `radioTeam`, `radioAddr`, `posIv`. Nothing is converted; an update from 0.3.0
keeps everything. Live shares running in 0.3.0 are not resumed (they only lived in memory).
On the server: new encrypted room events `at.stoicranger.comms.mesh_key` / `.mesh_id` and the content keys
`at.stoicranger.comms.mesh` / `.sos` / `.tile` in messages; older apps ignore them (radio messages copied into the
room show as normal text).
