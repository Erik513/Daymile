# Plan: Haushalt in Daymile

Stand: 5. Dezember 2026 · Status: abgestimmt, noch nichts umgesetzt

## 1. Ziel und Entscheidungen

| Thema | Entscheidung |
|---|---|
| Einbindung | Fest integriert, mit derselben Model-, Daten- und UI-Schicht wie Planer und Fitness. Kein eigenes Projekt, kein iframe. |
| Umfang | Einkaufsliste (Menge + Einheit, nach Kategorien sortiert) und Vorrat (Lagerorte, Mindestbestand → Einkaufsliste, Gekauft → Vorrat) |
| Navigation | Eigener Hauptpunkt „Haushalt“ mit den Unterseiten **Einkauf** und **Vorrat** |
| Heute | Eine Haushaltskarte, die nur erscheint, wenn etwas ansteht (offene Einkäufe, knapper Vorrat) |
| Teilen | Später über die Datenbank (eigenes Supabase, nur auf Einladung). Der Haushalt wird **jetzt schon** so gebaut, dass er geteilt werden kann. |
| Rechte | Noch offen. Es gibt ein Rollenfeld pro Mitglied, vorerst dürfen alle alles. |
| Abschluss | Abgehakte Einträge kommen erst per „Einkauf abschließen“ in den Vorrat. |
| Vorbelegung | Kategorien und Lagerorte sind vorbelegt und lassen sich bearbeiten. |
| Bestand | Pro Artikel wählbar: genaue Menge mit Mindestbestand oder Füllstand „da / knapp / leer“ |
| Eingabe | Ein Feld, in dem Menge, Einheit und bekannte Artikel erkannt werden („2 Milch“, „500 g Hack“) |
| Später | Mehrere Listen oder Läden, Vorschläge aus dem Verlauf, Ablaufdaten, Barcode, Haushaltsaufgaben |

## 2. Warum integriert und nicht wie die Reisen

Die Reisen sind eine eigenständige App (eine Datei mit 190 KB, als iframe eingebettet, eigener localStorage, Abstimmung über `postMessage`). Daran sieht man die Kosten dieses Wegs:

- Design, Sprache und Dunkelmodus mussten nachträglich angeglichen werden (`syncTripsAppearance`).
- Es gibt kein gemeinsames Datenmodell, keine Tests im Daymile-Stil und keine Backups über Daymile.
- Für die Datenbank bräuchte man eine **zweite** Synchronisation.

Integriert bekommt der Haushalt dagegen ohne Mehraufwand:

- dasselbe Design und dieselben Bausteine (Zeilen, Dialoge, Chips, Leere-Zustände)
- Befehle mit Revisionsprüfung, Undo-Toast, Suche, Backup und Autobackup
- die spätere Synchronisation, die für alle Bereiche gemeinsam gebaut wird

## 3. Architektur

### 3.1 Ein eigener Bereich, nicht im Planer-Dokument

Der Haushalt wird geteilt, der persönliche Planer nicht. Deshalb bekommt der Haushalt ein **eigenes Dokument** mit eigener Revision:

```
localStorage
  daymile-workspace   → persönlicher Planer (wie heute)
  daymile-household   → Haushalt (neu)
```

Der Aufbau folgt den bestehenden Schichten:

| Schicht | Planer (heute) | Haushalt (neu) |
|---|---|---|
| Daten | `data/browser-repository.mjs`, `workspace-schema.mjs` | dasselbe Repository, parametrisiert mit Schlüssel und Prüffunktion; `data/household-schema.mjs` |
| Model | `model/planner.mjs`, `commands.mjs`, `snapshot.mjs` | `model/household/service.mjs`, `commands.mjs`, `snapshot.mjs`, `stock.mjs` |
| UI | `app/views.mjs`, `store.mjs` | `app/household.mjs`, Store-Erweiterung |

`browserRepository(storage)` wird zu `browserRepository(storage, { key, isContent })`. Planer und Haushalt nutzen dieselbe Implementierung. Das ist die Naht, an der später das Supabase-Repository andockt.

### 3.2 Vorbereitet für das Teilen

- Jeder Artikel ist ein eigener Datensatz mit `id` und `changedAt`. In der Datenbank wird später jeder Artikel eine eigene Zeile. Wenn zwei Personen gleichzeitig verschiedene Artikel ändern, gibt es dann keinen Konflikt.
- Alle Änderungen laufen über Befehle (`addItem`, `check`, `setStock` …). Offline werden genau diese Befehle in die Warteschlange gelegt und nachgesendet.
- Das Dokument hat schon jetzt `members: [{ id, name, role: 'owner' }]`. Lokal steht dort nur „Ich“.
- Der Haushalt hat eine eigene `id`. Später kann man damit mehreren Haushalten angehören.

## 4. Datenmodell

Ein **Artikel** ist das gemeinsame Ding, das im Vorrat liegt und auf die Liste kommt. Ein **Einkaufseintrag** ist ein Posten auf der Liste und zeigt immer auf einen Artikel. Etwas Neues wie „Geschenkpapier“ wird beim Eintippen automatisch ein Artikel ohne Vorratsführung (`stockMode: 'none'`). Er erscheint nicht im Vorrat, wird aber beim nächsten Mal wiedererkannt.

```js
household = {
  id, name: 'Haushalt',
  members: [{ id, name, role }],
  categories: [{ id, name, key? }],       // Ladenreihenfolge = Reihenfolge der Liste; key = unveränderte Vorgabe
  locations:  [{ id, name, key? }],       // Kühlschrank, Tiefkühler, Vorratsschrank, Keller, Bad
  articles: [{
    id, name, categoryId, locationId,
    unit,                                  // 'piece' | 'pack' | 'g' | 'kg' | 'ml' | 'l'
    stockMode,                             // 'amount' (genaue Menge) | 'level' (Füllstand) | 'none' (nur für die Liste)
    stock,                                 // bei 'amount': aktueller Bestand (in Tausendsteln wie im Planer)
    minStock,                              // bei 'amount', optional; darunter → Einkaufsliste
    level,                                 // bei 'level': 'ok' | 'low' | 'empty'; 'low' und 'empty' → Einkaufsliste
    notes, changedAt
  }],
  shopping: [{
    id, articleId,                         // Kategorie kommt vom Artikel
    quantity?, unit?,                      // ohne Menge: einfach „Milch“
    checkedAt?,                            // im Wagen
    source: 'manual' | 'lowStock',
    addedBy, changedAt
  }],
  lastFinish?                              // Stand vor dem letzten „Einkauf abschließen“, nur bis zur nächsten Änderung
}
```

**Einheiten:** Es gibt eine feste kleine Liste. Umgerechnet werden nur g↔kg und ml↔l. Wird ein Artikel im Vorrat nach Menge geführt, muss ein Listeneintrag in einer umrechenbaren Einheit sein. Sonst kommt ein Hinweis („Milch wird im Vorrat in l geführt …“), statt dass geraten wird. Eine Zahl ohne Einheit nimmt die Einheit des Artikels.

## 5. Abläufe

1. **Mindestbestand → Einkaufsliste:** Fällt `stock` unter `minStock` oder wird ein Füllstand-Artikel auf „knapp“ bzw. „leer“ gesetzt, legt das Model einen Eintrag mit `source: 'lowStock'` an. Die Menge reicht bis zum Mindestbestand, gerundet auf ganze Packungen oder Stück. Gibt es schon einen Eintrag für den Artikel, entsteht kein doppelter. Löscht man den automatischen Eintrag von Hand, kommt er erst wieder, wenn sich der Bestand erneut ändert.
2. **Abhaken im Laden:** Abhaken setzt `checkedAt`, und der Eintrag rutscht nach unten in „Im Wagen“. Undo funktioniert wie bei Aufgaben.
3. **Einkauf abschließen:** Alle abgehakten Einträge mit Artikel erhöhen den Vorrat um ihre Menge (Füllstand-Artikel gehen auf „da“) und werden entfernt. Einträge für Artikel ohne Vorratsführung werden nur entfernt. Das geschieht in einem Befehl und lässt sich rückgängig machen. Beim Abhaken selbst ändert sich der Vorrat nicht, Fehlklicks im Laden bleiben also folgenlos.
4. **Verbrauchen:** Mit „−“ wird der Bestand gesenkt, bei Füllstand-Artikeln tippt man auf „knapp“ oder „leer“. Beides kann Regel 1 auslösen.
5. **Schnell-Eingabe:** Erkannt werden eine führende Zahl („2 Milch“), eine Zahl mit Einheit („500 g Hack“, „1,5 l Wasser“) und bekannte Artikel per Name, ohne Groß- und Kleinschreibung. Bei einem bekannten Artikel werden Kategorie und Einheit übernommen. Unbekannte Namen werden zu einem neuen Artikel ohne Vorratsführung. Den kann man später auf Menge oder Füllstand umstellen.

## 6. Oberfläche

- **Navigation:** Neuer Hauptpunkt „Haushalt“ (Icon Haus) zwischen Fitness und Reisen, unten in der Handy-Leiste genauso. Im Header steht eine kompakte Zahl („5 offen“) wie bei den anderen Bereichen.
- **Einkauf:**
  - Die Liste ist nach Kategorien in Ladenreihenfolge gruppiert.
  - Oben ist ein Schnell-Eingabefeld („2 Milch“ → Menge 2, passender Artikel wird erkannt).
  - Die Zeilen haben große Tipp-Flächen, abgehakte Einträge stehen unten.
  - Darunter folgt der Knopf „Einkauf abschließen“.
- **Vorrat:**
  - Nach Lagerort gruppiert. Mengen-Artikel zeigen Bestand mit Einheit und „−/+“, Füllstand-Artikel drei Chips „da / knapp / leer“. Ein Badge „knapp“ erscheint, wenn der Bestand unter dem Mindestbestand liegt. Beide Zeilenarten sind gleich hoch, und die Bedienelemente stehen an derselben Stelle.
  - Ein Filter zeigt nur knappe Artikel.
- **Dialoge:** Artikel-Editor und Aktionen (drei Punkte) bauen auf den bestehenden Dialogen auf: gleicher Footer, Notizen oben, Löschen mit Undo.
- **Heute:** Die Karte „Haushalt“ erscheint nur, wenn es offene Einkäufe oder knappe Artikel gibt. Sie zeigt etwa „5 Dinge einkaufen · Kaffee knapp“ und springt per Klick in den Bereich.
- **Überall mitgedacht:**
  - Suche über Artikel und Listeneinträge
  - Backup, Autobackup und Wiederherstellen schließen den Haushalt ein
  - Einstellungen bekommen einen Abschnitt „Haushalt“ mit Kategorien, Lagerorten und Einheiten
  - Beispieldaten für den ersten Start, die man mit dem bestehenden Knopf wieder entfernen kann
  - Deutsch und Englisch, hell und dunkel, PC und Handy (390 und 320 px)

## 7. Betroffene Stellen im Code

| Bereich | Dateien |
|---|---|
| neu | `src/data/household-schema.mjs`, `src/model/household/*.mjs`, `src/ui/public/app/household.mjs`, `tests/household.test.mjs` |
| angepasst | `data/browser-repository.mjs` (Schlüssel und Prüfung als Parameter), `app/store.mjs` (zweiter Store oder ein Store mit Bereichen), `app.mjs` (Route, Navigation, Header-Zahl), `index.html` (Navigationspunkt), `app/views.mjs` (Heute-Karte), `app/search.mjs`, `app/backup.mjs`, `app/autobackup.mjs`, `app/settings.mjs`, `app/icons.mjs`, `styles.css`, `sw.js` (neue Datei im Cache), `tests/ui.test.mjs`, `tests/layout.test.mjs` |

## 8. Phasen

Jede Phase ist für sich nutzbar und wird einzeln live gestellt.

1. **Fundament:** Repository parametrisieren, Haushalts-Schema, Model mit Befehlen und Snapshot, Model-Tests. Noch keine Oberfläche.
2. **Einkaufsliste:** Navigation, Seite „Einkauf“, Schnell-Eingabe, Abhaken, Undo, Kategorien. Hier ist der Haushalt zum ersten Mal nutzbar.
3. **Vorrat:** Seite „Vorrat“, Lagerorte, Mindestbestand → Liste, Einkauf abschließen → Vorrat.
4. **Einbindung:** Heute-Karte, Suche, Backup und Autobackup, Einstellungen, Beispieldaten.
5. **Datenbank (separat geplant):** Supabase-Repository für Planer, Reisen und Haushalt, Anmeldung per E-Mail-Link, Offline-Warteschlange, Mitglieder per Einladung.

## 9. Geklärte Fragen (5. Dezember 2026)

1. Einkauf abschließen erfolgt **per Knopf**, nicht beim Abhaken.
2. Kategorien und Lagerorte sind **vorbelegt** und lassen sich bearbeiten.
   - Kategorien: Obst & Gemüse, Brot & Backwaren, Kühlregal, Fleisch & Fisch, Tiefkühl, Vorrat & Konserven, Getränke, Drogerie, Haushalt, Sonstiges
   - Lagerorte: Kühlschrank, Tiefkühler, Vorratsschrank, Keller, Bad
3. Bestand **pro Artikel wählbar**: genaue Menge mit Mindestbestand oder Füllstand „da / knapp / leer“
4. **Ein Eingabefeld**, das Menge, Einheit und bekannte Artikel erkennt

## 10. Stand der Phasen

- **Phase 1 (Fundament): umgesetzt.** Repository mit Schlüssel und Prüfung als Parameter, `data/household-schema.mjs`, `model/household/` (commands, units, defaults, snapshot, service), `tests/household.test.mjs`. Noch ohne Oberfläche.
- **Phase 2 (Einkaufsliste): umgesetzt.** Navigationspunkt „Haushalt“ (die Handy-Leiste hat jetzt 5 Plätze), Seite „Einkaufsliste“ mit Schnell-Eingabe, Gruppen in Ladenreihenfolge, gleich hohen Zeilen und Mengen in einer eigenen Spalte. Abgehakte Einträge bleiben wie im Planer kurz an ihrem Platz und werden nicht durchgestrichen. „Im Wagen“ mit „Einkauf abschließen“ und Rückgängig. Dialog pro Eintrag (Menge, Einheit, Kategorie des Artikels, von der Liste nehmen mit Rückgängig). Ein Schalter „Haushalt“ unter Einstellungen → Bereiche.
- **Phase 3 (Vorrat): umgesetzt.** Seite „Vorrat“ neben der Einkaufsliste (Umschalter oben; „Haushalt“ öffnet die zuletzt benutzte Seite). Artikel nach Lagerort gruppiert, Filter „Alle / Knapp“. Artikel mit Menge haben − Menge + (Schritt je Einheit: 1 Stück/Packung, 100 g/ml, 0,5 kg/l). Artikel mit Füllstand haben Da / Knapp / Leer. Beide Bedienelemente haben dieselbe Breite und denselben Rahmen, und alle Zeilen sind gleich hoch; unter 360 px rutscht das Bedienelement bei allen Zeilen in eine zweite Zeile. Wird ein Artikel knapp, kommt er von selbst auf die Liste; abgeschlossene Einkäufe füllen den Vorrat. Ein Artikel-Dialog (auch aus der Einkaufsliste über „Artikel bearbeiten“) bietet Name, Kategorie, Lagerort und die Art der Führung (Menge / Füllstand / Gar nicht) mit Einheit, Bestand, Mindestbestand und Notiz; g↔kg und ml↔l rechnen die Zahlen mit um. Löschen ist mit Rückgängig möglich. Artikel nur für die Liste stehen eingeklappt unter „Nur für die Einkaufsliste“.
- **Phase 4 (Einbindung): umgesetzt.**
  - **Heute:** Eine Karte „Haushalt“ in der Form der Reise-Erinnerung, nur wenn etwas ansteht („3 Dinge einkaufen · Kaffee und Spülmittel knapp“). „Öffnen“ führt zur Einkaufsliste, oder zum Vorrat, wenn nur etwas knapp ist.
  - **Suche:** Findet Artikel über Name, Notiz, Kategorie und Lagerort. Die Zeile zeigt Vorrat und „auf der Liste“, ein Klick öffnet den Artikel-Dialog.
  - **Sicherung:** Die Sicherungsdatei, Teilen und die automatischen Kopien enthalten den Haushalt als Feld `household`. Beim Einspielen wird er mit ersetzt; ältere Sicherungen ohne Haushalt lassen ihn unverändert.
  - **Einstellungen → Haushalt:** Kategorien (Ladenreihenfolge) und Lagerorte anlegen, umbenennen, verschieben und löschen (mit Rückfrage; die Artikel bleiben). Der Bereich ist nur sichtbar, solange „Haushalt“ eingeschaltet ist. Einheiten bleiben fest (Stück, Packung, g, kg, ml, l).
  - **Beispiele:** Ein neuer Haushalt startet mit fünf Beispielartikeln (auf Englisch übersetzt angezeigt). „Beispiele entfernen“ unter „Über“ entfernt sie zusammen mit den Planer-Beispielen; bearbeitete Artikel bleiben.
- **Überarbeitung nach den ersten Rückmeldungen: umgesetzt.**
  - **Grundausstattung:** Ein neuer Haushalt startet statt mit Beispielen mit 46 üblichen Artikeln (`model/household/basics.mjs`), alle nach Menge geführt, Ist 0, ohne Soll; so landet nichts von selbst auf der Liste. `key` markiert einen unveränderten Grundartikel (auf Englisch übersetzt angezeigt; Umbenennen entfernt ihn). Im Modus „Soll festlegen“ lassen sich ungenutzte Grundartikel (Ist 0, kein Soll, nicht auf der Liste) auf einmal entfernen (mit Rückgängig) und fehlende wieder ergänzen. Neuer Standard-Lagerort „Unter der Spüle“.
  - **Ist und Soll:** Der Mindestbestand heißt jetzt „Soll“. Liegt das Ist darunter, kommt die fehlende Menge auf die Liste; mehr als das Soll ist in Ordnung; ohne Soll kommt nichts von selbst auf die Liste. Jede Vorratszeile zeigt darunter „Soll 4 Pck.“, „Kein Soll“ oder „Nach Füllstand“.
  - **Schneller anlegen und abarbeiten:** Schnelleingabe oben im Vorrat („3 Nudeln“ setzt das Ist, ein neuer Name wird ein Artikel, Grundartikel bringen Kategorie, Lagerort und Einheit mit). Ist und Soll werden nie in derselben Ansicht und nie per Tastatur geändert: im Vorrat das Ist mit − / +, unter „Soll festlegen“ das Soll mit − / + (unter 0 kein Soll mehr). Der Artikel-Dialog hat keine Mengenfelder. Die Zeile zeigt „1/4 Pck.“ farbig: rot leer, orange unter der Hälfte, gelb ab der Hälfte, grün ab dem Soll; ohne Soll nur den Bestand. Oben filtern Suche, Zustand, Lagerort und Kategorie. Befehle `addStockItem`, `adjustTarget`, `setTarget`, `addBasics`, `removeUnusedBasics`.
  - **Mehrere Haushalte:** Jeder Haushalt ist ein eigenes Dokument (`daymile-household`, weitere unter `daymile-household-<id>`), die Liste und der geöffnete stehen unter `daymile-households`. Die Schaltfläche mit dem Haushaltsnamen neben dem Seitenumschalter öffnet die Liste zum Wechseln und Anlegen; umbenennen und löschen unter Einstellungen → Haushalt. Die Sicherung enthält alle Haushalte (`households`, dazu `household` für ältere Versionen).
  - **Private Lagerorte:** Ein Lagerort kann privat sein (`private`, `ownerId`; Schloss in den Einstellungen und an der Überschrift im Vorrat). Wirksam wird das erst mit mehreren Mitgliedern in Phase 5: dann sehen nur die Besitzer ihn.
