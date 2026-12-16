# SR_Comms — data and migrations

Standing rule: data is never lost. Migrations only add or convert, after a backup.

## On the phone (0.1.0)

| Where | What | Protection |
|---|---|---|
| SharedPreferences `src-state` | page state: `session` (server, user id, device id, access token), `storeKey` (key of the crypto store), `levels` (trust levels per user), `prefs` (settings), `lastServer` | every value AES-256-GCM with an Android Keystore key |
| IndexedDB `srcomms-<deviceId>::matrix-sdk-crypto*` | the device's Matrix keys and group keys (Rust crypto store) | encrypted with `storeKey` |
| SharedPreferences `src-nc` | Nextcloud address, user, folder; app password | password AES-256-GCM (Keystore) |
| SharedPreferences `src-push`, `src-shell`, `src-mapdl`, `src-mapnames` | push token/endpoint, server host, lock/keyboard switches, map download job, map names | nothing secret |
| `files/maps/*.pmtiles` | offline maps (Field Kit format) | — |

Chat history is not stored on the phone: it is fetched from the Pi at start and decrypted with the stored keys.
Log out deletes the session, the trust levels and the crypto store. Nothing goes into Android backups.

0.2.0: new key `seenTx` in `src-state` (ids of verification requests already shown, last 300). Nothing converted.
An update from 0.1.0 signed with the Stoic Ranger key installs over it; a differently signed test build must be uninstalled first (log in again, the account stays on the server).

Future versions: new keys only; `prefs` gains new fields with defaults (`Object.assign(defaults, saved)`).

## On the Pi (server 0.1.0)

`~/sr-comms/.env` (Postgres password, ntfy base URL, ports) and `~/sr-comms/data/` (Synapse config and signing key,
Postgres database, ntfy cache). Back up both together (see the admin guide). Synapse migrates its own database when
its image is updated; back up before every update.
