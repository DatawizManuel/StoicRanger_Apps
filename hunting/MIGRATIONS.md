# SR_Hunting: Datenformat

- **0.1.0** (Format 1): erste Version, keine Migration. Datei `db.enc` mit `{app:"sr-hunting", format:1, data:{hu:{v:1, ...}}}`.
  Regel für später: Migrationen fügen nur hinzu oder wandeln um, vorher Sicherung unter `backups/`, Daten einer neueren
  Version öffnen nur lesend.
- **0.1.1**: Format 1 unverändert, keine Migration.
- **0.1.2**: Format 1 unverändert, keine Migration.
- **0.1.3**: Format 1 unverändert. Neues Feld `set.off` (Liste von {from, to, note}); fehlt es, wird beim Laden eine
  leere Liste ergänzt (nur hinzufügen, nichts gelöscht).
