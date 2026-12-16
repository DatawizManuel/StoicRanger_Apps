# SR_Comms – Anleitung für den Admin

**Version 0.2.0 · Stand 16.12.2026** · gilt für App 0.2.0 und das Server-Paket 0.1.0 (für 0.2.0 unverändert)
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
3. Einmalig wird dein Schlüssel eingerichtet. In der Liste steht „Verbunden · geschlossener Server".
4. Push: **ntfy** installieren (F-Droid oder Play Store), in ntfy unter *Einstellungen* den Standard-Server auf die
   Push-Adresse (`…:9444`) setzen. Dann in SR_Comms › Einstellungen › *Push über ntfy* antippen.

5. Vault (Dateien über Nextcloud): SR_Comms › Einstellungen › *Nextcloud*. **Von SR Field Kit übernehmen** klappt nur,
   wenn Field Kit vor SR_Comms installiert wurde und mit demselben Stoic-Ranger-Schlüssel signiert ist. Sonst sagt die
   App genau, warum nicht, und du trägst Adresse, Benutzer und ein eigenes **Nextcloud-App-Passwort** von Hand ein
   (Nextcloud › Einstellungen › Sicherheit › Neues App-Passwort; nie das Hauptpasswort).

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

## 5. Laufender Betrieb

| Aufgabe | So geht es |
|---|---|
| Löschfrist am Server (Standard 30 Tage) | `./set-retention.sh 7d` / `30d` / `90d` / `never`. In der App (Einstellungen) setzt du sie zusätzlich für die Räume, die du verwaltest. |
| Person entfernen | `./remove-user.sh anna` (Konto gesperrt, Geräte abgemeldet) und in Tailscale die Freigabe beenden. Verlässt jemand eine Gruppe, wechselt der Gruppenschlüssel automatisch. |
| Handy verloren (Mitglied) | Alte Nachrichten auf dem Handy sind weg (es gibt bewusst keine Schlüssel-Sicherung am Server). Altes Gerät mit `./remove-user.sh` sperren, falls nötig neue Einladung; neues Handy neu bestätigen lassen. |
| Status | `docker compose ps` und `curl -s http://127.0.0.1:8008/health` (Antwort `OK`) |
| Protokoll bei Problemen | `docker compose logs --tail 100 synapse` |
| Neustart | `docker compose restart` (startet nach einem Stromausfall von selbst) |

## 6. Sicherung

Der Pi hält Konten, Räume und die verschlüsselten Nachrichten der letzten Tage, aber **keine** Schlüssel zum Lesen.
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

Telefonie (geparkt), Post-Quanten-Schutz (kommt, sobald Matrix ihn anbietet), Verschlüsselung der Pi-SSD (geparkt),
iPhone und Laptop (später). Siehe Backlog `REMARKS.md`.

---

### Änderungen dieser Anleitung

| Version | Datum | Änderung |
|---|---|---|
| 0.1.0 | 15.12.2026 | Erste Fassung zu App und Server 0.1.0 |
| 0.2.0 | 16.12.2026 | App 0.2.0: Signatur mit Stoic-Ranger-Schlüssel, Hinweis zu Test-Versionen (Abschnitt 3), Vault einrichten (Abschnitt 3, Punkt 5) mit klaren Meldungen, Logo olivgrün; Server unverändert |
