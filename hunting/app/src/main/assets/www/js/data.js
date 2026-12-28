/* SR_Hunting — content that ships with the app (Jagdprüfung Vorarlberg). Own texts, law facts from RIS
   (Jagdgesetz, Jagdverordnung), exam facts from vjagd.at. No content from the binder "Wildes Vorarlberg":
   only its chapter names and page counts (the user's own reading plan). */
'use strict';
window.HU = (function () {
  const CH = [['Wildtierökologie', 345], ['Wildtiergesundheit', 50], ['Wildtierfütterung', 32], ['Jagdpraxis', 40], ['Jagdliches Brauchtum', 13], ['Waffen, Munition und Optik', 48], ['Jagdhundewesen', 42], ['Wildbret und Wildbrethygiene', 50], ['Weidgerechtigkeit: Ethik der Jagd / Jagd und Öffentlichkeit', 13], ['Forst', 91], ['Landwirtschaft', 23], ['Naturschutz', 14], ['Rechtskunde', 12]];

  const AREAS = [
    { id: 'a', short: 'Jagdrecht', name: 'Jagdrechtliche Vorschriften' },
    { id: 'b', short: 'Wildkunde', name: 'Wildkunde und Wildökologie' },
    { id: 'c', short: 'Wald und Natur', name: 'Waldökologie, Wildschadenverhütung, Natur- und Landschaftsschutz' },
    { id: 'd', short: 'Brauchtum und Hund', name: 'Weidgerechtigkeit, jagdliches Brauchtum, Jagdhundehaltung und -führung' },
    { id: 'e', short: 'Waffen', name: 'Jagdwaffen, Munition, Fanggeräte und deren Handhabung' }
  ];

  // Exam dates 2027 (vjagd.at); registration deadline 9 April 2027
  const BEZ = [
    { id: 'B', name: 'Bregenz', dates: '10. bis 14. Mai 2027', d: '2027-05-10' },
    { id: 'BZ', name: 'Bludenz', dates: '18. bis 21. Mai 2027', d: '2027-05-18' },
    { id: 'DO', name: 'Dornbirn', dates: '18. bis 21. Mai 2027', d: '2027-05-18' },
    { id: 'FK', name: 'Feldkirch', dates: '18. bis 21. Mai 2027', d: '2027-05-18' }
  ];
  const DEADLINE = { d: '2027-04-09', t: 'Anmeldeschluss 9. April 2027' };

  const CHECKS = [['Amtlicher Lichtbildausweis', 'Kopie zum Ansuchen (Jagdverordnung § 11)'], ['Erste-Hilfe-Kurs', 'mindestens 16 Stunden, nicht älter als 5 Jahre (§ 11)'], ['Schießnachweis', 'Bestätigung der Vorarlberger Jägerschaft, nicht älter als 3 Jahre (§ 13)'], ['Ansuchen abgeschickt', 'schriftlich bei der Bezirkshauptmannschaft, bis 9. April 2027']];

  // Base card set: id stays fixed forever (learning progress is stored by id)
  const CARDS = [
    // a) Jagdrecht
    { id: 'a01', a: 'a', q: 'Was musst du dem Ansuchen um Zulassung zur Jagdprüfung beilegen?', pts: ['Kopie einer amtlichen Bescheinigung über die Identität', 'Bestätigung über einen Erste-Hilfe-Kurs von mindestens 16 Stunden', 'Der Kurs darf nicht älter als 5 Jahre sein'], src: 'Jagdverordnung § 11' },
    { id: 'a02', a: 'a', q: 'Wie läuft die Jagdprüfung ab?', pts: ['Theoretischer Teil mündlich und kommissionell', 'Höchstens eine Stunde je Prüfungswerber, nicht öffentlich', 'Praktischer Teil: Handhabung der Jagdwaffen auf einer Schießstätte', 'Entfällt mit Bestätigung der Jägerschaft über Schießübungen in den letzten 3 Jahren'], src: 'Jagdverordnung § 13' },
    { id: 'a03', a: 'a', q: 'Welche Sachgebiete umfasst der Prüfungsstoff?', pts: ['a) Jagdrechtliche Vorschriften', 'b) Wildkunde und Wildökologie', 'c) Waldökologie, Wildschäden, Natur- und Landschaftsschutz', 'd) Weidgerechtigkeit, Brauchtum, Jagdhunde', 'e) Jagdwaffen, Munition, Fanggeräte'], src: 'Jagdverordnung § 12' },
    { id: 'a04', a: 'a', q: 'Was gilt, wenn du die Prüfung nicht bestehst?', pts: ['Nur ein Sachgebiet nicht bestanden: nur dieses wiederholen', 'Frühestens nach einem Monat (ein Sachgebiet) oder drei Monaten (ganze Prüfung)', 'Höchstens zweimal wiederholen', 'Zwischen erster und zweiter Wiederholung mindestens ein Jahr'], src: 'Jagdverordnung § 14' },
    { id: 'a05', a: 'a', q: 'Wann beginnt und endet das Jagdjahr?', pts: ['Beginn 1. April', 'Ende 31. März'], src: 'Jagdgesetz § 5' },
    { id: 'a06', a: 'a', q: 'Welche Voraussetzungen brauchst du für eine Jagdkarte?', pts: ['Jagdliche Eignung (bestandene Jagdprüfung)', 'Jagdliche Verlässlichkeit', 'Jagdhaftpflichtversicherung für die Dauer der Gültigkeit', 'Ausgestellt für ein bis sechs Jagdjahre, gilt im ganzen Land'], src: 'Jagdgesetz §§ 24 bis 26' },
    { id: 'a07', a: 'a', q: 'Wie hoch ist die Mindestversicherungssumme der Jagdhaftpflichtversicherung?', pts: ['726.728 Euro'], src: 'Jagdverordnung § 9' },
    { id: 'a08', a: 'a', q: 'Mit wem ist das Jagdrecht verbunden und wer verfügt darüber?', pts: ['Mit dem Eigentum an Grund und Boden', 'Umfasst das Recht, Wild zu hegen, zu jagen und sich anzueignen', 'Eigenjagdgebiet: der Grundeigentümer', 'Alle anderen Flächen: die Jagdgenossenschaft'], src: 'Jagdgesetz § 2' },
    { id: 'a09', a: 'a', q: 'Wann dürfen Gämsen bejagt werden?', pts: ['1. August bis 31. Dezember', 'Böcke, Geißen und Kitze', 'Anfangs- und Endtag eingeschlossen'], src: 'Jagdverordnung § 27' },
    { id: 'a10', a: 'a', q: 'Nenne die Schusszeiten beim Rehwild.', pts: ['Mehrjährige Böcke 1. Juni bis 15. Oktober', 'Schmalgeißen, Bockjährlinge, nichtführende Geißen 1. Mai bis 31. Dezember', 'Führende Geißen und Kitze 16. August bis 31. Dezember'], src: 'Jagdverordnung § 27' },
    { id: 'a11', a: 'a', q: 'Nenne die Schusszeiten beim Rotwild (außerhalb der Randzonen).', pts: ['Hirsche I und IIb 16. August bis 15. November', 'Hirsche III 16. August bis 30. November', 'Schmaltiere, nichtführende Tiere, Schmalspieße 1. Juni bis 31. Dezember', 'Führende Tiere und Kälber 1. Juli bis 31. Dezember'], src: 'Jagdverordnung § 27' },
    { id: 'a12', a: 'a', q: 'Was gilt für Rotwild in den Randzonen?', pts: ['Tiere und Kälber 16. Juni bis 15. Jänner', 'Schmaltiere und Schmalspießer 16. Mai bis 15. Jänner', 'Regionshirsche (I und IIb) 16. August bis 30. November, höchstens einer pro 4.000 ha Randzone'], src: 'Jagdverordnung § 27 Abs. 3' },
    { id: 'a13', a: 'a', q: 'Welches Haarwild ist ganzjährig zu schonen?', pts: ['Hirsche der Klasse IIa', 'Hermelin, kleines Wiesel, Baummarder, Iltis', 'Fischotter, Wildkatze', 'Luchs, Wolf, Bär'], src: 'Jagdverordnung § 26' },
    { id: 'a14', a: 'a', q: 'Welches Federwild hat eine Schusszeit?', pts: ['Schneehühner, Fasane', 'Ringel- und Türkentauben, Waldschnepfen', 'Stock-, Krick-, Tafel- und Reiherenten', 'Blässhühner, Lachmöwen, Höckerschwäne'], src: 'Jagdverordnung § 27' },
    { id: 'a15', a: 'a', q: 'Was gilt in Vorarlberg als Wild?', pts: ['Haarwild: Schalenwild, Hasen, Murmeltier, Bisamratte, Raubwild', 'Großraubwild: Luchs, Wolf, Bär', 'Federwild: Raufußhühner, Tauben, Schnepfen, Wasservögel, Greifvögel, Eulen, Rabenvögel und andere'], src: 'Jagdverordnung § 1' },
    { id: 'a16', a: 'a', q: 'Nach welchen Grundsätzen ist die Jagd auszuüben?', pts: ['Schutzwirkung des Waldes nicht schmälern', 'Natur- und Landschaftsschutz wahren', 'Land- und Forstwirtschaft möglichst wenig beeinträchtigen', 'Artenreichen, gesunden Wildbestand erhalten'], src: 'Jagdgesetz § 3' },
    { id: 'a17', a: 'a', q: 'Gilt das Tierschutzgesetz bei der Jagd?', pts: ['Nicht für die Ausübung der Jagd', 'Aber Haltung und Ausbildung von Jagdhunden gelten nicht als Jagdausübung, dafür gilt es'], src: 'Tierschutzgesetz § 3 Abs. 4' },
    { id: 'a18', a: 'a', q: 'Wann dürfen Murmeltiere und Hasen bejagt werden?', pts: ['Murmeltiere 16. August bis 30. September', 'Feld- und Schneehasen 1. Oktober bis 15. Jänner'], src: 'Jagdverordnung § 27' },
    // b) Wildkunde
    { id: 'b01', a: 'b', q: 'Was versteht man beim Rehwild unter der Keimruhe?', pts: ['Brunft Mitte Juli bis Mitte August', 'Das befruchtete Ei ruht und entwickelt sich erst ab etwa Dezember weiter', 'Setzzeit Mai und Juni'], src: 'Wildkunde' },
    { id: 'b02', a: 'b', q: 'Wie sprichst du das Alter einer Gams an?', pts: ['Beide Geschlechter tragen Krucken', 'Krucken werden nicht abgeworfen', 'Jahresringe an den Krucken zählen'], src: 'Wildkunde' },
    { id: 'b03', a: 'b', q: 'Was unterscheidet Geweih und Hörner?', pts: ['Geweih: Knochen, wird jedes Jahr abgeworfen (Hirsche, Rehbock)', 'Beim Rehbock heißt es Gehörn, ist aber ein Geweih', 'Hörner: Hornscheide auf Knochenzapfen, wachsen weiter, kein Abwurf (Gams, Steinwild)'], src: 'Wildkunde' },
    { id: 'b04', a: 'b', q: 'Nenne die Zahnformel des Rotwilds.', pts: ['Oberkiefer 0 · 1 · 3 · 3', 'Unterkiefer 3 · 1 · 3 · 3', '34 Zähne', 'Die oberen Eckzähne sind die Grandeln'], src: 'Wildkunde' },
    { id: 'b05', a: 'b', q: 'Wann ist die Brunft bei Rotwild, Gams und Steinwild?', pts: ['Rotwild Mitte September bis Mitte Oktober', 'Gams November und Dezember', 'Steinwild Dezember und Jänner'], src: 'Wildkunde' },
    { id: 'b06', a: 'b', q: 'Wie ist der Magen eines Wiederkäuers aufgebaut?', pts: ['Pansen', 'Netzmagen', 'Blättermagen', 'Labmagen'], src: 'Wildkunde' },
    { id: 'b07', a: 'b', q: 'Was ist der Unterschied zwischen Reh und Rotwild bei der Äsung?', pts: ['Reh: Konzentratselektierer, wählt Knospen, Triebe, Kräuter', 'Rotwild: Mischäser, frisst auch Gras und viel Rohfaser', 'Rotwild schält im Winter auch Rinde'], src: 'Wildkunde' },
    { id: 'b08', a: 'b', q: 'Wie lebt das Murmeltier?', pts: ['In Familienverbänden auf Almen', 'Warnt mit einem Pfiff', 'Winterschlaf etwa von Oktober bis April'], src: 'Wildkunde' },
    { id: 'b09', a: 'b', q: 'Woran erkennst du einen Luchs?', pts: ['Pinselohren und Backenbart', 'Kurzer Stummelschwanz mit schwarzer Spitze', 'Geflecktes Fell', 'Runde Trittsiegel ohne Krallenabdruck'], src: 'Wildkunde' },
    { id: 'b10', a: 'b', q: 'Wie lebt ein Wolfsrudel?', pts: ['Meist eine Familie: Elternpaar mit den Jungen der letzten ein bis zwei Jahre', 'Jungwölfe wandern ab und legen weite Strecken zurück', 'Reviere in Mitteleuropa etwa 150 bis 350 km²'], src: 'Wildkunde' },
    { id: 'b11', a: 'b', q: 'Wann setzt das Rotwild und wie lange trägt es?', pts: ['Tragzeit etwa 34 Wochen', 'Setzzeit Mai und Juni', 'Meist ein Kalb'], src: 'Wildkunde' },
    { id: 'b12', a: 'b', q: 'Wie erkennst du am Spiegel Bock oder Geiß beim Reh im Winter?', pts: ['Geiß: Spiegel herzförmig, mit Schürze (Haarbüschel)', 'Bock: Spiegel nierenförmig, ohne Schürze'], src: 'Wildkunde' },
    // c) Wald und Natur
    { id: 'c01', a: 'c', q: 'Welche Schäden kann Schalenwild im Wald anrichten?', pts: ['Verbiss an Knospen und Trieben, vor allem am Leittrieb', 'Schälen der Rinde (vor allem Rotwild)', 'Fegen und Schlagen beim Abstreifen des Bastes und Markieren'], src: 'Waldökologie' },
    { id: 'c02', a: 'c', q: 'Wozu dienen Vergleichsflächen und wie viele gibt es?', pts: ['Gezäunte und ungezäunte Fläche vergleichen', 'Zeigen den Einfluss des Schalenwilds auf die Waldverjüngung', 'Mindestens 45 je Wildregion, Laufzeit 9 bis 12 Jahre'], src: 'Jagdverordnung § 37' },
    { id: 'c03', a: 'c', q: 'Welche Wurzeltypen haben Fichte, Tanne und Buche?', pts: ['Fichte: Flachwurzler, anfällig für Windwurf', 'Tanne: Pfahlwurzler, sturmfest', 'Buche: Herzwurzler'], src: 'Waldökologie' },
    { id: 'c04', a: 'c', q: 'Was leistet der Schutzwald?', pts: ['Schutz vor Lawinen und Steinschlag', 'Schutz vor Muren, Erosion und Hochwasser', 'Braucht laufend Verjüngung, die Wildverbiss verhindern kann'], src: 'Waldökologie' },
    { id: 'c05', a: 'c', q: 'Warum ist die Weißtanne für Jagd und Wald so wichtig?', pts: ['Tiefe Pfahlwurzel, stabilisiert den Bergwald', 'Sehr beliebte Winteräsung, stark verbissgefährdet', 'Zu viel Verbiss führt zur Entmischung des Waldes'], src: 'Waldökologie' },
    { id: 'c06', a: 'c', q: 'Was sind Wildruhezonen?', pts: ['Gebiete, in denen das Wild Ruhe braucht, vor allem im Winter', 'Betreten zu bestimmten Zeiten untersagt', 'Kennzeichnung mit Hinweistafeln samt Beginn und Ende der Ruhezeit'], src: 'Jagdgesetz, Jagdverordnung § 24' },
    { id: 'c07', a: 'c', q: 'Woran erkennst du Verbiss durch Schalenwild?', pts: ['Ausgefranste, gequetschte Bissstelle (keine oberen Schneidezähne)', 'Glatter, schräger Schnitt deutet auf Hase oder Nager'], src: 'Waldökologie' },
    { id: 'c08', a: 'c', q: 'Was sind die Ziele des Naturschutzes in Vorarlberg?', pts: ['Funktionsfähigkeit des Naturhaushalts sichern', 'Tier- und Pflanzenwelt samt Lebensräumen erhalten', 'Vielfalt, Eigenart und Schönheit der Landschaft bewahren'], src: 'Naturschutzgesetz § 2' },
    // d) Brauchtum und Hund
    { id: 'd01', a: 'd', q: 'Was ist der letzte Bissen?', pts: ['Ein Bruch wird dem erlegten Schalenwild in den Äser gelegt', 'Letzte Ehre für das Stück'], src: 'Jagdliches Brauchtum' },
    { id: 'd02', a: 'd', q: 'Was ist der Schützenbruch?', pts: ['Bruch für den Erleger', 'Mit Schweiß des Stückes benetzt, auf dem Hut überreicht', 'Rechts am Hut getragen'], src: 'Jagdliches Brauchtum' },
    { id: 'd03', a: 'd', q: 'Was tust du, wenn das Stück nach dem Schuss nicht im Feuer liegt?', pts: ['Anschuss merken und verbrechen, nicht zertreten', 'Ruhe bewahren, nicht sofort nachgehen', 'Nachsuche mit einem brauchbaren Schweißhund'], src: 'Jagdhundewesen' },
    { id: 'd04', a: 'd', q: 'Was bedeutet Weidgerechtigkeit?', pts: ['Ungeschriebene und geschriebene Regeln für die Jagd', 'Achtung vor dem Wild als Mitgeschöpf, kein unnötiges Leid', 'Sicherheit für Menschen', 'Faires Verhalten gegenüber Mitjägern, Grundbesitzern und Öffentlichkeit'], src: 'Weidgerechtigkeit' },
    { id: 'd05', a: 'd', q: 'Nenne Gruppen von Jagdhunden mit Beispielen.', pts: ['Schweißhunde: Hannoverscher, Bayerischer Gebirgsschweißhund', 'Vorstehhunde: zum Beispiel Deutsch Drahthaar', 'Stöberhunde, Erdhunde (Dackel, Terrier)', 'Apportierhunde (Retriever)'], src: 'Jagdhundewesen' },
    { id: 'd06', a: 'd', q: 'Was heißt Totverbellen und Verweisen?', pts: ['Totverbellen: Der Hund bleibt beim gefundenen Stück und gibt Laut', 'Verweisen: Der Hund kehrt zum Führer zurück und führt ihn zum Stück'], src: 'Jagdhundewesen' },
    { id: 'd07', a: 'd', q: 'Wie wird die Strecke gelegt?', pts: ['Wild auf die rechte Körperseite', 'Nach Wildarten geordnet, Schalenwild vorne', 'Nicht über die Strecke steigen'], src: 'Jagdliches Brauchtum' },
    { id: 'd08', a: 'd', q: 'Wann ist der Hubertustag?', pts: ['3. November', 'Hubertus gilt als Schutzpatron der Jäger'], src: 'Jagdliches Brauchtum' },
    // e) Waffen
    { id: 'e01', a: 'e', q: 'Nenne die Grundregeln der sicheren Waffenhandhabung.', pts: ['Jede Waffe gilt als geladen', 'Mündung immer in eine sichere Richtung', 'Finger erst zum Schuss an den Abzug', 'Kugelfang und Hintergrund vor dem Schuss prüfen'], src: 'Waffenkunde' },
    { id: 'e02', a: 'e', q: 'Was unterscheidet eine Büchse von einer Flinte?', pts: ['Büchse: gezogener Lauf, Einzelgeschoss', 'Flinte: glatter Lauf, Schrot', 'Aus der Flinte auch Flintenlaufgeschoss möglich'], src: 'Waffenkunde' },
    { id: 'e03', a: 'e', q: 'Was bedeutet die Angabe 7 x 64?', pts: ['7 mm Kaliber', '64 mm Hülsenlänge'], src: 'Waffenkunde' },
    { id: 'e04', a: 'e', q: 'Nenne kombinierte Jagdwaffen.', pts: ['Bockbüchsflinte: ein Büchsen- und ein Flintenlauf übereinander', 'Drilling: zwei Flinten- und ein Büchsenlauf', 'Doppelbüchse und Bergstutzen'], src: 'Waffenkunde' },
    { id: 'e05', a: 'e', q: 'Wie weit kann ein Büchsengeschoss fliegen?', pts: ['Mehrere Kilometer', 'Darum nur mit sicherem Kugelfang schießen', 'Nie gegen den Horizont schießen'], src: 'Waffenkunde' },
    { id: 'e06', a: 'e', q: 'Was sind Schusswaffen der Kategorie C?', pts: ['Alle Schusswaffen, die nicht zu Kategorie A oder B gehören', 'Typisch: Büchsen und Flinten für die Jagd'], src: 'Waffengesetz § 30' },
    { id: 'e07', a: 'e', q: 'Wie verwahrst du Waffen und Munition?', pts: ['Sicher, so dass Unbefugte keinen Zugriff haben', 'Am besten getrennt von der Munition', 'Im Fahrzeug nie unbeaufsichtigt und geladen'], src: 'Waffengesetz § 15' },
    { id: 'e08', a: 'e', q: 'Was prüfst du vor dem Schuss?', pts: ['Wild sicher angesprochen (Art, Geschlecht, Alter, Schusszeit)', 'Sicherer Kugelfang, niemand gefährdet', 'Entfernung und Schusswinkel passen zur Waffe und zum Können'], src: 'Weidgerechtigkeit, Waffenkunde' }
  ];

  // § 27 Jagdverordnung (RIS, Fassung 28.12.2026), Anfangs- und Endtag eingeschlossen
  const SEASONS = [
    ['Rotwild', 'Hirsche Klasse I und IIb', '16.08.', '15.11.'], ['Rotwild', 'Hirsche Klasse III', '16.08.', '30.11.'], ['Rotwild', 'Schmaltiere, nichtführende Tiere, Schmalspieße', '01.06.', '31.12.'], ['Rotwild', 'Führende Tiere und Kälber', '01.07.', '31.12.'],
    ['Rehwild', 'Mehrjährige Böcke', '01.06.', '15.10.'], ['Rehwild', 'Schmalgeißen, Bockjährlinge, nichtführende Geißen', '01.05.', '31.12.'], ['Rehwild', 'Führende Geißen und Kitze', '16.08.', '31.12.'],
    ['Gamswild', 'Böcke, Geißen, Kitze', '01.08.', '31.12.'], ['Steinwild', 'Böcke, Geißen, Kitze', '01.08.', '15.12.'], ['Murmeltier', 'Murmeltiere', '16.08.', '30.09.'],
    ['Hasen', 'Feld- und Schneehasen', '01.10.', '15.01.'], ['Fuchs', 'Jungfüchse', '01.05.', '28.02.'], ['Fuchs', 'Füchse', '01.07.', '28.02.'], ['Dachs', 'Jungdachse', '01.05.', '31.01.'], ['Dachs', 'Dachse', '01.07.', '31.01.'], ['Marder', 'Haus- oder Steinmarder', '01.09.', '28.02.'],
    ['ganzjährig', 'Schwarzwild, Bisamratten, Marderhunde, Waschbären', '01.04.', '31.03.'],
    ['Federwild', 'Schneehühner', '01.10.', '31.12.'], ['Federwild', 'Fasane', '21.09.', '31.01.'], ['Federwild', 'Ringeltauben', '01.09.', '31.01.'], ['Federwild', 'Türkentauben', '21.10.', '31.01.'], ['Federwild', 'Waldschnepfen', '11.09.', '31.01.'], ['Federwild', 'Stock-, Krick-, Tafel- und Reiherenten', '01.09.', '31.01.'], ['Federwild', 'Blässhühner', '21.09.', '31.01.'], ['Federwild', 'Lachmöwen', '01.09.', '31.12.'], ['Federwild', 'Höckerschwäne', '01.09.', '30.09.']
  ];
  const RANDZONE = [['Tiere und Kälber', '16.06.', '15.01.'], ['Schmaltiere und Schmalspießer', '16.05.', '15.01.'], ['Regionshirsche (Klasse I und IIb), höchstens einer pro 4.000 ha Randzone', '16.08.', '30.11.']];

  // Wildtiere: [key, Name, wissenschaftlicher Name, Status, Schusszeit-Zeilen (Index in SEASONS)]
  // Status: 'sz' Wild mit Schusszeit, 'gs' Wild, ganzjährig geschont (§ 26), 'w' Wild ohne Schusszeit in § 27, 'nw' kein Wild nach § 1
  const WILD = [
    { name: 'Schalenwild', items: [['rot', 'Rotwild', 'Cervus elaphus', 'sz', [0, 1, 2, 3]], ['gams', 'Gamswild', 'Rupicapra rupicapra', 'sz', [7]], ['reh', 'Rehwild', 'Capreolus capreolus', 'sz', [4, 5, 6]], ['stein', 'Steinwild', 'Capra ibex', 'sz', [8]], ['schwarz', 'Schwarzwild', 'Sus scrofa', 'sz', [16]]] },
    { name: 'Großraubwild', items: [['wolf', 'Wolf', 'Canis lupus', 'gs', []], ['luchs', 'Luchs', 'Lynx lynx', 'gs', []], ['baer', 'Braunbär', 'Ursus arctos', 'gs', []]] },
    { name: 'Raubwild', items: [['fuchs', 'Fuchs', 'Vulpes vulpes', 'sz', [11, 12]], ['dachs', 'Dachs', 'Meles meles', 'sz', [13, 14]], ['marder', 'Steinmarder', 'Martes foina', 'sz', [15]], ['baummarder', 'Baummarder', 'Martes martes', 'gs', []], ['iltis', 'Iltis', 'Mustela putorius', 'gs', []], ['hermelin', 'Hermelin', 'Mustela erminea', 'gs', []], ['wiesel', 'Mauswiesel', 'Mustela nivalis', 'gs', []], ['otter', 'Fischotter', 'Lutra lutra', 'gs', []], ['wildkatze', 'Wildkatze', 'Felis silvestris', 'gs', []], ['schakal', 'Goldschakal', 'Canis aureus', 'w', []], ['marderhund', 'Marderhund', 'Nyctereutes procyonoides', 'sz', [16]], ['waschbaer', 'Waschbär', 'Procyon lotor', 'sz', [16]]] },
    { name: 'Hasen und Nagetiere', items: [['murmel', 'Murmeltier', 'Marmota marmota', 'sz', [9]], ['feldhase', 'Feldhase', 'Lepus europaeus', 'sz', [10]], ['schneehase', 'Schneehase', 'Lepus timidus', 'sz', [10]], ['bisam', 'Bisamratte', 'Ondatra zibethicus', 'sz', [16]], ['biber', 'Biber', 'Castor fiber', 'nw', []]] },
    { name: 'Raufußhühner und Hühnervögel', items: [['auer', 'Auerwild', 'Tetrao urogallus', 'gs', []], ['birk', 'Birkwild', 'Lyrurus tetrix', 'gs', []], ['hasel', 'Haselwild', 'Tetrastes bonasia', 'gs', []], ['schneehuhn', 'Alpenschneehuhn', 'Lagopus muta', 'sz', [17]], ['steinhuhn', 'Steinhuhn', 'Alectoris graeca', 'gs', []], ['rebhuhn', 'Rebhuhn', 'Perdix perdix', 'gs', []], ['wachtel', 'Wachtel', 'Coturnix coturnix', 'gs', []], ['fasan', 'Fasan', 'Phasianus colchicus', 'sz', [18]]] },
    { name: 'Greifvögel', items: [['steinadler', 'Steinadler', 'Aquila chrysaetos', 'gs', []], ['bartgeier', 'Bartgeier', 'Gypaetus barbatus', 'gs', []], ['bussard', 'Mäusebussard', 'Buteo buteo', 'gs', []], ['habicht', 'Habicht', 'Accipiter gentilis', 'gs', []], ['sperber', 'Sperber', 'Accipiter nisus', 'gs', []], ['rotmilan', 'Rotmilan', 'Milvus milvus', 'gs', []], ['wanderfalke', 'Wanderfalke', 'Falco peregrinus', 'gs', []], ['turmfalke', 'Turmfalke', 'Falco tinnunculus', 'gs', []]] },
    { name: 'Eulen', items: [['uhu', 'Uhu', 'Bubo bubo', 'gs', []], ['waldkauz', 'Waldkauz', 'Strix aluco', 'gs', []], ['raufusskauz', 'Raufußkauz', 'Aegolius funereus', 'gs', []], ['sperlingskauz', 'Sperlingskauz', 'Glaucidium passerinum', 'gs', []]] },
    { name: 'Wasservögel', items: [['ente', 'Stockente', 'Anas platyrhynchos', 'sz', [22]], ['krickente', 'Krickente', 'Anas crecca', 'sz', [22]], ['tafelente', 'Tafelente', 'Aythya ferina', 'sz', [22]], ['reiherente', 'Reiherente', 'Aythya fuligula', 'sz', [22]], ['saeger', 'Gänsesäger', 'Mergus merganser', 'gs', []], ['schwan', 'Höckerschwan', 'Cygnus olor', 'sz', [25]], ['blesshuhn', 'Blässhuhn', 'Fulica atra', 'sz', [23]], ['reiher', 'Graureiher', 'Ardea cinerea', 'gs', []], ['kormoran', 'Kormoran', 'Phalacrocorax carbo', 'gs', []], ['moewe', 'Lachmöwe', 'Chroicocephalus ridibundus', 'sz', [24]]] },
    { name: 'Tauben, Schnepfen, Rabenvögel', items: [['ringeltaube', 'Ringeltaube', 'Columba palumbus', 'sz', [19]], ['tuerkentaube', 'Türkentaube', 'Streptopelia decaocto', 'sz', [20]], ['schnepfe', 'Waldschnepfe', 'Scolopax rusticola', 'sz', [21]], ['kolkrabe', 'Kolkrabe', 'Corvus corax', 'gs', []], ['kraehe', 'Rabenkrähe', 'Corvus corone', 'gs', []], ['elster', 'Elster', 'Pica pica', 'gs', []], ['haeher', 'Eichelhäher', 'Garrulus glandarius', 'gs', []], ['tannenhaeher', 'Tannenhäher', 'Nucifraga caryocatactes', 'gs', []], ['dohle', 'Alpendohle', 'Pyrrhocorax graculus', 'gs', []]] }
  ];
  const STATUS = { sz: 'Schusszeit', gs: 'ganzjährig geschont (§ 26)', w: 'Wild, keine Schusszeit in § 27', nw: 'kein Wild nach § 1, Naturschutz' };

  const SPECIES = {
    rot: { m: 'Hirsch', w: 'Tier', j: 'Kalb', zahn: ['0 · 1 · 3 · 3', '3 · 1 · 3 · 3', '34 Zähne; die oberen Eckzähne sind die Grandeln'], secs: [
      ['Merkmale', 'Größte heimische Hirschart. Hirsch etwa 120 bis 200 kg, Tier etwa 70 bis 110 kg, Schulterhöhe bis etwa 1,5 m. Sommerdecke rotbraun, Winterdecke graubraun, heller Spiegel. Nur der Hirsch trägt ein Geweih, Abwurf im Spätwinter, neues Geweih im Bast bis zum Sommer.'],
      ['Verbreitung', 'In allen Bergwaldgebieten Vorarlbergs. Die Jagdverordnung unterscheidet Rotwildräume, Kernzonen und Randzonen mit eigenen Schusszeiten.'],
      ['Lebensraum', 'Ursprünglich Tier offener Landschaften, heute vor allem im Bergwald mit Lichtungen und Almen. Sommer- und Wintereinstände liegen oft weit auseinander. Streifgebiete umfassen mehrere hundert bis über tausend Hektar.'],
      ['Verhalten', 'Rudeltier. Kahlwildrudel aus Tieren, Kälbern und Jungwild, geführt vom Leittier. Hirsche leben außerhalb der Brunft in eigenen Rudeln. Bei Störung vor allem in der Dämmerung und nachts aktiv.'],
      ['Fortpflanzung', 'Brunft Mitte September bis Mitte Oktober, der Hirsch röhrt und hält ein Rudel zusammen. Tragzeit etwa 34 Wochen, Setzzeit Mai und Juni, meist ein Kalb.'],
      ['Nahrung', 'Mischäser: Gräser, Kräuter, Triebe, Knospen, im Winter auch Rinde.']] },
    gams: { m: 'Bock', w: 'Geiß', j: 'Kitz', zahn: ['0 · 0 · 3 · 3', '3 · 1 · 3 · 3', '32 Zähne, keine oberen Schneide- und Eckzähne'], secs: [
      ['Merkmale', 'Etwa 25 bis 50 kg, der Bock schwerer als die Geiß, Schulterhöhe etwa 70 bis 85 cm. Sommerdecke rötlich-grau, Winterdecke fast schwarz, helle Gesichtszeichnung mit dunklem Zügel. Beide Geschlechter tragen Krucken, die nicht abgeworfen werden. Die Rückenhaare im Winter ergeben den Gamsbart.'],
      ['Verbreitung', 'In allen Gebirgsteilen Vorarlbergs, von der Felsregion bis in den Bergwald.'],
      ['Lebensraum', 'Felsiges Gelände oberhalb und unterhalb der Waldgrenze. Waldgams leben ganzjährig im Bergwald. Im Winter in sonnigen, steilen Lagen mit wenig Schnee.'],
      ['Verhalten', 'Geißen, Kitze und Jährlinge in Rudeln; ältere Böcke meist Einzelgänger. Warnlaut ist ein scharfer Pfiff, dazu Aufstampfen.'],
      ['Fortpflanzung', 'Brunft November und Dezember. Tragzeit etwa 25 bis 27 Wochen, Setzzeit Mai und Juni, meist ein Kitz.'],
      ['Nahrung', 'Gräser und Kräuter, im Winter auch Triebe, Flechten und Nadeln.']] },
    reh: { m: 'Bock', w: 'Geiß', j: 'Kitz', zahn: ['0 · 0 · 3 · 3', '3 · 1 · 3 · 3', '32 Zähne; selten mit oberen Eckzähnen'], secs: [
      ['Merkmale', 'Etwa 15 bis 30 kg, Schulterhöhe etwa 60 bis 80 cm. Sommerdecke rotbraun, Winterdecke graubraun. Kein sichtbarer Wedel; heller Spiegel, bei der Geiß mit Schürze. Nur der Bock trägt ein Gehörn, Abwurf im Spätherbst.'],
      ['Verbreitung', 'Im ganzen Land, von den Tallagen bis in den Bergwald.'],
      ['Lebensraum', 'Waldränder, junge Waldbestände und Kulturlandschaft mit viel Deckung. Kleine Streifgebiete von einigen zehn Hektar.'],
      ['Verhalten', 'Im Sommer meist einzeln, der Bock verteidigt ein Territorium. Im Winter kleine Gruppen, die Sprünge.'],
      ['Fortpflanzung', 'Brunft Mitte Juli bis Mitte August. Danach Keimruhe bis etwa Dezember. Setzzeit Mai und Juni, oft zwei Kitze.'],
      ['Nahrung', 'Wählerischer Äser (Konzentratselektierer): Knospen, junge Triebe, Kräuter, Blätter.']] },
    stein: { m: 'Bock', w: 'Geiß', j: 'Kitz', zahn: ['0 · 0 · 3 · 3', '3 · 1 · 3 · 3', '32 Zähne'], secs: [
      ['Merkmale', 'Bock etwa 70 bis 120 kg, Geiß etwa 40 bis 50 kg. Der Bock trägt mächtige, nach hinten gebogene Hörner mit Schmuckwülsten, bis etwa 1 m lang; die Geiß nur kurze Hörner. Graubraune Decke.'],
      ['Verbreitung', 'In einzelnen Kolonien im Hochgebirge Vorarlbergs, nach Wiederansiedlung.'],
      ['Lebensraum', 'Felsregion oberhalb der Waldgrenze, im Winter steile, sonnige Hänge mit wenig Schnee.'],
      ['Verhalten', 'Geißen mit Kitzen und Böcke leben außerhalb der Brunft in getrennten Rudeln. Wenig scheu.'],
      ['Fortpflanzung', 'Brunft Dezember und Jänner. Setzzeit Juni, meist ein Kitz.'],
      ['Nahrung', 'Vor allem Gräser und Kräuter, im Winter auch Zwergsträucher.']] },
    murmel: { m: 'Bär', w: 'Katze', j: 'Junges', zahn: ['1 · 0 · 2 · 3', '1 · 0 · 1 · 3', '22 Zähne, Nagetiergebiss'], secs: [
      ['Merkmale', 'Etwa 3 bis 7 kg, Körper etwa 50 bis 60 cm, dazu ein kurzer Schwanz. Graubraunes Fell. Vor dem Winterschlaf deutlich schwerer als im Frühjahr.'],
      ['Verbreitung', 'In den Almgebieten der Vorarlberger Gebirge.'],
      ['Lebensraum', 'Almen und alpine Wiesen, etwa zwischen 1.300 und 2.700 m, mit Bauen im Boden.'],
      ['Verhalten', 'Lebt in Familienverbänden. Warnt mit einem Pfiff. Winterschlaf etwa von Oktober bis April.'],
      ['Fortpflanzung', 'Paarung nach dem Winterschlaf. Die Jungen kommen im Bau zur Welt und erscheinen im Juni oder Juli an der Oberfläche.'],
      ['Nahrung', 'Gräser, Kräuter und Blüten.']] },
    wolf: { m: 'Rüde', w: 'Fähe', j: 'Welpe', zahn: ['3 · 1 · 4 · 2', '3 · 1 · 4 · 3', '42 Zähne, Raubtiergebiss mit Reißzähnen'], secs: [
      ['Merkmale', 'Etwa 30 bis 45 kg, Schulterhöhe etwa 70 bis 80 cm. Graubraunes Fell, heller Fang, gerade getragene Rute mit dunkler Spitze. Trittsiegel ähnlich einem großen Hund, in der Spur oft geschnürt hintereinander.'],
      ['Verbreitung', 'Wandert aus der Schweiz und Italien ein. In Vorarlberg einzelne Nachweise, vor allem durchziehende Tiere.'],
      ['Lebensraum', 'Sehr anpassungsfähig, braucht vor allem genug Beute. Ein Rudel nutzt in Mitteleuropa ein Revier von etwa 150 bis 350 km².'],
      ['Verhalten', 'Lebt im Rudel, das meist eine Familie ist: Elternpaar mit den Jungen der letzten ein bis zwei Jahre. Jungwölfe wandern ab und legen dabei weite Strecken zurück.'],
      ['Fortpflanzung', 'Ranz im Jänner und Februar. Tragzeit etwa 63 Tage, im April oder Mai 4 bis 6 Welpen.'],
      ['Nahrung', 'Vor allem Schalenwild (Reh, Rotwild, Gams), auch Nutztiere wie Schafe.']] },
    luchs: { m: 'Kuder', w: 'Katze', j: 'Jungluchs', zahn: ['3 · 1 · 2 · 1', '3 · 1 · 2 · 1', '28 Zähne, Katzengebiss'], secs: [
      ['Merkmale', 'Etwa 15 bis 30 kg, der Kuder schwerer. Pinselohren, Backenbart, kurzer Stummelschwanz mit schwarzer Spitze, geflecktes Fell. Trittsiegel rund, ohne Krallenabdruck.'],
      ['Verbreitung', 'In Vorarlberg einzelne Nachweise, Zuwanderung aus der Schweiz.'],
      ['Lebensraum', 'Große, zusammenhängende Wälder mit Deckung und Felsen. Reviere sehr groß, beim Kuder oft über 100 km².'],
      ['Verhalten', 'Einzelgänger, vor allem in der Dämmerung und nachts aktiv. Jagt als Pirsch- und Lauerjäger, tötet mit einem Biss in die Kehle und kehrt mehrere Nächte zum Riss zurück.'],
      ['Fortpflanzung', 'Ranz im Februar und März. Tragzeit etwa 70 Tage, im Mai oder Juni meist 1 bis 4 Junge.'],
      ['Nahrung', 'Vor allem Reh und Gams, dazu kleinere Tiere wie Hasen und Füchse.']] }
  };

  const PLANTS = {
    fichte: { root: 'flach', life: ['Mehrjährig', 'Baum', 'Immergrün'],
      blatt: 'Nadeln 1 bis 2,5 cm, vierkantig, spitz und stechend, rundum am Zweig.', bluete: 'Einhäusig, Mai und Juni. Männliche Blüten gelb bis rot, weibliche rote Zapfenblüten aufrecht an den Triebspitzen.', frucht: 'Hängende Zapfen, 10 bis 15 cm, fallen als Ganzes ab.', weitere: 'Rotbraune, schuppige Rinde. Spitze, nicht harzige Knospen. Merksatz: Die Fichte sticht, die Tanne nicht.',
      besch: 'Bis etwa 50 m hoch, schnellwüchsig, wichtigste Baumart der Forstwirtschaft. Als Flachwurzler anfällig für Windwurf und Borkenkäfer.', verb: 'Von den Tallagen bis an die Waldgrenze, natürlich vor allem in höheren Lagen.', wild: 'Deckung und Einstand. Schälen durch Rotwild, Fegen.' },
    tanne: { root: 'pfahl', life: ['Mehrjährig', 'Baum', 'Immergrün'],
      blatt: 'Nadeln flach, 2 bis 3 cm, vorne stumpf oder gekerbt, unten zwei weiße Streifen, gescheitelt angeordnet.', bluete: 'Einhäusig, im Mai, oben in der Krone.', frucht: 'Aufrechte Zapfen, 10 bis 15 cm, zerfallen am Baum, nur die Spindel bleibt stehen.', weitere: 'Glatte, weißgraue Rinde. Stumpfe Knospen.',
      besch: 'Bis etwa 50 m hoch, erträgt viel Schatten. Tiefe Pfahlwurzel, deshalb sturmfest und wichtig für den Schutzwald.', verb: 'In den Bergmischwäldern mit Fichte und Buche.', wild: 'Beliebte Winteräsung. Sehr verbissgefährdet, vor allem der Leittrieb.' },
    laerche: { root: 'herz', life: ['Mehrjährig', 'Baum', 'Sommergrün'],
      blatt: 'Weiche Nadeln, 2 bis 3 cm, in Büscheln an Kurztrieben. Im Herbst goldgelb, dann abgeworfen.', bluete: 'März bis Mai. Weibliche Blüten rot (Lärchenrosen), männliche gelb.', frucht: 'Kleine, eiförmige, aufrechte Zapfen, 2 bis 4 cm, bleiben lange am Baum.', weitere: 'Dicke, tief rissige Borke.',
      besch: 'Lichtbaum und Pionier, bis etwa 40 m. Einziger heimischer Nadelbaum, der im Winter kahl ist.', verb: 'Bis an die Waldgrenze, oft zusammen mit der Zirbe, Lärchwiesen.', wild: 'Lichte Bestände mit viel Bodenäsung. Fegen durch Reh- und Rotwild.' },
    buche: { root: 'herz', life: ['Mehrjährig', 'Baum', 'Sommergrün'],
      blatt: 'Eiförmig, ganzrandig, Rand leicht gewellt, junge Blätter bewimpert.', bluete: 'Einhäusig, April und Mai, unscheinbar.', frucht: 'Bucheckern in einer stacheligen Hülle. In Mastjahren sehr viele.', weitere: 'Glatte, silbergraue Rinde. Lange, spitze, spindelförmige Knospen.',
      besch: 'Bis etwa 40 m, Schattbaum, wichtigste Laubbaumart Mitteleuropas.', verb: 'Von den Tallagen bis in den Bergmischwald.', wild: 'Bucheckern (Mast) sind wichtige Äsung. Verbiss an jungen Pflanzen.' },
    ahorn: { root: 'herz', life: ['Mehrjährig', 'Baum', 'Sommergrün'],
      blatt: 'Gegenständig, groß, fünflappig, Rand gesägt.', bluete: 'Im Mai, gelbgrüne, hängende Rispen.', frucht: 'Geflügelte Nüsse, die Flügel stehen etwa im rechten Winkel.', weitere: 'Grüne, gegenständige Knospen. Rinde blättert im Alter schuppig ab.',
      besch: 'Bis etwa 30 m, wertvolles Edellaubholz.', verb: 'Bergmischwälder, Schluchtwälder und feuchte Hänge, bis in hohe Lagen.', wild: 'Sehr beliebte Äsung, stark verbissgefährdet. Zeigt den Wildeinfluss früh.' }
  };
  const ROOTS = [['flach', 'Flachwurzler', 'M4 7h16M12 7v3M12 9l-6 3M12 9l6 3M8 8l-4 2M16 8l4 2'], ['herz', 'Herzwurzler', 'M4 7h16M12 7v4M12 9l-5 6M12 9l5 6M12 11l-2 8M12 11l2 8'], ['pfahl', 'Pfahlwurzler', 'M4 7h16M12 7v14M12 11l-4 3M12 14l4 3M12 17l-3 2']];
  const PFL = [
    { name: 'Nadelbäume', items: [['fichte', 'Fichte', 'Picea abies'], ['tanne', 'Weißtanne', 'Abies alba'], ['laerche', 'Lärche', 'Larix decidua'], ['zirbe', 'Zirbe', 'Pinus cembra'], ['latsche', 'Latsche', 'Pinus mugo']] },
    { name: 'Laubbäume', items: [['buche', 'Rotbuche', 'Fagus sylvatica'], ['ahorn', 'Bergahorn', 'Acer pseudoplatanus'], ['esche', 'Esche', 'Fraxinus excelsior'], ['vogelbeere', 'Vogelbeere', 'Sorbus aucuparia']] },
    { name: 'Sträucher und Äsung', items: [['gruenerle', 'Grünerle', 'Alnus alnobetula'], ['heidelbeere', 'Heidelbeere', 'Vaccinium myrtillus'], ['holunder', 'Holunder', 'Sambucus nigra'], ['brombeere', 'Brombeere', 'Rubus fruticosus']] }
  ];
  const PLANT_FEATS = [['blatt', 'Blätter'], ['bluete', 'Blüten'], ['frucht', 'Früchte'], ['weitere', 'Weitere Merkmale']];

  const TERMS = [['Äser', 'Maul beim Schalenwild (außer Schwarzwild)'], ['Lichter', 'Augen des Schalenwilds'], ['Lauscher', 'Ohren des Schalenwilds'], ['Träger', 'Hals des Schalenwilds'], ['Läufe', 'Beine des Wildes'], ['Decke', 'Fell von Rot-, Gams-, Reh- und Steinwild'], ['Schwarte', 'Haut des Schwarzwilds'], ['Balg', 'Fell von Hase, Fuchs und Raubwild'], ['Schweiß', 'Blut des Wildes'], ['Losung', 'Kot des Wildes'], ['Fährte', 'Abdrücke der Tritte von Schalenwild'], ['Spur', 'Abdrücke der Tritte von Hase und Raubwild'], ['Geläuf', 'Abdrücke der Tritte von Federwild am Boden'], ['Wedel', 'Schwanz beim Rot-, Gams- und Damwild'], ['Blume', 'Schwanz des Hasen'], ['Lunte', 'Schwanz des Fuchses'], ['Spiegel', 'heller Fleck am Hinterteil des Schalenwilds'], ['Schürze', 'Haarbüschel unter dem Spiegel der Rehgeiß'], ['Krucken', 'Hörner der Gams'], ['Gamsbart', 'lange Rückenhaare der Gams im Winter'], ['Grandeln', 'obere Eckzähne des Rotwilds'], ['Gewaff', 'Eckzähne des Keilers'], ['Bast', 'behaarte Haut über dem wachsenden Geweih oder Gehörn'], ['Fegen', 'Abstreifen des Bastes an Bäumen und Sträuchern'], ['Abwurf', 'abgeworfene Geweihstange'], ['Stange', 'eine Hälfte des Geweihs'], ['Rose', 'Wulst am unteren Ende der Geweihstange'], ['Bruch', 'abgebrochener Zweig als jagdliches Zeichen'], ['Brunft', 'Paarungszeit beim Schalenwild'], ['Ranz', 'Paarungszeit beim Raubwild'], ['Rammelzeit', 'Paarungszeit der Hasen'], ['Balz', 'Paarungszeit der Hühnervögel und Schnepfen'], ['Setzen', 'Gebären beim Schalenwild und Hasen'], ['Frischen', 'Gebären beim Schwarzwild'], ['Wölfen', 'Gebären beim Raubwild'], ['Kahlwild', 'weibliches Rotwild und Kälber'], ['Kitz', 'Junges von Reh, Gams und Steinwild'], ['Kalb', 'Junges des Rotwilds'], ['Frischling', 'Junges des Schwarzwilds im ersten Jahr'], ['Bache', 'weibliches Schwarzwild'], ['Keiler', 'männliches Schwarzwild'], ['Fähe', 'weiblicher Fuchs, Wolf und Dachs'], ['Rüde', 'männlicher Fuchs, Wolf und Hund'], ['Äsen', 'Fressen beim Schalenwild'], ['Schöpfen', 'Trinken beim Schalenwild'], ['Sichern', 'aufmerksames Beobachten des Wildes'], ['Verhoffen', 'stehen bleiben und sichern'], ['Ziehen', 'langsames Gehen des Schalenwilds'], ['Flüchtig', 'schnell fliehend'], ['Einstand', 'bevorzugter Aufenthaltsort des Wildes'], ['Wechsel', 'regelmäßig benutzter Pfad des Wildes'], ['Suhle', 'Schlammbad von Rot- und Schwarzwild'], ['Anschuss', 'Stelle, an der das Wild beim Schuss stand'], ['Pirschzeichen', 'Spuren am Anschuss wie Schweiß, Haare, Knochensplitter'], ['Nachsuche', 'Suche nach angeschossenem Wild mit dem Hund'], ['Aufbrechen', 'Öffnen und Entnehmen der Eingeweide'], ['Gescheide', 'Magen und Gedärme'], ['Geräusch', 'Herz, Lunge, Leber, Nieren und Milz'], ['Strecke', 'das erlegte Wild nach der Jagd'], ['Weidmannsheil', 'Gruß und Glückwunsch unter Jägern'], ['Weidmannsdank', 'Antwort auf Weidmannsheil'], ['Hege', 'Pflege und Schutz des Wildes und seines Lebensraums'], ['Kirrung', 'Anlockfütterung mit geringen Mengen'], ['Kanzel', 'überdachter Hochsitz'], ['Bergstock', 'Stock für Halt und Auflage im Gebirge'], ['Hahn', 'männlicher Hühnervogel'], ['Henne', 'weiblicher Hühnervogel']];

  const ICONS = {
    lese: 'M4 5h7a3 3 0 013 3v12a2 2 0 00-2-2H4zM20 5h-6a3 3 0 00-3 3M20 5v13h-6',
    pv: 'M9 4h6v3H9zM7 5H5v16h14V5h-2M8 13l3 3 5-6',
    ges: 'M12 4v16M6 20h12M5 8h14M5 8l-2.5 6a2.5 2.5 0 005 0zM19 8l-2.5 6a2.5 2.5 0 005 0z',
    wild: 'M7 3c0 3 2 4 5 4s5-1 5-4M9 7c-3 2-4 6-3 10l3 4h6l3-4c1-4 0-8-3-10',
    pflanzen: 'M12 3l6 8h-4l5 7H5l5-7H6zM12 18v4',
    sprache: 'M4 5h16v11H10l-5 4v-4H4z',
    zeiten: 'M4 6h16v15H4zM4 10h16M8 3v5M16 3v5M8 15h3',
    kurs: 'M3 4h18v12H3zM12 16v4M8 20h8M7 8h6M7 11h9'
  };
  const TILES = [['lese', 'Lernfortschritt', '#3E5B3C'], ['pv', 'Prüfungs\u00advorbereitung', '#3E5B3C'], ['ges', 'Gesetze', '#2E4A5C'], ['wild', 'Wildtiere', '#5C462A'], ['pflanzen', 'Pflanzen', '#2E5E4E'], ['sprache', 'Jägersprache', '#5C462A'], ['zeiten', 'Jagdzeiten', '#8C5A2B'], ['kurs', 'Kurs', '#4A4F57']];
  const DK = { '#3E5B3C': '#8fb38a', '#2E4A5C': '#7fa6c0', '#5C462A': '#c2a27a', '#8C5A2B': '#d39a60', '#4A4F57': '#a7aeb8', '#2E5E4E': '#86c0a8' };

  return { CH, AREAS, BEZ, DEADLINE, CHECKS, CARDS, SEASONS, RANDZONE, WILD, STATUS, SPECIES, PLANTS, ROOTS, PFL, PLANT_FEATS, TERMS, ICONS, TILES, DK };
})();
