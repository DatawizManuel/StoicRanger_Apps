# SR_Comms – Anleitung für den Admin

**Version 0.6.0 · Stand 27.12.2026** · gilt für App 0.6.0 und das Server-Paket 0.1.0 (für 0.2.0 bis 0.6.0 unverändert)
Diese Anleitung wird mit jeder Änderung an App oder Server mit aktualisiert (siehe Änderungen am Ende).

SR_Comms ist ein verschlüsselter Messenger für eine geschlossene Gruppe (bis 100 Personen). Der Server läuft
auf deinem Raspberry Pi 5 zu Hause, erreichbar nur über Tailscale. Die Nachrichten sind Ende-zu-Ende-verschlüsselt
(Matrix, Olm/Megolm): auch der Pi kann sie nicht lesen.

```
Handy (SR_Comms) ──Tailscale──► Pi 5: Matrix-Server (Synapse) + Datenbank (Postgres) + Push (ntfy)
                                     nur im Tailnet, HTTPS mit *.ts.net-Zertifikat, keine offenen Router-Ports
```

---

## 1. Einmalig: Pi vorbereiten (ca. 30 Minuten)

Der Pi läuft schon mit OpenTAKServer und Tailscale. SR_Comms kommt daneben und stört TAK nicht.
SR_Comms benutzt auf dem Tailnet die Ports **9443** (Matrix) und **9444** (Push), weil TAK 443 und 8443 belegt.

1. **Tailscale-Adminkonsole** (login.tailscale.com) › *DNS*:
   - **MagicDNS** einschalten (falls noch nicht an).
   - **HTTPS Certificates** einschalten.
   - Den Namen des Pi notieren, z. B. `takserver.tail1234.ts.net`.
2. **Docker** auf dem Pi installieren (per SSH):
   ```
   curl -fsSL https://get.docker.com | sh
   sudo usermod -aG docker $USER      # danach einmal ab- und wieder anmelden
   ```
3. **Server-Paket** `sr-comms-server-0.1.0.zip` (Release-Ordner) auf den Pi kopieren, z. B. mit WinSCP, dann:
   ```
   unzip sr-comms-server-0.1.0.zip && mv server ~/sr-comms && chmod +x ~/sr-comms/*.sh
   ```

## 2. Einmalig: Server einrichten

```
cd ~/sr-comms
./setup.sh
```

Das Skript fragt zwei Dinge:

- **Servername** (Vorschlag `stoicranger`): steht in jeder Benutzer-ID, z. B. `@anna:stoicranger`.
  **Kann später nicht mehr geändert werden.**
- **Dein Admin-Benutzername und Passwort** (mind. 12 Zeichen, gut merken, wird nirgends gespeichert).

Am Ende zeigt es:

- **Server-Adresse** für die App, z. B. `https://takserver.tail1234.ts.net:9443`
- **Push-Server** für die ntfy-App, z. B. `https://takserver.tail1234.ts.net:9444`

Was setup.sh einstellt: geschlossener Server (keine Verbindung zu anderen Matrix-Servern), Registrierung nur mit
Einladungscode, Verschlüsselung in jedem Raum, keine Link-Vorschauen, Uploads bis 20 MB, Nachrichten werden auf dem
Server nach 30 Tagen gelöscht, Push ohne Inhalt. Alle Geheimnisse (Datenbank-Passwort, Server-Schlüssel) entstehen auf
dem Pi selbst in `.env` und `data/`. Diese beiden **nie** weitergeben oder ins Repository legen.

Belegter Port? Dann z. B. `MX_PORT=9543 NTFY_PORT=9544 ./setup.sh`.

## 3. Deine App einrichten

1. APK auf dein Handy (siehe Release-Ordner) und installieren. Prüfsumme siehe README.
   Jede APK ist mit dem gemeinsamen Stoic-Ranger-Schlüssel signiert (wie Field Kit), damit Updates drüber installieren.
   War vorher eine anders signierte Test-Version drauf: diese erst deinstallieren, dann neu anmelden (dein Konto auf
   dem Server bleibt).
2. SR_Comms öffnen › **Anmelden** › Server-Adresse, Admin-Name, Passwort.
3. Einmalig wird dein Schlüssel eingerichtet. Dann zeigt die App deinen **Wiederherstellungsschlüssel**
   (12 Vierergruppen): auf Papier abschreiben, die letzten 4 Zeichen zur Kontrolle eingeben. Danach legst du den
   **Code für SR_Comms** fest (siehe Abschnitt 5a). In der Liste steht „Verbunden · geschlossener Server".
   Update von 0.2.0: beim ersten Start von 0.3.0 kommen Wiederherstellungsschlüssel und Code genauso, einmalig;
   deine Chats und Bestätigungen bleiben.
4. Push: **ntfy** installieren (F-Droid oder Play Store), in ntfy unter *Einstellungen* den Standard-Server auf die
   Push-Adresse (`…:9444`) setzen. Dann in SR_Comms › Einstellungen › *Push über ntfy* antippen.

5. Vault (Dateien über Nextcloud): SR_Comms › Einstellungen › *Nextcloud*. **Von SR Field Kit übernehmen** klappt nur,
   wenn Field Kit vor SR_Comms installiert wurde und mit demselben Stoic-Ranger-Schlüssel signiert ist. Sonst sagt die
   App genau, warum nicht, und du trägst Adresse, Benutzer und ein eigenes **Nextcloud-App-Passwort** von Hand ein
   (Nextcloud › Einstellungen › Sicherheit › Neues App-Passwort; nie das Hauptpasswort).
   **Vault-Ordner** (ab 0.3.0 frei wählbar): derselbe Ordner wie der Vault in Field Kit, Standard `/Stoic Ranger/vault/`;
   SR_Comms legt seine Pakete im Unterordner `comms/` ab. Hat Field Kit den Vault verschoben, findet SR_Comms das
   über die Datei `moved.json` im alten Ordner und stellt sich selbst um. Liegt der Field-Kit-Vault in einem eigenen
   Ordner, der nie verschoben wurde, trägst du ihn hier von Hand ein.

## 4. Neue Person aufnehmen

1. **Tailscale freigeben:** Adminkonsole › *Machines* › Pi › *Share…* › Einladungslink an die Person
   (wie bei TAK). Die Person braucht ein eigenes Tailscale-Konto.
2. **Einladung erstellen:** in SR_Comms › *Person hinzufügen* › **Einladung erstellen (Admin)**.
   Einmal gültig, 7 Tage. Ohne App geht es auch am Pi: `./invite.sh`.
3. Schicken: die **APK-Datei**, den **Einladungs-QR oder Link** und den **User-One-Pager** (PDF).
   Der Link öffnet SR_Comms mit Server und Code schon ausgefüllt.
4. Das neue Konto ist **Grau**: es sieht nichts und kann nicht schreiben, bis es bestätigt ist.
5. **Bestätigen:** am besten persönlich per QR (**Grün**). Vorläufig per Anruf über Signal, Threema oder Telefon mit
   7 Symbolen (**Orange**: keine Gruppen „Nur Grün“, keine Vault-Pakete, kein Standort).
   Jede Person bestätigt die anderen selbst; deine Bestätigung gilt nur für dich.

## 5a. Code, Wiederherstellungsschlüssel, Notlöschung (ab App 0.3.0)

- **Code:** SR_Comms hat einen eigenen Code (nicht die Handy-PIN). Er öffnet die App beim Start und nach 30 Sekunden
  im Hintergrund. Mindestens 6 Zeichen, darf nicht mit `00` beginnen. Ändern: Einstellungen › *Code ändern*.
- **Fingerabdruck:** zum täglichen Entsperren erlaubt (Android 9+). Einstellungen › *Mit Fingerabdruck entsperren*
  ausschalten = nur noch der Code öffnet SR_Comms, niemand kann mit deinem Finger entsperren. Nach jedem
  Handy-Neustart einmal der Code. Wird am Handy ein Fingerabdruck geändert, schaltet sich das Entsperren damit ab.
- **3 falsche Codes hintereinander:** danach öffnet nur noch der **Wiederherstellungsschlüssel**, dann ein neuer Code.
  Der Zähler läuft auf dem Handy und steht nach dem richtigen Code wieder auf 0.
- **Wiederherstellungsschlüssel:** schützt eine verschlüsselte Sicherung auf dem Pi: deine Konto-Schlüssel
  (damit du auf einem neuen Handy für alle anderen bestätigt bleibst), deine Bestätigungen (Grün/Orange) und die
  Schlüssel deiner Nachrichten. Der Pi kann nichts davon lesen. Auf Papier aufbewahren, nicht im Handy.
  Verloren oder gesehen: Einstellungen › *Neuer Wiederherstellungsschlüssel* (der alte gilt dann nirgends mehr).
- **Notlöschung „00“** (Einstellungen, aus bis du sie einschaltest): `00` vor dem richtigen Code (Code 246810 →
  `00246810`) löscht SR_Comms auf diesem Handy statt es zu öffnen: Sitzung, Schlüssel, verschlüsselte Daten,
  Nextcloud-Zugang, Einstellungen, temporäre Dateien, Fingerabdruck-Schlüssel, Code. Das Gerät wird am Pi
  abgemeldet (ohne Verbindung: beim nächsten Start). Offline-Karten bleiben. `00` + falscher Code zählt nur als
  Fehlversuch. Danach sieht die App aus wie frisch installiert.
- **Wieder anmelden** (nach Notlöschung, Abmelden oder auf einem neuen Handy): Benutzer + Passwort, dann **immer**
  der Wiederherstellungsschlüssel, dann ein neuer Code. Bestätigungen und Nachrichten der Löschfrist kommen zurück.
  Ohne Schlüssel: *Schlüssel verloren* = neue Konto-Schlüssel, alle anderen müssen dich neu bestätigen.

## 5b. Funk als zweiter Weg (Meshtastic, ab App 0.4.0)

Ohne Handynetz (oder wenn der Pi nicht erreichbar ist) kann SR_Comms über ein **Meshtastic-Funkgerät** senden
(LoRa, EU 868 MHz, lizenzfrei). Das Funkgerät hängt per Bluetooth am Handy. Es braucht **kein Internet und keinen
Pi**: die Geräte im Team reden direkt miteinander, jedes Gerät gibt Pakete weiter (bis 3 Sprünge).

**Was über Funk geht:** Textnachrichten (bis ca. 700 Zeichen, in bis zu 4 Paketen), die 8 **Kacheln**
(Schnellnachrichten), Direktnachrichten zwischen zwei Grünen, Live-Positionen, **SOS**. Nicht über Funk:
Dateien, Vault-Pakete, Bestätigungen (Grün/Orange), Gruppen anlegen.

**Sicherheit:** SR_Comms verschlüsselt jedes Funkpaket selbst (XSalsa20-Poly1305, Team-Schlüssel bzw. ein eigener
Schlüssel pro Paar für Direktnachrichten). SOS, Direktnachrichten und Admin-Pakete sind zusätzlich unterschrieben
(Ed25519): niemand im Team kann sich als jemand anderer ausgeben. Mit der normalen Meshtastic-App ist nichts lesbar.
Der Team-Schlüssel kommt verschlüsselt über den Gruppenchat (nur an bestätigte Geräte) oder per QR unter 4 Augen.
**Aber:** Funk kann angepeilt werden. Wer nicht geortet werden will: *Funkstille*.

**Einrichten (einmal):**
1. Gruppe mit *Nur Grün* (nur dort gibt es ein Mesh-Team). Als Admin der Gruppe: Schild › *Mesh-Team einrichten*.
   Alle Mitglieder bekommen den Team-Schlüssel automatisch.
2. Jede Person: Einstellungen › *Kanäle* › *Funkgerät suchen und koppeln* (beim ersten Mal fragt Android nach dem
   PIN des Funkgeräts, oft `123456`). Dann *Team auf dem Funkgerät* wählen: SR_Comms stellt das Gerät selbst ein
   (Name `SR-xxxx`, Region EU 868, Long Fast, eigener Kanal „SR“ mit Team-Schlüssel, Gerät sendet keine eigene
   Position). Firmware 2.5 oder neuer (wird geprüft).
3. *Reichweitentest* (Kanäle): zeigt, wer dich hört und wie gut.

**Im Einsatz:**
- *Erster Weg* (Kanäle): Server (Standard) oder Funk. *Automatisch auf Funk ausweichen* ist an: ohne Server geht
  alles über Funk. Im Chat schaltet der Knopf *Weg* für die nächsten Nachrichten zwischen Auto / Funk / Server.
- Über Funk gesendete Nachrichten kopiert SR_Comms in den Gruppenchat, sobald der Server wieder da ist (Hinweis
  „Funk · gesendet hh:mm“), damit der Verlauf an einem Ort bleibt.
- **SOS** (roter Knopf im Chat): Alarm mit Position an alle, über Server und Funk, wiederholt alle 30 s, bis zwei
  bestätigt haben. Empfänger: Alarm mit Vibration; auf dem gesperrten Handy nur „SOS im Team“ ohne Name und Ort.
- **Funkstille** (Kanäle): SR_Comms sendet gar nichts mehr, auf keinem Weg, auch keine Positionen. SOS fragt nach.
- **Live-Standort** (Büroklammer): 15 Min / 1 Std / 8 Std / *Dauerhaft* (bis *Stopp*, auch nach Neustart), gilt nur
  im Chat, in dem er eingeschaltet wurde. Über Funk höchstens alle 2/5/10/15 Min (einstellbar) und nur nach mehr als
  50 m Bewegung. Schild › *Team-Karte* zeigt alle Positionen (Server und Funk) auf der Offline-Karte.
- **Gleich große Funkpakete** (Kanäle, aus): füllt Pakete auf, damit Mithörer kurz und lang nicht unterscheiden.

**Admin-Aufgaben (Schild in der Gruppe):**
| Aufgabe | So geht es |
|---|---|
| Kacheln ändern | *Schnellnachrichten bearbeiten*: 8 Texte, höchstens 24 Zeichen, gehen an alle im Team |
| Person ohne Server aufnehmen | *Person ohne Server aufnehmen (QR)*: dein Code (enthält den Team-Schlüssel, nur unter 4 Augen!), dann ihren Code scannen. Die Person tippt *Team per QR beitreten*. Sie sieht das Team als Chat „nur Funk“. |
| Schlüssel erneuern | geschieht alle 30 Tage von selbst; sofort: *Schlüssel jetzt erneuern*. Wer nur Funk hat, bekommt ihn über Funk (für jede Person einzeln verschlüsselt, von dir unterschrieben). |
| Funkgerät verloren | *Funkgerät verloren: neuer Schlüssel*: neuer Team- und Kanal-Schlüssel sofort, das verlorene Gerät hört nichts mehr. Per QR aufgenommene Personen neu aufnehmen. Danach richten alle ihr Funkgerät neu ein (Kanäle). |

**Grenzen dieser Version:** Die Bluetooth-Verbindung hält nur, solange SR_Comms läuft (kein Hintergrunddienst).
Mit einem echten Funkgerät noch **nicht getestet** (nur mit simulierten Funkgeräten). iPhone: noch nicht (Test mit
dem Bluefy-Browser geplant). Die Weiterleitung von Text als Audio über Kenwood/POClink (FalconClaw) ist nicht drin.

## 5c. Meldungen, SR Recon und Karten (ab App 0.5.0)

**Meldungen:** im Chat *Anhängen › Meldung › 9-Liner MEDEVAC* oder *Lagemeldung*. Die Position ist schon eingetragen
(MGRS, Genauigkeit, Alter); *Neu bestimmen*, *Auf Karte wählen* oder *Von Hand*. *Prüfen* zeigt alle Zeilen, *Eilt*
gibt beim Empfänger einen lauten Alarm (die Push-Nachricht bleibt ohne Inhalt). Der Entwurf bleibt verschlüsselt auf
dem Handy, bis du sendest; Frequenz und Rufname merkt sich die App. Empfänger tippen *Quittieren*, du siehst wer und
wann. *Funk-Ansicht* zeigt eine Zeile nach der anderen groß, das Gitter ausgeschrieben zum Vorlesen. Wie Standort nur
an Grün und in Gruppen „Nur Grün“. **Kein Notruf:** bei Lebensgefahr zuerst 112.

**SR Recon verknüpfen:** Einstellungen › Verknüpfte Apps › *SR Recon* (oder die Frage, wenn Recon zum ersten Mal
anfragt). Recon sieht dann nur deine „Nur Grün“-Gruppen und die dort geteilten Live-Positionen (höchstens 8 Std
alt, nie deine eigene) und kann dein Live-Teilen in so einer Gruppe einschalten; im Chat steht dann „von SR Recon
eingeschaltet“ mit *Stopp*. Ab 0.6.0 geht das auch bei gesperrtem SR_Comms (Schalter *Teams für SR Recon auch
gesperrt*, Standard an): Recon bekommt dann Gruppennamen, Positionen und den Teilen-Status, Chats, Nachrichten und
Schlüssel bleiben gesperrt. Neue Positionen kommen nur, wenn SR_Comms seit dem Start des Handys einmal entsperrt war
und noch läuft; sonst zeigt Recon den letzten Stand mit Uhrzeit. Teilen beenden geht immer, Teilen starten braucht
SR_Comms einmal entsperrt. Schalter aus: Recon bekommt nur etwas, solange SR_Comms entsperrt ist.
Sichtungen aus Recon öffnen in SR_Comms eine Auswahl nur mit grünen Chats und Gruppen; gesendet wird erst, wenn du
bestätigst. Voraussetzung wie bei Field Kit: alle Apps mit dem gleichen Stoic-Ranger-Schlüssel signiert, Field Kit
zuerst installiert.

**Karten nur einmal auf dem Handy:** Ist SR Recon installiert und teilt seine Karten (in Recon: Einstellungen ›
Verknüpfte Apps › „Karten mit SR_Comms teilen“), liest SR_Comms die Karten von dort und lädt selbst keine mehr;
*Karten in SR Recon laden* öffnet Recon. Alte eigene Kopien löscht *Eigene Kopien löschen, die SR Recon hat*, aber nur
Dateien, die Byte für Byte gleich sind. Ohne Recon bleibt alles wie bisher (Nextcloud).

**Fingerabdruck (ab 0.6.0):** Standard zum Entsperren. Wer den Code ohne Fingerabdruck eingerichtet hat, wird einmal
gefragt „Fingerabdruck ab jetzt verwenden?“. Wer ihn in den Einstellungen ausschaltet, wird nie wieder gefragt.

**Neues Handy:** Ab 0.5.0 nimmt Android beim Umzug nichts von SR_Comms mit. Auf dem neuen Handy anmelden und den
Wiederherstellungsschlüssel eingeben; kam doch ein unlesbarer Rest mit (Umzug mit 0.3.0/0.4.0), startet SR_Comms
einfach neu wie frisch installiert, statt gesperrt zu bleiben.

## 5. Laufender Betrieb

| Aufgabe | So geht es |
|---|---|
| Löschfrist am Server (Standard 30 Tage) | `./set-retention.sh 7d` / `30d` / `90d` / `never`. In der App (Einstellungen) setzt du sie zusätzlich für die Räume, die du verwaltest. |
| Person entfernen | `./remove-user.sh anna` (Konto gesperrt, Geräte abgemeldet) und in Tailscale die Freigabe beenden. Verlässt jemand eine Gruppe, wechselt der Gruppenschlüssel automatisch. |
| Handy verloren (Mitglied) | Ab 0.3.0: auf dem neuen Handy anmelden + Wiederherstellungsschlüssel, dann ist alles wieder da (Bestätigungen, Nachrichten der Löschfrist). Wurde das alte Handy gestohlen: mit `./remove-user.sh` das Konto sperren. Ohne Schlüssel: neu bestätigen lassen. |
| Status | `docker compose ps` und `curl -s http://127.0.0.1:8008/health` (Antwort `OK`) |
| Protokoll bei Problemen | `docker compose logs --tail 100 synapse` |
| Neustart | `docker compose restart` (startet nach einem Stromausfall von selbst) |

## 6. Sicherung

Der Pi hält Konten, Räume, die verschlüsselten Nachrichten der letzten Tage und ab 0.3.0 die mit den
Wiederherstellungsschlüsseln verschlüsselten Schlüssel-Sicherungen der Mitglieder, aber **nichts**, womit er lesen kann.
Sichern lohnt sich trotzdem, damit nach einem SSD-Schaden nicht alle neu eingeladen werden müssen:

```
cd ~/sr-comms && docker compose stop
sudo tar czf ~/sr-comms-backup-$(date +%F).tgz .env data
docker compose start
```

Die Sicherung enthält das Datenbank-Passwort und den Server-Schlüssel: verschlüsselt und offline aufbewahren
(z. B. im Field-Kit-Vault), nicht unverschlüsselt in die Cloud.

## 7. Updates

Neue Versionen kommen als neuer Release-Ordner mit Hinweisen in der README. Server-Update:
`docker compose pull && docker compose up -d` (nach Anpassung der Versionen in `docker-compose.yml`, die im
Release-Paket schon steht). App-Update: neue APK über die alte installieren. **Wichtig:** eine neue APK muss mit dem
gleichen Schlüssel signiert sein wie die alte, sonst muss die App neu installiert werden und die Schlüssel auf dem
Handy sind weg.

## 8. Was bewusst (noch) nicht drin ist

Telefonie (geparkt), Text als Audio über Funkgeräte wie Kenwood/POClink (FalconClaw-Test erfolglos, geparkt), Post-Quanten-Schutz (kommt, sobald Matrix ihn anbietet), Verschlüsselung der Pi-SSD (geparkt),
iPhone und Laptop (später). Siehe Backlog `REMARKS.md`.

---

### Änderungen dieser Anleitung

| Version | Datum | Änderung |
|---|---|---|
| 0.1.0 | 15.12.2026 | Erste Fassung zu App und Server 0.1.0 |
| 0.2.0 | 16.12.2026 | App 0.2.0: Signatur mit Stoic-Ranger-Schlüssel, Hinweis zu Test-Versionen (Abschnitt 3), Vault einrichten (Abschnitt 3, Punkt 5) mit klaren Meldungen, Logo olivgrün; Server unverändert |
| 0.3.0 | 22.12.2026 | App 0.3.0: eigener Code, Wiederherstellungsschlüssel mit verschlüsselter Sicherung am Pi, 3 Versuche, Notlöschung „00“, Fingerabdruck abschaltbar (neu: Abschnitt 5a, Abschnitt 3 Punkt 3); Vault-Ordner wählbar und Umzug folgen (Abschnitt 3 Punkt 5); Handy verloren und Sicherung angepasst; Server unverändert |
| 0.4.0 | 27.12.2026 | App 0.4.0: Funk als zweiter Weg (Meshtastic) mit Kacheln, SOS, Funkstille, Reichweitentest, Team-Schlüssel und QR-Aufnahme (neu: Abschnitt 5b); Live-Standort auch dauerhaft, nur im eingeschalteten Chat, Team-Karte; Server unverändert |
| 0.5.0 | 27.12.2026 | App 0.5.0: Meldungen (9-Liner, Lagemeldung), Verknüpfung mit SR Recon, Karten aus SR Recon, Umzug auf ein neues Handy (neu: Abschnitt 5c); Server unverändert |
| 0.6.0 | 27.12.2026 | App 0.6.0: SR Recon sieht Teams auch bei gesperrtem SR_Comms (Schalter), Fingerabdruck als Standard (Abschnitt 5c); Server unverändert |
