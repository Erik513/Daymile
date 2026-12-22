# Abgleich zwischen Geräten (vorbereitet, noch nicht angeschlossen)

Alles liegt weiter nur im Browser. Vorbereitet ist:

- **Eine Stelle für den Speicher:** `src/data/documents.mjs` nennt die Dokumente, `src/ui/public/app/core/documents.mjs` wählt den Speicher (heute `localStorage`).
- **Änderungszeiten:** Neben dem Inhalt steht in jedem Dokument `marks`: wann welcher Eintrag zuletzt geändert oder gelöscht wurde (`src/data/changes.mjs`). Alte Daten ohne Markierung gelten als am ältesten, umgewandelt werden muss nichts.
- **Zusammenführen:** `mergeDocuments` in derselben Datei nimmt je Eintrag die spätere Änderung.

Noch offen, wenn eine Datenbank dazukommt:

- Das Ergebnis vor dem Speichern mit dem Schema prüfen. Beispiel: Ein Gerät löscht einen Artikel, das andere setzt ihn auf die Einkaufsliste.
- Zwei Geräte, die getrennt angefangen haben, beim ersten Verbinden zuordnen (eigene Ids für Grundausstattung und Beispiele).
- Die Uhren der Geräte entscheiden, welche Änderung später war.
- Eigene Supabase (EU) je Nutzer; keine Adresse und kein Schlüssel im Repository.
