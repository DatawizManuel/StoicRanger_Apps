# SR GunSafe data migrations

| Data format | App version | Change |
|---|---|---|
| 2 | 0.3.0 | No change to db.json. New key `bioAsked` in the private lock preferences `gs-lock` (missing = not asked yet). Nothing converted. |
| 2 | 0.2.1 | No change to db.json. Lock settings (`gs-lock`) without their Keystore key `gs-lock-ks` (copied by a phone move) are cleared at start; the lock is then off and the data stays. |
| 2 | 0.2.0 | No change to db.json. The app lock lives in the private preferences `gs-lock` (passcode and recovery key copies of the lock key, each also encrypted with the Android Keystore key `gs-lock-ks`; wrong-attempt counter; settings) and the fingerprint key `gs-lock-bio`; none of it is backed up. Nothing is converted; the lock is off until the user turns it on. Going back to 0.1.3 keeps all data (0.1.3 ignores the lock). The opt-in emergency wipe is the one deliberate exception to "never lose device data", only after a warning and the passcode. |
| 2 | 0.1.3 | No change to the data format. |
| 2 | 0.1.2 | Adds tombs (shared _Deleted list), trash (Recently deleted, 30 days) and `updated` on rows. Format 1's local `deleted` [IDs] becomes tombstones (time = moment of the update). Backup `before-format-2-…json` first. 0.1.0/0.1.1 open format-2 data read-only. |
| 1 | 0.1.1 | No change to the data format. |
| 1 | 0.1.0 | First version: `files/db.json` {app: "sr-gunsafe", format: 1, data: {owners, guns, gunInfo, barrels, components, service, munitions, moves, rounds, settings, link, srCache, deleted}}. |

Rules (standing rule 1): migrations only add or convert, a backup is made in `files/backups/` before each one, and
data saved by a newer format opens read-only and is never written. The Nextcloud setting lives in the app's private
preferences, not in db.json.
