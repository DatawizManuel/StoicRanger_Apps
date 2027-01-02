# SR Recon link contract (version 3, 2026-12-27)

How SR Recon talks to SR Field Kit and SR_Comms on the same phone. v1 (Recon 0.1.0): Recon only calls the other
apps. **v2 (Recon 0.1.1): one map store** (Manuel 2026-12-27: "für alle apps mit maps - verhindere mehrfaches
downloaden und laden - ein Speicherort, alle apps greifen darauf zu"): Recon holds the maps and offers them read-only
(§4). Field Kit gets `navTaken` (§3). The SR_Comms section moved from §4 to §5.
**v3 (Recon 0.1.4, Comms 0.6.0, Field Kit 0.12.0):** SR_Comms answers group names, positions and share state while it
is locked (§5, Recon #15 / Comms #44; chats, messages and keys stay locked); Recon moves maps one file at a time with
one `navTaken` per file (§3, Recon #16). Recon 0.1.0 is built against this contract. Today neither app answers the new calls, so Recon
shows "needs SR Field Kit 0.11.0" / "needs SR_Comms 0.5.0" and uses the fallbacks listed at the end.

Remarks that carry the other side: **Field Kit REMARKS #33** (navData and mapFile, read-only) and
**SR_Comms REMARKS #40** (groups, positions, share, shareState, sighting intent) and **#41** (maps from Recon).
Both apps are being built on Manuel's word of 2026-12-27 ("baue alle neuen Versionen mit backlog").

## 1. Transport

| | Field Kit | SR_Comms |
|---|---|---|
| Provider authority | `at.stoicranger.fieldkit.link` (exists since 0.2.0) | `at.stoicranger.comms.link` (new in 0.5.0) |
| Recon's provider (v2) | `at.stoicranger.recon.link`: maps only (§4) | same |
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
4. **No writes into Field Kit.** Field Kit's new methods are read-only; `navTaken` only reports what Recon holds, and
   Field Kit decides itself, after its own check, whether it removes a map copy. Comms' `share` only switches Comms' own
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

`navData` carries `"fp"`: a fingerprint of the data handed out (Field Kit records it).

`navTaken` (v2; arg `{"fp":"<fp from navData>","at":"ISO time","points":N,"routes":N,"maps":["innsbruck.pmtiles", …]}`)
→ `{"ok":true,"deleted":[…],"kept":[…]}`. **v3:** Recon calls it once per map file (`maps` holds one name), right
after that file is copied and recorded, smallest file first, then moves on; with no map file it calls it once with
`maps: []`. Field Kit treats the calls as idempotent and cumulative. So only the largest file needs spare room
(its size + 200 MB). Recon also reads `navData` (cached 60 s) on its Map tab and in Tools › Maps to say how many maps
are still in Field Kit. Before v3 Recon called it once after a take-over; `maps` lists only files Recon now holds
(same name and byte size as Field Kit's). Field Kit then checks **each file itself**: it reads Recon's copy through
`content://at.stoicranger.recon.link/maps/<name>` and compares byte size and SHA-256 with its own copy. Only when they
match does it delete its own copy and read that map from Recon from then on. **Nothing is deleted before that check.**
Hiding Navigate in Field Kit stays Manuel's own confirm step in Field Kit.

**While Field Kit is locked** (app lock #30 closed): `navData` answers `locked`. `status` still answers, with
`"link": 2` and `"unlocked": false`. `openFile maps/<name>` and `navTaken` **also answer while locked** (Field Kit
0.11.0): map files are public map data, `navTaken` only removes duplicates Field Kit has checked itself, and Field
Kit locks 30 s after going to the background, so a long map copy started from Recon would otherwise break off halfway.
`storage` keeps its 0.10.0 behaviour (it already answers SR_Comms while locked; changing it would break Comms 0.4.0);
Recon calls `storage` only after the user tapped "Take the login over".

## 4. One map store: SR Recon holds the maps (v2, Recon 0.1.1)

**Where:** Recon's `files/maps/` (Map Manager files, FK-1 / FK-2, downloaded from `/StoicRanger_Maps/` or moved over
from Field Kit). Each map file is on the phone once.

**Provider** `at.stoicranger.recon.link`:
- `status` → `{"app":"sr-recon","version":"0.1.1","link":2}`
- `maps` → `{"maps":[<sr-maps entries: id, name, date, bbox, attribution, base:{file,bytes}, terrain:{file,bytes}>],
  "files":[{"name":"innsbruck.pmtiles","bytes":123456789,"mtime":1766830000000}]}`
- `openFile content://at.stoicranger.recon.link/maps/<name>`, mode `"r"` only: a real file descriptor, so PMTiles
  range reads can seek. `<name>` = plain `*.pmtiles` name; anything else → `FileNotFoundException`.

**Caller check:** the LINK signature permission (else SecurityException); caller package `at.stoicranger.fieldkit`
or `at.stoicranger.comms` only (others: `unknown method`); and the user's one-time **"Share maps with …"** in Recon
(Settings › Linked apps, or the take-over dialog for Field Kit). Until allowed: `{"error":"no-consent"}` /
`FileNotFoundException("no-consent")`; Recon notes the request and asks the user on its next start or unlock.
Stored in Recon's native prefs `rc-link` (removed by the "00" wipe; the maps themselves are kept).

**While Recon is locked:** maps are still served. They hold public map data only; sightings, points, routes and
settings never leave through this provider.

**The other apps:**
- Recon installed and allowing → read maps from Recon, download none of their own. Their "Download maps" opens Recon's
  Maps page: intent action `at.stoicranger.recon.action.MAPS`. Label maps "from SR Recon".
- Own copies of a map Recon also has: delete only after the size + SHA-256 check above.
- **Recon not installed, or not allowing** (`no-provider` / SecurityException / `no-consent`): keep or download own maps
  as before (Field Kit 0.10.0 behaviour).
- **Recon uninstalled:** Android deletes Recon's files, the maps with them. The other apps notice the missing provider,
  say "Your maps were in SR Recon, which is no longer installed", and offer to download them again from Nextcloud.
  Recon warns when you delete a map that other apps use ("Also gone for SR Field Kit / SR_Comms").

**Take-over without doubles:** Recon skips files it already has (same name and size), checks free space (map size +
200 MB) before copying, copies to `.part`, checks the PMTiles header, renames, then calls `navTaken` (§3). A file
with the same name but another size is not copied; both apps keep theirs and Recon says so.

## 5. SR_Comms (0.5.0, remark #40)

All data methods answer only for **green (verified) groups**, the same rule Comms uses for live positions (#18, #36).

`status` → `{"app":"sr-comms","version":"0.5.0","link":1,"unlocked":true}`; from Comms 0.6.0 (v3):
`{"app":"sr-comms","version":"0.6.0","link":2,"unlocked":bool,"linkWhileLocked":bool,"live":bool}`.
`linkWhileLocked` = the user's switch in Comms (Verknüpfte Apps, default on); false = the old behaviour below.
`live` = Comms has been unlocked since the phone/app started and is running, so it receives and decrypts new
positions; false = only cached data.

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

`shareState` → `{"on":true,"group":"!room:server","until":"2026-12-27T12:00:00Z","interval":120}` or `{"on":false}`;
a permanent share switched on in Comms: `{"on":true,"group":…,"until":null,"permanent":true,"interval":60}` (Comms 0.5.0).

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

**While Comms is locked, with `linkWhileLocked` (v3, Comms 0.6.0):** `groups` answers from a small cache (id, name,
green, members: names only). `positions` answers `{"positions":[…],"asOf":"ISO or null"}`, `asOf` = last successful
sync; with `live` false it is `[]` or the last in-memory snapshot. `shareState` as usual. `share` with `minutes: 0`
always works (stored and applied before any share resumes if Comms is not running); starting a share works when
`live` is true, else `{"error":"locked","needs":"unlock"}`. Chats, messages and keys stay locked; the "00" wipe and
log-out clear the cache. Recon then lets you manage teams, shows "team data from HH:MM", says when Comms is not
running, and asks you to open Comms once only to start sharing.

**While Comms is locked without `linkWhileLocked`** (switch off, or Comms 0.5.0) (passcode not entered since the last lock; Comms 0.5.0 counts as locked 30 s after it went
to the background, like its own relock, open to change for Manuel): every data method answers `{"error":"locked"}`
and `status` answers `"unlocked": false`. **No position leaves Comms while it is locked.** `share` answers `locked`
too. The sighting intent opens Comms' lock screen first; after unlocking, the picker. Comms does not unlock itself for
Recon, and Recon never sees the passcode.

## 6. What Recon does until the updates exist (fallbacks)

| Function | Needs | Until then |
|---|---|---|
| Nextcloud login from Field Kit | nothing new (Field Kit 0.10.0 `storage`) | works today |
| Take over points, routes, maps, declination, last position | Field Kit 0.11.0 (#33) | maps from Nextcloud (Tools › Maps), routes from Nextcloud or GPX import (Route), points typed in |
| Teams layer on the map, Manage teams | SR_Comms 0.5.0 (#40) | Teams page says "needs SR_Comms 0.5.0"; Comms' own team map works |
| Share my position from Recon | SR_Comms 0.5.0 (#40) | switch it on in the Comms chat |
| Send a sighting card to Comms | SR_Comms 0.5.0 (#40) | "Share as text": Android share menu, pick SR_Comms (or any app; Recon warns) |
| Field Kit removes its map copies after the take-over | Field Kit 0.11.0 (#33, navTaken) | Field Kit keeps its copies; Recon says so |
| Field Kit / Comms read maps from Recon | Field Kit 0.11.0, SR_Comms 0.5.0 (#41) | each keeps its own maps |

## 7. Testing

`node recon/tools/test-app.mjs` fakes both apps (`linkApps`, `linkCall`, `linkCopyMap`, `linkSendSighting`, `mapShareState`, `mapShareSet`,
`mapCatalogSet` in the test bridge): with an old app it checks the "needs" texts, with a contract app it checks teams, share and take over.
The real link can only be tested on a phone with both updates.
