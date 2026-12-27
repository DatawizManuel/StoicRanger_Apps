# SR Recon link contract (version 1, 2026-12-27)

How SR Recon 0.1.0 talks to SR Field Kit and SR_Comms on the same phone. Recon is the caller only: it offers no
provider of its own. Recon 0.1.0 is built against this contract. Today neither app answers the new calls, so Recon
shows "needs SR Field Kit 0.11.0" / "needs SR_Comms 0.5.0" and uses the fallbacks listed at the end.

Remarks that carry the other side: **Field Kit REMARKS #33** (navData and mapFile, read-only) and
**SR_Comms REMARKS #40** (groups, positions, share, shareState, sighting intent). Neither is built; both wait for
Manuel's word, like every new version.

## 1. Transport

| | Field Kit | SR_Comms |
|---|---|---|
| Provider authority | `at.stoicranger.fieldkit.link` (exists since 0.2.0) | `at.stoicranger.comms.link` (new in 0.5.0) |
| Calls | `ContentResolver.call(uri, method, arg, null)` | same |
| Answer | Bundle with one string `json` | same |
| Files | `openFile("content://at.stoicranger.fieldkit.link/maps/<name>", "r")` | none |
| Intent | none | `at.stoicranger.comms.action.SIGHTING` (new in 0.5.0) |

`arg` is a JSON string or null. Every answer is a JSON object. Errors are `{"error": "<code>"}`:

| Code | Meaning | What Recon shows |
|---|---|---|
| `unknown method` | the app is older than this contract | "needs SR Field Kit 0.11.0" / "needs SR_Comms 0.5.0" |
| `locked` | the app lock (or Comms passcode) is closed | "SR_Comms is locked. Open it once and unlock it." |
| `no-consent` | the user has not allowed Recon in that app yet | "Allow SR Recon in SR_Comms › Settings › Linked apps" |
| `failed` | anything else | "did not answer" |

Recon adds two codes of its own when the call never reaches the other app: `no-provider` (not installed, or no
provider in that version) and `not-permitted` (SecurityException: other signing key, or Recon installed before Field
Kit).

## 2. Who may call (each side checks the caller)

1. **Signature permission.** Every provider method and the intent are guarded by
   `at.stoicranger.permission.LINK` (`protectionLevel="signature"`, declared by SR Field Kit). Only apps signed with the
   same Stoic Ranger key get it. The provider checks `checkCallingPermission` on every call, as Field Kit's
   LinkProvider already does; the Comms activity for the intent checks it with
   `checkCallingOrSelfPermission` / `getCallingActivity` + `PackageManager.checkSignatures(callingPkg, ownPkg)`.
2. **Caller package allowlist.** The new methods answer only `at.stoicranger.recon`
   (`getCallingPackage()`); any other Stoic Ranger app gets `unknown method`.
3. **One-time consent on both sides** (standing rule "link apps only with consent"):
   - In Recon: Settings › Linked apps, or the first time a feature needs the link (Teams page, Take over, Send).
     Recon asks nothing from an app the user has not allowed.
   - In the answering app: the first call from Recon that would hand out data shows a notification / in-app card
     "SR Recon wants to read …" with Allow / Don't allow. Until allowed, data methods answer `no-consent`
     (`status` always answers). The choice can be changed in that app's Settings › Linked apps. Stored in that app's own
     encrypted settings.
4. **No writes into Field Kit.** Field Kit's new methods are read-only. Comms' `share` only switches Comms' own
   position sharing, which Comms already offers in its own UI.

## 3. SR Field Kit (0.11.0, remark #33): read-only

Existing (0.10.0, works today): `status` → `{app:"sr-field-kit", version, link}`, `storage` → `{mode, url, user,
folder, file, changed, password, vaultFolder}`. Recon strips `password` before its page sees it and moves it straight
into its own Keystore-encrypted setting (`Links.adoptStorage`).

New:

`status` → `{"app":"sr-field-kit","version":"0.11.0","link":2}` (link 2 = this contract).

`navData` → everything Navigate holds, as stored in Field Kit's db.json:

```json
{
  "points":  [{"uid":"p-…","name":"Car","lat":47.27,"lon":11.40}],
  "routes":  [{"id":"r-…","name":"Patscherkofel","wps":[{"lat":47.27,"lon":11.40,"name":"Start"}],"ticked":0}],
  "routeCur": "r-…",
  "decl": "4.4",
  "pos": {"lat":47.2692,"lon":11.4041,"src":"GPS","t":1766830000000},
  "mapsCfg": {"folder":"/StoicRanger_Maps/","wifi":true},
  "mapView": {"lat":47.27,"lon":11.40,"zoom":12},
  "maps": [{"id":"innsbruck","name":"Innsbruck","date":"2026-11-01","bbox":[11.2,47.2,11.6,47.35],
            "attribution":"…","base":{"file":"innsbruck.pmtiles","bytes":123456789},
            "terrain":{"file":"innsbruck-terrain.pmtiles","bytes":45678901}}]
}
```

Keys are Field Kit's own `sr-points`, `sr-routes`, `sr-route-cur`, `sr-decl`, `sr-pos`, `sr-maps-cfg`, `sr-map-view`,
`sr-maps`, passed through unchanged (Recon uses the same keys). Nothing secret is in it.

`openFile maps/<name>` (read-only, mode "r" only): one finished map file from Field Kit's `files/maps/`. `<name>` must
be a plain file name that `sr-maps` lists (no `/`, no `..`, no `.part`); anything else → `FileNotFoundException`.
Recon copies it to a `.part` file, checks the PMTiles header, then renames it. Field Kit keeps its copy until Navigate
moves out of Field Kit (#31).

**While Field Kit is locked** (app lock #30 closed): `navData` and `openFile` answer `locked` / throw
`FileNotFoundException("locked")`. `status` still answers, with `"unlocked": false`. `storage` keeps its 0.10.0
behaviour (it already answers SR_Comms while locked; changing it would break Comms 0.4.0); Recon calls `storage` only
after the user tapped "Take the login over".

## 4. SR_Comms (0.5.0, remark #40)

All data methods answer only for **green (verified) groups**, the same rule Comms uses for live positions (#18, #36).

`status` → `{"app":"sr-comms","version":"0.5.0","link":1,"unlocked":true}`

`groups` → `{"groups":[{"id":"!room:server","name":"Team 1","green":true,"members":4}]}`
Only groups the user is in and that are fully verified. Name = the Comms group name (Recon names teams after it).

`positions` (arg `{"groups":["!room:server", …]}`) →

```json
{"positions":[{"group":"!room:server","user":"@anna:server","name":"Anna","lat":47.272,"lon":11.41,
               "acc":8,"t":"2026-12-27T11:30:00Z","via":"lte"}]}
```

The newest position per member and group that Comms has received (Matrix live location or the mesh radio:
`via` = `lte` | `mesh`), at most 8 hours old. Only for the groups in `arg`. The user's own position is not included.
Recon keeps no history: it shows them and forgets them on the next poll (every 20 s while the Teams layer is on).

`shareState` → `{"on":true,"group":"!room:server","until":"2026-12-27T12:00:00Z","interval":120}` or `{"on":false}`

`share` (arg `{"group":"!room:server","minutes":15|60|480,"interval":30|120|600}`) → `{"ok":true}`. `minutes: 0`
stops. Comms then shares exactly as if the user had switched it on in that chat (#36: encrypted, green only, LTE or
mesh). Comms shows its own "sharing" notice as usual. Comms may refuse (`{"ok":false,"reason":"…"}`), for example when
the group is not green.

**Sighting intent.** Recon starts `at.stoicranger.comms.action.SIGHTING` with `setPackage("at.stoicranger.comms")`,
extra `card` (JSON) and `Intent.EXTRA_TEXT` (the same as plain text). Comms opens **its own chat picker with green
chats and groups only**, the user picks and sends there (Recon never picks a recipient and never sends by itself).
`card`:

```json
{"type":"sr-sighting","v":1,"format":"card|salute","n":2,"t":"2026-12-27T11:34:00Z","dtg":"271134ZDEC26",
 "cat":"people","catName":"People","count":3,"move":"NE","notes":"…",
 "obj":{"lat":47.27198,"lon":11.40931,"mgrs":"32T PT 82233 38204"},
 "own":{"lat":47.2692,"lon":11.4041,"mgrs":"32T PT 81848 37883"},
 "brgMag":47.3,"decl":4.5,"dist":500,"distHow":"mil","text":"SIGHTING #2 …"}
```

Photos and sketches are not sent in 0.1.0. Comms 0.5.0 may show `card` as a formatted card; older readers see `text`.

**While Comms is locked** (passcode not entered since the last lock): every data method answers `{"error":"locked"}`
and `status` answers `"unlocked": false`. **No position leaves Comms while it is locked.** `share` answers `locked`
too. The sighting intent opens Comms' lock screen first; after unlocking, the picker. Comms does not unlock itself for
Recon, and Recon never sees the passcode.

## 5. What Recon 0.1.0 does until the updates exist (fallbacks)

| Function | Needs | Until then |
|---|---|---|
| Nextcloud login from Field Kit | nothing new (Field Kit 0.10.0 `storage`) | works today |
| Take over points, routes, maps, declination, last position | Field Kit 0.11.0 (#33) | maps from Nextcloud (Tools › Maps), routes from Nextcloud or GPX import (Route), points typed in |
| Teams layer on the map, Manage teams | SR_Comms 0.5.0 (#40) | Teams page says "needs SR_Comms 0.5.0"; Comms' own team map works |
| Share my position from Recon | SR_Comms 0.5.0 (#40) | switch it on in the Comms chat |
| Send a sighting card to Comms | SR_Comms 0.5.0 (#40) | "Share as text": Android share menu, pick SR_Comms (or any app; Recon warns) |

## 6. Testing

`node recon/tools/test-app.mjs` fakes both apps (`linkApps`, `linkCall`, `linkCopyMap`, `linkSendSighting` in the
test bridge): with an old app it checks the "needs" texts, with a contract app it checks teams, share and take over.
The real link can only be tested on a phone with both updates.
