/* Writes an example database.xlsx with sheets of all five Stoic Ranger apps, for the tests and to try the dashboard:
   SR Shooting sheets copied from a real file when one is given (else a few example rows), plus example GunSafe,
   Field Kit, Physical Fitness and Daily Thoughts sheets in each app's own layout, a hidden _Deleted list and a
   hidden _StoicRanger sheet. Dates are relative to today. Usage: node tools/make-example.mjs <out.xlsx> [real database.xlsx] */
import fs from 'fs'; import vm from 'vm'; import path from 'path';
const HERE = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const W = {}; W.window = W; vm.createContext(W); vm.runInContext(fs.readFileSync(path.join(HERE, 'www/lib/xlsx.mini.min.js'), 'utf8'), W);
const X = W.XLSX, [out, real] = process.argv.slice(2);
const d = n => { const x = new Date(); x.setDate(x.getDate() - n); return new Date(x.getTime() - x.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const wb = X.utils.book_new(), add = (n, aoa, hidden) => { X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(aoa), n); if (hidden) { wb.Workbook = wb.Workbook || { Sheets: [] }; } };
if (real && fs.existsSync(real)) {
  const r = X.read(fs.readFileSync(real), { type: 'buffer', cellDates: true });
  for (const n of r.SheetNames) X.utils.book_append_sheet(wb, r.Sheets[n], n);
} else {
  add('Weapons', [['ID', 'Name', 'Make', 'Caliber', 'Type', 'Rounds before log', 'Source uid'], ['W-001', 'Test Rifle', 'Tikka', '6.5 Creedmoor', 'Rifle', 100, 'u1'], ['W-002', 'Test Pistol', 'Glock', '9 mm', 'Pistol', 0, 'u2']]);
  add('Barrels', [['ID', 'Weapon ID', 'Barrel', 'Installed', 'Removed', 'Rounds at install', 'Expected life rds'], ['B-001', 'W-001', 'Factory #1', '', '', 100, 3000]]);
  add('Munitions', [['ID', 'Name', 'Caliber', 'Manufacturer'], ['M-001', 'Hornady ELD Match 140', '6.5 Creedmoor', 'Hornady']]);
  add('Trainings', [['ID', 'Date', 'Start', 'Duration h', 'Type', 'Description', 'Trainer / organizer', 'Weapon 1', 'Rounds 1', 'Weapon 2', 'Rounds 2', 'Remarks', 'Source uid'],
    ['TR-0001', d(40), '19:00', 2, 'Live fire', 'Practical shooting', 'plan b', 'Test Pistol', 200, '', '', '', 't1'], ['TR-0002', d(10), '09:00', 3, 'Live fire', 'Long range', '', 'Test Rifle', 40, 'Test Pistol', 100, '', 't2'],
    ['TR-0003', d(3), '18:00', 1, 'Dry fire', 'Dry fire at home', '', 'Test Pistol', 300, '', '', '', 't3']]);
  add('Rounds_Log', [['Date', 'Weapon ID', 'Barrel ID', 'Rounds', 'Note', 'ID', 'Munition ID'], [d(5), 'W-001', '', 20, 'zeroing', 'R-001', 'M-001']]);
}
const has = n => wb.SheetNames.includes(n);
// seeded random numbers, so the example is the same every time (dates stay relative to today)
let seed = 12345; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, gauss = () => { let u = 0; for (let i = 0; i < 6; i++) u += rnd(); return (u - 3) / 0.71; };
if (!has('Datasheets')) {
  const ds = [['ID', 'Date', 'Purpose', 'Rounds', 'Gun', 'Weapon ID', 'Ammunition', 'Munition ID', 'Distance m', 'V0 m/s', 'Hits', 'Source uid'], ['S-001', d(26), 'Test', 5, 'Tikka T3x TAC A1', 'W-001', 'Hornady ELD Match 9.1 g', 'GM-05', 100, 812, 5, 's1']];
  const sh = [['Sheet ID', 'Date', 'Shot', 'X mm', 'Y mm'], ['S-001', d(26), 1, 2, 4], ['S-001', d(26), 2, -6, 1], ['S-001', d(26), 3, 5, -8], ['S-001', d(26), 4, 9, 3], ['S-001', d(26), 5, -2, -3]];
  // groups for the Analysis page: SIG 516 at 100 m (slowly growing with barrel use, Fiocchi a bit tighter than PPU) and Glock G47 at 15 m (shrinking with skill)
  let k = 1;
  for (let n = 480; n >= 30; n -= 21) {
    for (const [w, gun, dist] of [['W-002', 'SIG Sauer 516 Patrol Sport', 100], ['W-004', 'Glock G47 MOS', 15]]) {
      const day = d(n + (w === 'W-004' ? 4 : 0)), p = (480 - n) / 450, id = 'S-A' + String(++k).padStart(3, '0');
      const fio = w === 'W-002' && n < 250 && rnd() > .45, mun = w === 'W-002' ? (fio ? 'GM-04' : 'GM-03') : 'GM-02';
      const mrad = w === 'W-002' ? .4 + .12 * p - (fio ? .06 : 0) + .035 * gauss() : 2.4 - .7 * p + .2 * gauss();
      const es = mrad * dist, pts = []; for (let i = 0; i < 5; i++) { const a = rnd() * 6.283, r = es / 2 * Math.sqrt(rnd()); pts.push([Math.round(r * Math.cos(a)), Math.round(r * Math.sin(a))]); }
      ds.push([id, day, 'Group', 5, gun, w, mun === 'GM-04' ? 'Fiocchi .223 Rem FMJ 4.0 g' : mun === 'GM-03' ? 'PPU .223 Rem FMJ 3.6 g' : 'S&B 9 mm Luger FMJ 8.0 g', mun, dist, Math.round((w === 'W-002' ? (fio ? 942 : 925) : 352) + 6 * gauss()), 5, 'sa' + k]);
      pts.forEach((q, i) => sh.push([id, day, i + 1, q[0], q[1]]));
    }
  }
  add('Datasheets', ds); add('Shots', sh);
}
if (!wb.SheetNames.includes('Drill_Results') || !X.utils.sheet_to_json(wb.Sheets['Drill_Results']).length) {
  const i = wb.SheetNames.indexOf('Drill_Results'); if (i >= 0) { wb.SheetNames.splice(i, 1); delete wb.Sheets['Drill_Results']; }
  add('Drill_Results', [['ID', 'Date', 'Drill ID', 'Drill', 'Weapon ID', 'Mode', 'Time s', 'Hits', 'Shots', 'Points', 'Distance m', 'Pass', 'Training ID', 'Notes', 'Source uid'],
    ['DR-001', d(42), 'bill', 'Bill Drill', 'W-004', 'timed', 2.41, 6, 6, '', 7, 'yes', '', '', 'r1'], ['DR-002', d(62), 'mozambique', 'Failure to Stop', 'W-002', 'timed', 3.1, 3, 3, '', 7, 'yes', '', '', 'r2'],
    ['DR-003', d(62), 'bill', 'Bill Drill', 'W-004', 'timed', 2.55, 5, 6, '', 7, 'no', '', '', 'r3']].concat(
    Array.from({ length: 40 }, (_, i) => { const n = 75 + i * 9, fit = [0, 2, 4].includes(Math.floor(n / 7) % 7) ? 6 : 2; return ['DR-1' + String(i).padStart(2, '0'), d(n), 'bill', 'Bill Drill', 'W-004', 'timed', +(2.35 + n / 1500 - .04 * fit + .08 * gauss()).toFixed(2), 6, 6, '', 7, 'yes', '', '', 'rb' + i]; })));
}
// SR GunSafe (gun-safe/www/js/xlsx.js layout)
add('GS_Owners', [['ID', 'Name', 'Notes', 'Updated'], ['O-001', 'Manuel', '', ''], ['O-002', 'Ines', '', '']]);
add('GS_Guns', [['ID', 'Name', 'Type', 'Caliber', 'Make', 'Model', 'Rounds before log', 'Status', 'Notes', 'Updated'], ['G-001', 'Ruger 10/22', 'Rifle', '.22 LR', 'Ruger', '10/22', 2000, 'Active', '', '']]);
add('GS_Gun_Info', [['Gun ID', 'Owner IDs', 'Also takes calibres'], ['W-002', 'O-001', '5.56 NATO'], ['W-003', 'O-001', '5.56 NATO'], ['W-004', 'O-001', ''], ['W-005', 'O-001; O-002', ''], ['G-001', 'O-002', '']]);
add('GS_Barrels', [['ID', 'Gun ID', 'Barrel', 'Length mm', 'Twist', 'Installed', 'Removed', 'Notes', 'Updated'], ['GB-001', 'G-001', 'Factory', 470, '1:16', '', '', '', '']]);
add('GS_Components', [['ID', 'Gun ID', 'Type', 'Name', 'Fitted', 'Removed', 'Updated']]);
add('GS_Service_Log', [['ID', 'Date', 'Gun ID', 'Kind', 'Cleaning done', 'What was done', 'Changes', 'Updated'],
  ['E-001', d(26), 'W-001', 'Cleaning', 'yes', 'Cleaned after zeroing', '', ''], ['E-002', d(60), 'W-004', 'Cleaning', 'yes', 'Full clean', '', ''],
  ['E-003', d(97), 'W-002', 'Cleaning', 'yes', 'Full clean, gas piston', '', ''], ['E-004', d(27), 'W-004', 'Service', 'no', 'Recoil spring changed', 'Recoil spring', ''],
  ['E-005', d(400), 'W-099', 'Cleaning', 'yes', 'A deleted gun', '', '']]);
add('GS_Munitions', [['ID', 'Name', 'Caliber', 'Manufacturer', 'Notes', 'Updated'], ['GM-01', 'Geco 9 mm Luger FMJ 8.0 g', '9 mm', 'Geco', '', ''], ['GM-03', 'PPU .223 Rem FMJ 3.6 g', '.223 Rem', 'PPU', '', ''],
  ['GM-05', 'Hornady 6.5 CM ELD Match 9.1 g', '6.5 Creedmoor', 'Hornady', '', ''], ['GM-02', 'S&B 9 mm Luger FMJ 8.0 g', '9 mm', 'Sellier & Bellot', '', ''], ['GM-04', 'Fiocchi .223 Rem FMJ 4.0 g', '.223 Rem', 'Fiocchi', '', '']]);
add('GS_Ammo_Moves', [['ID', 'Date', 'Munition ID', 'Kind', 'Rounds', 'Price EUR', 'Shop', 'Purpose', 'Updated'],
  ['A-001', d(280), 'GM-01', 'Purchase', 1000, 279, 'Waffen Lechner', '', ''], ['A-002', d(150), 'GM-01', 'Purchase', 1000, 289, 'Waffen Lechner', '', ''], ['A-003', d(50), 'GM-01', 'Purchase', 1000, 295, 'Online', '', ''],
  ['A-004', d(40), 'GM-01', 'Withdrawal', -200, '', '', 'Given to Ines for a course', ''], ['A-005', d(300), 'GM-03', 'Purchase', 1000, 495, 'Waffen Lechner', '', ''],
  ['A-006', d(32), 'GM-05', 'Purchase', 100, 215, 'Waffen Lechner', '', ''], ['A-007', d(500), 'GM-02', 'Purchase', 500, 135, 'Range shop', '', ''], ['A-008', d(200), 'GM-02', 'Purchase', 500, 140, 'Range shop', '', ''],
  ['A-009', d(260), 'GM-04', 'Purchase', 300, 171, 'Online', '', ''], ['A-010', d(400), 'GM-03', 'Purchase', 500, 240, 'Waffen Lechner', '', '']]);
add('GS_Rounds_Log', [['ID', 'Date', 'Gun ID', 'Munition ID', 'Rounds', 'Note', 'Updated'], ['R-001', d(20), 'G-001', '', 150, 'Plinking', ''], ['R-002', d(45), 'W-004', 'GM-01', 300, 'Club evening', '']]);
// SR Field Kit (field-kit/www/js/sync.js layout)
add('FK_Points', [['Name', 'Latitude', 'Longitude', 'MGRS', 'Source uid'], ['Range 300 m line', 47.2551, 9.611, '32T NT 4590 3475', 'p1'], ['Car park north', 47.2589, 9.6052, '32T NT 4546 3517', 'p2']]);
add('FK_Breathing', [['Date', 'Seconds', 'Minutes']].concat([0, 1, 2, 4, 5, 7, 9, 12, 15, 20].map((n, i) => [d(n), 300 + i * 60, (300 + i * 60) / 60]), Array.from({ length: 480 }, (_, i) => i + 21).filter(() => rnd() > .5).map(n => { const sec = 300 + Math.round(rnd() * 8) * 60; return [d(n), sec, sec / 60]; })));
add('FK_DropWind', [['Key', 'Field', 'Value'], ['pre', 'Load', '6.5 CM ELD Match 140 gr'], ['bModel', 'Drag model', 'G7'], ['bBC', 'BC', 0.326], ['bMV', 'Muzzle velocity m/s', 810], ['bMass', 'Bullet g', 9.07],
  ['bSH', 'Sight height cm', 4.5], ['bZero', 'Zero m', 100], ['bWind', 'Wind km/h', 15], ['bClock', 'Wind from (clock value)', 3], ['bAlt', 'Altitude m', 450], ['bTemp', 'Temperature °C', 15], ['bMax', 'Out to m', 800], ['bStep', 'Step m', 100]]);
add('FK_Settings', [['Key', 'Value'], ['units', 'metric']]);
// SR Physical Fitness (physical-fitness/www/js/xlsx-db.js layout)
add('PF_Settings', [['key', 'value'], ['sessions', 3], ['minutes', 45], ['days', 'Mon, Wed, Fri'], ['drink_goal_ml', 3000], ['start_weight_kg', 84.6]]);
add('PF_Plans', [['id', 'block', 'start', 'status', 'prev', 'assessment', 'created', 'cfgHist', 'base', 'swaps', 'at'], ['pl1', 1, d(140), 'done', '', '', '', 'null', 'null', 'null', ''], ['pl2', 2, d(52), 'active', 'pl1', '', '', 'null', 'null', 'null', '']]);
const sess = [['id', 'plan', 'week', 'sess', 'date', 'done', 'note', 'at']]; let k = 0;
for (let n = 365; n > 52; n--) { const dd = new Date(); dd.setDate(dd.getDate() - n); const wd = (dd.getDay() + 6) % 7, good = [0, 2, 4].includes(Math.floor(n / 7) % 7); if ((wd === 1 || wd === 3 || wd === 5 || (good && wd === 6)) && (good || rnd() > .55)) { k++; sess.push(['s' + k, 'pl1', 1, 1, d(n), 'yes', '', '']); } }
for (let n = 52; n >= 0; n--) { const dd = new Date(); dd.setDate(dd.getDate() - n); const wd = (dd.getDay() + 6) % 7; if ([0, 2, 4].includes(wd) && (n * 7) % 10 !== 3) { k++; sess.push(['s' + k, 'pl2', Math.floor((52 - n) / 7) + 1, wd / 2 + 1, d(n), 'yes', '', '']); } }
add('PF_Sessions', sess);
add('PF_Sets', [['id', 'date', 'plan', 'week', 'sess', 'slot', 'ex', 'exercise', 'set', 'reps', 'kg', 'sec', 'm', 'done', 'at']].concat(
  [['kb-swing', 'Kettlebell swing', 16, 15], ['pullup', 'Pull-up', '', 6], ['goblet', 'Goblet squat', 24, 10], ['pushup', 'Push-up', '', 18]].flatMap(([ex, n, kg, reps], i) => [1, 2, 3, 4].map(s => ['x' + i + s, sess[sess.length - 1][4], 'pl2', 8, 2, i, ex, n, s, reps, kg, '', '', 'yes', '']))));
add('PF_Activities', [['id', 'date', 'type', 'name', 'min', 'km', 'm', 'elev', 'kg', 'hr', 'rpe', 'note', 'at'], ['a1', d(2), 'ruck', 'Ruck', 135, 12.4, '', 310, 15, '', '', '', ''], ['a2', d(6), 'hike', 'Hike', 330, 18.2, '', 900, '', '', '', '', ''], ['a3', d(10), 'run', 'Run', 41, 7.1, '', '', '', '', '', '', '']]);
add('PF_Mobility', [['id', 'date', 'item', 'drill', 'at']].concat([0, 1, 2, 3, 5].map(n => ['m' + n, d(n), 'hips', 'Hip opener', ''])));
add('PF_Drinks', [['id', 'date', 'time', 'ml', 'at'], ['dr1', d(0), '07:30', 500, ''], ['dr2', d(0), '09:15', 250, ''], ['dr3', d(1), '08:00', 2750, '']]);
add('PF_Weight', [['id', 'date', 'kg', 'note', 'at']].concat([360, 330, 300, 270, 240, 210, 180, 150, 120].map((n, i) => ['wo' + i, d(n), +(86.4 - i * .2 + .3 * gauss()).toFixed(1), '', '']), [[90, 84.6], [76, 84.1], [62, 83.9], [48, 83.4], [34, 83.0], [20, 82.9], [13, 82.5], [6, 82.6], [0, 82.3]].map(([n, kg], i) => ['w' + i, d(n), kg, '', ''])));
// SR Daily Thoughts
add('DT_Favourites', [['Quote ID', 'Author', 'Quote', 'Saved at', 'Note'], ['q-epictetus-01', '', '', d(3) + 'T08:00:00.000Z', ''], ['q-seneca-03', '', '', d(12) + 'T08:00:00.000Z', '']]);
// shared hidden sheets
add('_StoicRanger', [['stoic-ranger-database', 1, 'Do not edit']]);
add('_Deleted', [['App', 'Table', 'ID', 'Source uid', 'Label', 'Deleted at', 'Deleted by'], ['GS', 'GS_Service_Log', 'E-005', '', 'Old cleaning', new Date().toISOString(), 'test']]);
wb.Workbook = { Sheets: wb.SheetNames.map(n => ({ name: n, Hidden: /^_/.test(n) ? 1 : 0 })) };
fs.writeFileSync(out, X.write(wb, { type: 'buffer', bookType: 'xlsx' }));
console.log('wrote', out, wb.SheetNames.length, 'sheets');
