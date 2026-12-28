# Builds app/src/main/assets/www/js/laws.js from RIS "Gesamte Rechtsvorschrift" pages (law texts are free to use,
# § 7 UrhG). Fetch the pages first (see README: Gesetze), then: python3 tools/laws/make-laws.py <dir with l_<nr>.html>
import sys, os, json, re
sys.path.insert(0, os.path.dirname(__file__))
import ris2json as r

STAND = '28.12.2026'
LAWS = [
  ('jg', '20000567', 'LrVbg', 'Jagdgesetz', 'Gesetz über das Jagdwesen (Jagdgesetz), Vorarlberg, LGBl. Nr. 32/1988'),
  ('vo', '20000568', 'LrVbg', 'Jagdverordnung', 'Verordnung der Landesregierung über die Durchführung des Jagdgesetzes (Jagdverordnung), Vorarlberg'),
  ('waffg', '10006016', 'Bundesnormen', 'Waffengesetz 1996', 'Bundesgesetz über die Waffenpolizei (Waffengesetz 1996 – WaffG)'),
  ('tschg', '20003541', 'Bundesnormen', 'Tierschutzgesetz', 'Bundesgesetz über den Schutz der Tiere (Tierschutzgesetz – TSchG)'),
  ('nsg', '20000466', 'LrVbg', 'Naturschutzgesetz', 'Gesetz über Naturschutz und Landschaftsentwicklung, Vorarlberg'),
]
# Keywords and short summaries (own words) for the paragraphs that matter most for the exam.
KEYS = {
  'jg': {
    '§ 2': (['Jagdrecht', 'Grundeigentum', 'Jagdausübungsrecht'], 'Das Jagdrecht ist mit dem Grundeigentum verbunden. Ausgeübt wird es in Jagdgebieten.'),
    '§ 3': (['Schutzwald', 'Naturschutz', 'Lebensraum', 'Wildbestand', 'Grundsätze'], 'Die Jagd ist so auszuüben, dass die Schutzwirkung des Waldes nicht geschmälert wird, Natur- und Landschaftsschutz gewahrt bleiben, Land- und Forstwirtschaft möglichst wenig beeinträchtigt werden und ein artenreicher, gesunder Wildbestand erhalten bleibt.'),
    '§ 4': (['Wild', 'Wildarten', 'jagdbar'], 'Was als Wild gilt; die einzelnen Arten legt die Jagdverordnung (§ 1) fest.'),
    '§ 5': (['Jagdjahr'], 'Beginn und Ende des Jagdjahres.'),
    '§ 24': (['Jagdkarte', 'Gästejagdkarte', 'Jagdhaftpflichtversicherung', 'Voraussetzungen'], 'Jagen darf nur, wer eine Jagdkarte oder Gästejagdkarte hat. Voraussetzungen: jagdliche Eignung, jagdliche Verlässlichkeit und eine Jagdhaftpflichtversicherung. Gültig für ein bis sechs Jagdjahre, im ganzen Land.'),
    '§ 25': (['Jagdprüfung', 'jagdliche Eignung'], 'Jagdlich geeignet ist, wer die Jagdprüfung bestanden hat.'),
    '§ 26': (['Verlässlichkeit', 'Jagdkarte', 'Alter'], 'Wem die jagdliche Verlässlichkeit fehlt, zum Beispiel Personen unter 18 Jahren.'),
    '§ 27': (['Weidgerechtigkeit', 'Sicherheit', 'Tierschutz', 'Verbote', 'Gebote'], 'Gebote und Verbote für das Jagen.'),
    '§ 59': (['Wildschaden', 'Jagdschaden', 'Ersatz'], 'Ersatz von Jagd- und Wildschäden.'),
  },
  'vo': {
    '§ 1': (['Wild', 'Haarwild', 'Federwild', 'Wildarten'], 'Welche wild lebenden Tierarten als Wild gelten.'),
    '§ 10': (['Jagdprüfung', 'Ausschreibung'], 'Ausschreibung der Jagdprüfung.'),
    '§ 11': (['Jagdprüfung', 'Anmeldung', 'Erste Hilfe', 'Zulassung'], 'Zulassung zur Prüfung: Ausweis und Erste-Hilfe-Kurs von mindestens 16 Stunden, nicht älter als 5 Jahre.'),
    '§ 12': (['Jagdprüfung', 'Sachgebiete', 'Prüfungsstoff'], 'Der Prüfungsstoff in fünf Sachgebieten a bis e.'),
    '§ 13': (['Jagdprüfung', 'mündlich', 'Schießnachweis', 'Schießstätte'], 'Theoretischer Teil mündlich vor der Kommission, höchstens eine Stunde. Der praktische Teil (Waffenhandhabung) entfällt mit einer Bestätigung der Vorarlberger Jägerschaft über Schießübungen innerhalb der letzten drei Jahre.'),
    '§ 14': (['Jagdprüfung', 'Bewertung', 'Wiederholung'], 'Bewertung je Sachgebiet; Wiederholung nur der nicht bestandenen Sachgebiete nach frühestens einem Monat, der ganzen Prüfung nach frühestens drei Monaten, höchstens zweimal.'),
    '§ 24': (['Wildruhezone', 'Sperrgebiet', 'Kennzeichnung'], 'Kennzeichnung der Wildruhezonen und Sperrgebiete.'),
    '§ 26': (['Schonung', 'ganzjährig geschont'], 'Ganzjährig geschontes Wild.'),
    '§ 27': (['Schusszeit', 'Schonzeit', 'Jagdzeit', 'Randzone'], 'Wann welche Wildart und Klasse bejagt werden darf, Anfangs- und Endtag eingeschlossen; für Rotwild in Randzonen gelten abweichende Zeiten (Abs. 3).'),
    '§ 28': (['Rotwildraum', 'Abschussplanung'], 'Rotwildräume.'),
    '§ 33': (['Fütterung', 'Futterplatz', 'Wildfütterung'], 'Standort der Futterplätze.'),
    '§ 35': (['Fütterung', 'Rotwild', 'Winter'], 'Fütterung des Rotwildes.'),
    '§ 36': (['Fütterung', 'Rehwild', 'Winter'], 'Fütterung des Rehwildes.'),
    '§ 37': (['Vergleichsfläche', 'Verbiss', 'Kontrollzaun'], 'Vergleichsflächen zeigen den Einfluss des Wildes auf die Waldverjüngung.'),
  },
  'waffg': {
    '§ 1': (['Waffe', 'Begriff'], 'Was eine Waffe ist.'),
    '§ 2': (['Schusswaffe', 'Kategorie'], 'Schusswaffen und ihre Kategorien A, B und C.'),
    '§ 8': (['Verlässlichkeit'], 'Wann ein Mensch als verlässlich gilt.'),
    '§ 7': (['Führen', 'Begriff'], 'Was Führen einer Waffe bedeutet.'),
    '§ 15': (['Verwahrung', 'sicher verwahren'], 'Verwahrung von Schusswaffen.'),
    '§ 30': (['Kategorie C', 'Registrierung', 'Langwaffe'], 'Schusswaffen der Kategorie C: Registrierung.'),
    '§ 34': (['Kategorie C', 'Führen', 'Erwerb', 'Besitz'], 'Überlassen, Erwerb, Besitz und Führen von Schusswaffen der Kategorie C.'),
  },
  'tschg': {
    '§ 3': (['Geltungsbereich', 'Jagd', 'Fischerei', 'Jagdhund'], 'Das Gesetz gilt nicht für die Ausübung der Jagd und der Fischerei. Haltung und Ausbildung von Jagdhunden gelten aber nicht als Jagdausübung (Abs. 4).'),
    '§ 5': (['Tierquälerei', 'Verbot'], 'Verbot der Tierquälerei.'),
    '§ 6': (['Tötungsverbot'], 'Verbot der Tötung von Tieren ohne vernünftigen Grund.'),
  },
  'nsg': {
    '§ 2': (['Ziele', 'Naturschutz'], 'Ziele des Naturschutzes und der Landschaftsentwicklung.'),
  },
}

def main(src):
    out = []
    for lid, nr, kind, name, full in LAWS:
        d = r.structure(os.path.join(src, 'l_' + nr + '.html'))
        keys = KEYS.get(lid, {})
        pars = []
        for p in d['pars']:
            k = keys.get(p['p'])
            o = {'p': p['p'], 't': p['t'], 's': p['s'], 'x': p['x']}
            if k: o['k'] = k[0]; o['sum'] = k[1]
            pars.append(o)
        url = 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=' + kind + '&Gesetzesnummer=' + nr
        out.append({'id': lid, 'name': name, 'full': full, 'url': url, 'stand': STAND, 'secs': d['secs'], 'pars': pars})
    js = '/* Generated by tools/laws/make-laws.py from RIS (www.ris.bka.gv.at), Fassung vom ' + STAND + '. Law texts are free to use (§ 7 UrhG). */\nwindow.HU_LAWS = ' + json.dumps(out, ensure_ascii=False, separators=(',', ':')) + ';\n'
    dst = os.path.join(os.path.dirname(__file__), '../../app/src/main/assets/www/js/laws.js')
    open(dst, 'w', encoding='utf-8').write(js)
    print(dst, len(js), [(l['id'], len(l['pars'])) for l in out])

main(sys.argv[1])
