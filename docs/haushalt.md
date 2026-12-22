# Haushalt

Einkaufsliste und Vorrat als eigener Bereich in Daymile. Diese Datei beschreibt, wie er gebaut ist und was noch aussteht.

## Funktionen

- **Einkaufsliste:** Ein Feld erkennt Menge, Einheit und bekannte Artikel („2 Milch“, „500 g Hack“, auch hinten wie „Milch 2“). Abgehaktes liegt „im Wagen“; erst **Einkauf abschließen** bucht es in den Vorrat, das lässt sich rückgängig machen.
- **Im Laden:** Ein Tipp auf die Zeile hakt ab, die Menge rechts öffnet den Eintrag (− / +, Notiz, für wen; Kategorie und Artikel unter „Mehr“). „Im Wagen“ ist eingeklappt, „Einkauf abschließen“ bleibt unten erreichbar, der Bildschirm bleibt an.
- **Vorschläge:** Beim Tippen erscheinen passende Artikel, bei leerem Feld die oft gekauften (`bought` am Artikel, gezählt beim Abschließen).
- **Einstellungen → Haushalt → Einkaufsliste:** Antippen hakt ab, Vorschläge, Bildschirm wach halten, „Im Wagen“ eingeklappt. Kategorien, Lagerorte, Personen, Haushalte und Grundausstattung werden dort unter „Verwalten“ gepflegt; auf der Liste erscheint die Haushaltswahl erst bei mehr als einem Haushalt.
- **Vorrat:** „Fehlt oder knapp“ steht oben, darunter die Lagerorte zum Aufklappen; Suche, die Auswahl „Alle / Fehlt / Auf der Liste“ und ein Filter für Lagerort und Kategorie. Ein Artikel kann an einem zweiten Lagerort liegen.
- **Führung je Artikel:** nach Füllstand (Da / Knapp / Leer), nach Menge mit Soll, oder gar nicht (nur für die Liste).
- **Ein Bedienelement je Zeile:** der Füllstand (ein Tipp geht zum nächsten) oder − / + für den Bestand. Das Soll steht im Artikel.
- **Personen:** Unter Einstellungen → Haushalt legst du Personen an (die erste, „Ich“, ist der Besitzer). Artikel und Listeneinträge können für eine oder mehrere Personen sein; ohne Auswahl sind sie **für alle** (Standard). „Alle“ und eine Person zusammen heißt: für alle und für diese Person zusätzlich (eine Zeile, eine Menge; in der Schnelleingabe auch „@alle @Anna“, oder für eine Person hinzufügen, was schon für alle auf der Liste steht). „Zahnpasta @Anna“ in der Schnelleingabe oder die Auswahl „Für“ neben dem Feld setzt es gleich; die Zuordnung gehört zum Artikel: Änderst du sie im Vorrat oder auf der Einkaufsliste, gilt sie an beiden Stellen. Einkaufsliste und Vorrat lassen sich nach Person filtern (dann nur, was ihr zugeordnet ist; Neues ist in dieser Ansicht gleich für sie). Mit nur einer Person erscheint davon nichts. Eine entfernte Person macht ihre Dinge wieder zu „für alle“.
- **Kategorie wird erraten:** Ein neuer Artikel der Schnelleingabe landet im passenden Ladenbereich (Grundartikel nach ihrer Kategorie, sonst nach Stichwörtern wie „Äpfel“, „Hack“, „Spülmittel“); ein unbekanntes Wort bleibt ohne Kategorie.
- **Mehrere Haushalte**, jeder mit eigenen Kategorien, Lagerorten und Artikeln. Ein neuer startet leer; die Grundausstattung üblicher Artikel lässt sich im Vorrat oder unter Einstellungen → Haushalt hinzufügen.
- **Private Lagerorte** sind vorbereitet und wirken erst beim Teilen.

## Regeln

- Ist nur noch die Hälfte des Solls oder weniger da, oder steht der Füllstand auf „Knapp“ oder „Leer“, kommt der Artikel einmal auf die Liste. Ohne Soll kommt ein Mengen-Artikel nie von selbst darauf.
- Nimmt man diesen Eintrag von Hand herunter, bleibt er weg, bis sich der Bestand wieder ändert.
- Einheiten: Stück, Packung, g, kg, ml, l. Umgerechnet werden nur g↔kg und ml↔l.
- Mengen sind ganze Zahlen in Tausendsteln, wie im Planer.

## Aufbau

| Schicht | Dateien |
| --- | --- |
| Daten | `src/data/household-schema.mjs`, gespeichert über `src/data/browser-repository.mjs` |
| Model | `src/model/household/` (Befehle, Einheiten, Grundausstattung, Snapshot, Service) |
| UI | `src/ui/public/app/household/`, `src/ui/public/styles/household.css` |
| Tests | `tests/model/household.test.mjs`, `tests/browser/household.test.mjs` |

Gespeichert wird in `localStorage`: `daymile-household`, weitere unter `daymile-household-<id>`; welche es gibt und welcher offen ist, steht in `daymile-households`. Die Sicherung enthält alle.

## Vorbereitet für das Teilen

Der Haushalt ist ein eigenes Dokument mit eigener `id`, getrennt vom persönlichen Planer. Jeder Artikel und Eintrag hat `id` und `changedAt` und kann in einer Datenbank eine eigene Zeile werden. Alle Änderungen laufen über Befehle, die sich offline sammeln und nachsenden lassen. `members` (mit Rolle) sind die Personen; `forIds` an Artikel und Eintrag nennt ihre Ids (`forAll`: zusätzlich für alle), so lässt sich später jede Person mit einem Konto verknüpfen, ohne die Artikel anzufassen.

## Noch offen

- **Datenbank:** eigenes Supabase (EU), Anmeldung per E-Mail-Link, Offline-Warteschlange, Mitglieder per Einladung, gemeinsam für Planer, Reisen und Haushalt. Lokal und offline bleibt der Standard; URL und Schlüssel kommen nie ins Repository.
- Rechte der Mitglieder.
- Später: mehrere Listen oder Läden, Vorschläge aus dem Verlauf, Ablaufdaten, Barcode, Haushaltsaufgaben.
