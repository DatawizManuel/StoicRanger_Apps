# SR Recon data migrations

## 0.1.5 (format 1, 2027-01-02)
- No data change. New key `rc-dots` (position marks: `[{n, lat, lon, acc, t, route}]`). `settings` gets `mapLight`
  (default true) and `prevTheme`; `settings.theme` may now be `"red"`. Older versions ignore these.

## 0.1.4 (format 1, 2026-12-27)
- No data change. New key `rc-bio-asked` (fingerprint question answered).

## 0.1.3 (format 1, 2026-12-27)
- No data change.

## 0.1.2 (format 1, 2026-12-27): safe phone move
- No data change. On start, files that have no Keystore key on this phone (data, backups, photos) are moved unchanged
  to `files/unreadable-<time>/` (never deleted or overwritten; the "00" wipe removes them). Lock prefs and a
  Nextcloud password without their key are dropped. Native prefs `rc-moved` hold the one-time notice.

## 0.1.1 (format 1, 2026-12-27): one map store
- No data change. New file `files/maps-catalog.json` (plain copy of `sr-maps`: names, regions, file names; no personal
  data) for the map provider, written whenever `sr-maps` changes and on every start. New native prefs `rc-link`
  (`maps.fieldkit`, `maps.comms`, `asked.*`); the "00" wipe removes them, maps stay.

## 0.1.0 (format 1, 2026-12-27): first version
- New app, new data. Nothing to migrate.
- Store: `files/db.enc` (encrypted JSON `{app:"sr-recon", format:1, data:{…}}`), previous copy `db.bak.enc`,
  backups in `files/backups/` (one before every take-over from Field Kit).
- Keys from Field Kit Navigate keep their names and shapes (`sr-pos`, `sr-points`, `sr-decl`, `sr-routes`,
  `sr-route-cur`, `sr-route-auto`, `sr-maps`, `sr-maps-nc`, `sr-maps-cfg`, `sr-map-view`), so taking over is a plain
  add, and a later Field Kit can still read a Recon export.
- Recon keys: `rc-sightings`, `rc-trash`, `rc-seq`, `rc-teams`, `rc-layers`, `rc-consent`, `rc-share-ui`, `rc-export`,
  `rc-took`, `rc-welcome`, `settings`.
- Take over from Field Kit only adds: points matched by uid (or same name and place), routes by id, maps by file name;
  nothing in Recon is replaced, nothing in Field Kit changes.
- Rules for later versions: add or convert only, backup first; data with a higher format opens read-only.
