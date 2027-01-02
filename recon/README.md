# SR Recon 0.1.4 (Android, package at.stoicranger.recon)

Map, routes and a field notebook for sightings, offline. Navigate from SR Field Kit (position & grid, map & routes,
position from two bearings, convert, sun & moon, maps) moved into its own app and combined with the sightings
notebook (Recon REMARKS #1-#8, mockup https://claude.ai/artifact/MX6Zeziwj7jF6FNGefDVpw). Built 2026-12-27 on
Manuel's word ("Build it"). Not yet tested on a phone.

## What is in it
- **Map tab**: offline map (Map Manager files, FK-1/FK-2), layers Sightings / Route / Teams, next waypoint, Quick mark
  (one tap: compass bearing + GPS position), + Sighting.
- **Sighting form**: category (Wildlife, People, Vehicle, Track/sign, Aircraft, Other), count, moving direction, notes,
  own position (GPS or typed MGRS), bearing (live compass, magnetic + declination), distance by estimate, mil relation
  (size / mils) or a second bearing from another spot, object grid computed; photo with stamped grid/time/bearing;
  panorama sketch over a bearing scale.
- **Log tab**: all / not sent / today, detail page (send, edit, navigate to it, show on map, copy position, delete →
  Recently deleted 30 days), export GPX / KML / Excel and "To Map Manager" (GPX into /StoicRanger_Maps/Sightings/ on
  Nextcloud). Every export warns that the file is not encrypted.
- **Send**: sighting card or SALUTE, to SR_Comms (green chats only, from SR_Comms 0.5.0) or Share as text.
- **Route tab** and **Tools tab**: Field Kit Navigate as before; Tools › Teams and Tools › Take over from Field Kit.
- **Teams** (from SR_Comms 0.5.0): 1-8 teams named after the Comms groups, each its own symbol (9), colours may repeat;
  members with bearing/distance and age, old positions faded; Share my position (15 min / 1 h / 8 h; 30 s / 2 min / 10 min).
- **Settings (⋯)**: Phone/Light/Dark, units, app lock (as Field Kit 0.10.0 / SR_Comms), Nextcloud login (or take it
  from Field Kit), linked apps (consent), export folder, recently deleted, delete all data.

## 0.1.5 (2027-01-02): Manuel's field test (Recon REMARKS #18-#23)
- #18 Change a route while following it: Route tab and Navigate view have **Delete next** (asks first) and
  **+ Waypoint** (my position, tap on the map, coordinates or a saved point; goes in before the next waypoint).
  Long press on the map: delete the waypoint under the finger or add one there.
- #19 ◎ asks the GPS for a fresh fix on every tap (before it reused the first fix).
- #20 Every ◎ fix leaves a numbered mark on the map (button ● N shows and manages them). When the route is done,
  Recon offers to save the marks as points of interest, one by one or all, with a name prefix; or keep/clear them.
- #21 **Navigate view** (➤ on the map or in the Route tab): map full screen, screen stays on, follows GPS, overlay top
  left with next waypoint, bearing in ° and mil, distance and distance to go; big buttons Passed / Delete next /
  + Waypoint / ✕ at the bottom. Phone Back leaves it first.
- #22 Setting **Keep the map light in dark mode** (⋯ › Look, on by default): the app turns dark, the map stays in the
  normal light style. Off = the map follows the dark look.
- #23 **Red light**: Look › Red, or the R button on the map to switch quickly (R again goes back to the look before).
  Whole screen red on black, map dark.

: Manuel's test feedback (Recon REMARKS #14-#17)
- **#17 Map Download button did nothing:** the page still checked for the old direct download (`mapDownload`), which
  Recon's app never had, so every tap stopped silently. Downloads now always go through Android's download service,
  and errors show as a message. New `tools/check-bridge.mjs` (run by the build) stops the build when the page calls a
  bridge method the app lacks, or the test bridge fakes one; it finds the 4 old gaps in 0.1.3.
- **#14 Fingerprint is the default unlock:** setting up the app lock ticks "Unlock with fingerprint" (one fingerprint
  confirmation). Locks set up earlier without fingerprint are asked once after an unlock; "Not now" and the switch in
  ⋯ › App lock are remembered and never overridden.
- **#15 Teams without unlocking SR_Comms:** with Comms 0.6.0 (contract v3 §5) teams can be managed and positions seen
  while Comms is locked; Recon shows how old the team data is and asks to open Comms only to start sharing.
- **#16 Maps in Field Kit easy to find:** the empty Map tab and Tools › Maps say when maps are still in SR Field Kit
  (or why Recon can't see them: not allowed, locked) and link to the take-over. Maps now move one file at a time,
  smallest first, so only the largest needs spare room.

## 0.1.3 (2026-12-27): fits SR_Comms 0.5.0
A permanent position share switched on in SR_Comms (`shareState` with `until: null, permanent: true`) shows as
"permanently" instead of a 1970 time. SR_Comms counts as locked 30 s after you leave it; the Teams page says so and
asks you to open SR_Comms. Contract §5 notes both. Tested together with Comms 0.5.0 only in the simulator (Comms #42).

## 0.1.2 (2026-12-27): safe phone move
0.1.0 and 0.1.1 were built against an API 23 android.jar, which silently dropped `dataExtractionRules` from the
manifest: on Android 12+ a phone-to-phone transfer could copy Recon's files without their Keystore keys. Then the app
lock could never be opened (not even with the recovery key) and Recon would have started empty and overwritten the
unreadable data file. 0.1.2 is built against an API 34 android.jar (the rules are in the APK: nothing is transferred),
and `PhoneMove.java` runs first on every start: lock settings without their key are dropped, a Nextcloud password
without its key is dropped, and the data file, backups and photos without their key are moved unchanged into
`files/unreadable-<time>/`. Recon then starts clean and says what happened. A damaged file whose key is present still
opens read-only, as before.

## 0.1.1 (2026-12-27): one map store
Manuel: maps are downloaded and stored once on the phone, every app reads them from there. Recon holds the maps and
gives SR Field Kit and SR_Comms read-only access (provider `at.stoicranger.recon.link`, after "Share maps with …" in
Settings › Linked apps). The take-over moves maps without leaving doubles: Recon copies and checks, then Field Kit
checks Recon's copy (size + SHA-256) and only then removes its own (`navTaken`, needs Field Kit 0.11.0). Free space is
checked first. Contract v2: [LINK-CONTRACT.md](LINK-CONTRACT.md) §3-§4.

## Data and safety
- All Recon data is one JSON document (js/store.js) saved **encrypted** on the phone: AES-256-GCM, key in the Android
  Keystore (`files/db.enc`, previous copy `db.bak.enc`, backups `files/backups/*.enc`). Photos are encrypted the same
  way (`files/photos/<id>.enc`); a photo only leaves encrypted storage when you share it.
- No phone or cloud backup of app data (`allowBackup=false`, data extraction rules exclude everything).
- The app lock is optional (asked on first start): passcode, fingerprint, 3 tries then recovery key, opt-in "00" wipe.
- No camera permission: photos come from the phone's camera app. Location only while Recon is open.
- Data written by a newer Recon opens read-only. A backup is made before taking over from Field Kit.

## Linked apps
Recon only asks; it offers nothing to other apps. Contract: [LINK-CONTRACT.md](LINK-CONTRACT.md).
**Install SR Field Kit before Recon** (as for SR_Comms): the Stoic Ranger link permission is declared by Field Kit, and
Android grants it only to apps installed after it. If Recon was installed first, reinstall Recon.

| Function | Works with today's apps? |
|---|---|
| Take the Nextcloud login over from Field Kit | yes (Field Kit 0.10.0) |
| Take over points, routes, maps from Field Kit | needs **SR Field Kit 0.11.0** (Field Kit REMARKS #33). Until then: maps via Tools › Maps, routes via Route (Nextcloud or GPX), points typed in |
| Field Kit / SR_Comms read maps from Recon (one copy) | needs **SR Field Kit 0.11.0** / **SR_Comms 0.5.0** (Comms #41). Until then each keeps its own |
| Teams layer, Manage teams, Share my position | needs **SR_Comms 0.5.0** (Comms REMARKS #40) |
| Send a sighting card into SR_Comms | needs **SR_Comms 0.5.0** (#40). Until then: Share as text → SR_Comms |

## Build and test (cloud, no Gradle)
```
apt-get update && apt-get install -y aapt apksigner dalvik-exchange ecj android-sdk-platform-23
# API 34 android.jar into $TOOLS (default /home/user/tools), else the manifest loses dataExtractionRules + roundIcon:
curl -Lo /home/user/tools/android.jar https://raw.githubusercontent.com/Sable/android-platforms/master/android-34/android.jar
KEYSTORE=<project files>/03_android/signing/debug.keystore bash recon/tools/build-debug.sh   # fails on LambdaMetafactory
node recon/tools/check-bridge.mjs                # page calls vs. MainActivity bridge
bash recon/tools/test-lock.sh                    # app lock core (JVM)
node recon/tools/test-app.mjs                    # 130 web checks in Chromium with a fake phone bridge
RC_TEST_MAPS=<dir with test.pmtiles> RC_SHOTS=<dir> node recon/tools/test-app.mjs   # + real map drawing, screenshots
```
Test maps: Map Manager `tools/make-test-maps.mjs` (needs geojson-vt@3 and vt-pbf@3).
Signed with the shared Stoic Ranger debug key (certificate SHA-256 0cf09251…2ef8), the same as Field Kit and SR_Comms.

## Phone Back button
Closes what is open first (dialogs, photo, sketch, settings, welcome), then the previous page, then the Map tab; on the
Map tab "Press back again to close", the second Back closes the app. On an unsaved sighting it asks "Discard?" first.
