# SR_Hunting 0.1.2 (Android, package at.stoicranger.hunting)

Lern-App für die Jagdprüfung in Vorarlberg (Österreich). Oberfläche Deutsch. Gebaut am 2026-12-28 auf Manuels Wort
("baue die erste version", Name "SR_Hunting") aus Mockup v2 und den Anforderungen #1-#20 in
`14_jagdpruefung/REMARKS.md`. Nur Android (Manuel 2026-12-28: "brauche nur android"). Noch nicht am Handy getestet.

## Kacheln
1. **Lernfortschritt**: 13 Kapitel des Ordners "Wildes Vorarlberg" (nur Kapitelnamen und Seitenzahlen, kein Inhalt),
   Zieldatum, Seiten pro Tag, Eingabe pro Tag (gelesene Seiten oder aktuelle Seite), Stand pro Kapitel in % und Seiten,
   vor/hinter dem Soll, 2. Durchgang mit zweitem Balken, Lernzeit-Stoppuhr und Lernstatistik.
2. **Prüfungsvorbereitung**: Karteikarten mit Wiederholung (Leitner 0/1/3/7/16/35 Tage) zu den 5 Sachgebieten
   (Jagdverordnung § 12 a-e), eigene Karten, mündliche Prüfungssimulation, Schieß-Tracker, Prüfungsdatum und Checkliste.
3. **Gesetze**: Vorarlberger Jagdgesetz, Jagdverordnung, Waffengesetz 1996, Tierschutzgesetz, Vbg Naturschutzgesetz,
   vollständig aus dem RIS (Stand 28.12.2026), gegliedert, mit Stichworten, Kurzfassungen, Suche und Merkliste.
4. **Wildtiere**: 64 heimische und relevante Arten in 9 Gruppen (jagdbar, ganzjährig geschont, geschützt), Suche,
   Steckbriefe (Bezeichnung, Merkmale, Verbreitung, Lebensraum, Verhalten, Fortpflanzung, Nahrung, Zahnformel, Jagd).
5. **Pflanzen**: Steckbriefe mit Blättern, Blüten, Früchten, Merkmalen, Wurzel-Symbolen, eigene Fotos.
6. **Jägersprache**: 67 Begriffe mit Quiz.
7. **Jagdzeiten**: Schuss- und Schonzeiten nach § 27 Jagdverordnung, heute offen, Randzone.
8. **Kurs**: Kurseinheiten eintragen.

Einstellungen: Hell/Dunkel/Handy, Kacheln sortieren und ausblenden, App-Sperre (Code, Fingerabdruck als Standard,
Wiederherstellungsschlüssel, "00" löscht alles), Excel-Export und -Import (Sicherung vorher), Datensicherung.

## Daten
- Eine verschlüsselte Datei (`db.enc`, AES-GCM, Schlüssel im Android Keystore), vorherige Kopie `db.bak.enc`,
  Sicherungen unter `backups/` vor jedem Import oder Formatwechsel. Daten einer neueren Version öffnen nur lesend.
- Kein Internet, keine Verknüpfung mit anderen Apps. allowBackup aus; Handywechsel wird erkannt (PhoneMove).

## Fotos
Freie Fotos von Wikimedia Commons (CC0, gemeinfrei, CC BY, CC BY-SA). Urheber und Lizenz stehen unter jedem Foto und
gesammelt unter Einstellungen › Über. Alle 64 Wildtiere und 76 der 77 Pflanzen haben ein Foto, dazu Detailfotos (Blätter, Blüten, Früchte, weitere
Merkmale); für 29 Details gab es kein passendes freies Foto (grauer Platzhalter, eigenes Foto möglich).
Ein eigenes Foto ersetzt das mitgelieferte im Steckbrief.

## 0.1.3 (2026-12-28)
- #23 Pflanzen: alle heimischen, wild wachsenden Bäume, Sträucher und Zwergsträucher (77 Arten in 4 Gruppen:
  Nadelbäume, Laubbäume, Sträucher, Zwergsträucher und Kletterpflanzen; `js/gehoelze.js`), mit Steckbrief, Fotos und
  Suche nach deutschem oder lateinischem Namen.
- #24 Lernfortschritt: Tage ohne Lernzeit (Von, Bis, Grund) vorab eintragen; diese Tage zählen nicht für das Soll,
  die Seiten pro Lerntag werden auf die übrigen Tage verteilt. Excel-Export mit Blatt "Ohne Lernzeit".

## 0.1.2 (2026-12-28)
- Steckbriefe für alle 64 Wildtiere und alle 13 Pflanzen (`js/profiles.js`, eigene Lerntexte, Richtwerte), Manuel:
  "Bitte fehlende Steckbriefe erstellen und fehlende bilder ergänzen". Vögel: statt Zahnformel der Hinweis, dass Vögel
  keine Zähne haben.
- Foto der Wildkatze und Detailfotos für die übrigen 8 Pflanzen (33 Fotos, vom Laptop ausgewählt). Kein neues Datenformat.

## 0.1.1 (2026-12-28)
- Alle Fotos, die Manuels Laptop ausgewählt hat (Manuel: "gibt es mit vollständigen bildern eine neue apk version?").
  Geladen über commons.wikimedia.org (thumb.php), auf 720 px verkleinert. Keine Änderung am Datenformat.

## Bauen und Testen
- `node tools/test-app.mjs`: 81 Seitentests (Android-Bridge simuliert und ohne Bridge).
- `bash tools/test-lock.sh`: App-Sperre (JVM).
- `KEYSTORE=<debug.keystore> bash tools/build-debug.sh`: APK ohne Gradle; bricht ab, wenn LambdaMetafactory in der
  classes.dex steht oder die Seite eine Bridge-Methode aufruft, die die App nicht hat.
- Gesetze neu: `python3 tools/laws/make-laws.py <ordner mit RIS-HTML>`. Fotos: `python3 tools/photos/fetch-photos.py`.
