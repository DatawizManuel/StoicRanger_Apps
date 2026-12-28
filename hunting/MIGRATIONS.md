# SR_Hunting: Datenformat

- **0.1.0** (Format 1): erste Version, keine Migration. Datei `db.enc` mit `{app:"sr-hunting", format:1, data:{hu:{v:1, ...}}}`.
  Regel für später: Migrationen fügen nur hinzu oder wandeln um, vorher Sicherung unter `backups/`, Daten einer neueren
  Version öffnen nur lesend.
- **0.1.1**: Format 1 unverändert, keine Migration.
- **0.1.2**: Format 1 unverändert, keine Migration.
