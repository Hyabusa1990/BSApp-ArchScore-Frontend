# FACHLICHKEIT.md

Domänenwissen zum Bogensport-Liga-Wettkampf, unabhängig von Tech-Stack/Tooling — gilt für jeden Coding-Agenten, der an ArchScore arbeitet. Technisches/Architektur-Wissen steht in `CLAUDE.md`.

## Was ArchScore tut

Live-Ergebnisanzeige für Zuschauer bei Bogensport-Liga-Wettkämpfen: Die Pfeilwerte sollen für Zuschauer sichtbar sein, **bevor** sie an der Scheibe offiziell in den Schusszettel (analog oder digital) eingetragen werden. Kernidee: **pro Scheibe ein Spotter** beobachtet diese eine Scheibe durchs Fernglas und tippt die Werte sofort auf einem Tablet ein — parallel zum eigentlichen, autoritativen Schusszettel-Prozess.

## Migrations-Prinzip: 1:1 übernehmen, nichts neu erfinden

Design, Größenverhältnisse und Verhalten der Binocular-/Display-Screens sind im Referenzprojekt bereits mit den Nutzern (Spottern, Kampfrichtern, vor Ort) abgestimmt — das ist kein Rohentwurf. Bei der Migration hierher: Layout, Proportionen (`clamp()`-Formeln, Seitenverhältnisse, Touch-Target-Größen), Farbschema (Ringfarben-Zuordnung, Status-Farben) und Verhalten (optimistisches UI, 3-Sekunden-Polling, Bestätigungsschritte, Zustandsübergänge) **so übernehmen wie sie sind**. Nicht redesignen oder "verbessern", auch wenn aus reiner Code-Sicht ein anderer Ansatz naheliegt — vor Ort am Schießstand ist das schon geprüftes, funktionierendes Verhalten.

## Wettkampfstruktur

- **Begegnung** = zwei Mannschaften gegeneinander, je eine auf einer eigenen **Scheibe**. Eine Begegnung nutzt also 2 Scheiben — und damit auch 2 Spotter (einen pro Scheibe), aber nur 1 Display (siehe Display-Workflow unten). Feste Scheiben-Paarung: **Scheibe 1 gegen 2, 3 gegen 4, 5 gegen 6, 7 gegen 8**.
- **Runde** = alle gleichzeitig laufenden Begegnungen eines Zeitslots (typisch 4 Begegnungen = 8 Scheiben gleichzeitig aktiv).
- **Match** (eine Seite einer Begegnung, eine Mannschaft an einer Scheibe) läuft über **5 Sätze**.
- Pro Satz schießen die **3 Schützen** der Mannschaft je **2 Pfeile** → 6 Pfeile pro Satz, in fester Reihenfolge (Position 1, 2, 3, jeweils 2 Pfeile).
- **Ringzahl-Kodierung**: 10–1 = Ringzahl, Fehlschuss ("M" = Miss) = **0** (nicht `null`!), noch nicht erfasst = `null`. Diese Unterscheidung ist wichtig — 0 und "nicht erfasst" sind fachlich verschiedene Zustände.
- **Satzpunkte** (genaue Regel): pro Satz vergleicht man die Ringsumme (Summe aller Pfeilwerte) beider Mannschaften — die Mannschaft mit mehr Ringen bekommt **2 Satzpunkte**, bei Gleichstand bekommen **beide 1 Satzpunkt**.
- **Matchende**: eine Mannschaft hat gewonnen (Match beendet), sobald sie **6 oder mehr Satzpunkte** erreicht — das kann schon vor Satz 5 feststehen, da der Rückstand rechnerisch nicht mehr aufholbar ist. Steht es nach allen 5 Sätzen **5:5**, ist das Match unentschieden beendet — **kein Stechen/Shoot-off**, bewusst nicht vorgesehen.

## Rollen an der Scheibe / im System

- **Schütze**: schießt, Werte landen offiziell im Schusszettel (Wahrheit).
- **Spotter/Fernglas-Scorer** ("Binocular"): **einer pro Scheibe** (nicht pro Begegnung), beobachtet durchs Fernglas, erfasst Pfeilwerte vorläufig, sofort nach jedem Schuss, auf einem Tablet — bevor der Schütze offiziell bestätigt. Diese vorläufigen Werte sind reine Vorschau für die Anzeige, nicht die Wahrheit.
- **Zuschauer**: sehen nur den Bildschirm zwischen den Scheiben, keine Interaktion.
- **Turnierleitung/Admin** (Account-Rolle, Verwaltungsoberfläche): siehe eigener Abschnitt unten — andere Achse als diese drei, kein Zugang an der Scheibe selbst.

Wichtig: Schütze/Spotter/Zuschauer authentifizieren sich **nie** über ein Benutzerkonto — immer passwortlos über einen zweckgebundenen Token in der URL (Display-JWT, Tablet-QR-Token). Das Account-`role`-Feld (`user`/`admin`, siehe „Veranstaltungs-Setup und Admin-Workflow") betrifft ausschließlich die Verwaltungsoberfläche, nicht diese drei Rollen.

(Eine Kampfrichter-Rolle war ursprünglich angedacht, wird aber nicht gebraucht — kein System-Zugang, kein Feature dafür.)

## Spotter-Workflow (Referenz: `binocular`-Route)

- Tablet pro Scheibe, aufgerufen über eine token-basierte URL (`event_token` + `scheibennummer`), kein Login nötig.
- Zeigt satzweise alle 6 Pfeilfelder des aktuellen Satzes; Keypad mit 10–6+M groß/permanent, 5–1 hinter Einblenden-Button (selten gebraucht).
- **Bewusste Abweichung vom Referenzprojekt** (Entscheidung Auftraggeber, 2026-09-28, Issue #25): Die 6 Pfeilfelder stehen in **einer Zeile**, nach Schütze gruppiert (2|2|2), statt wie im Referenzprojekt in 3 Zeilen à 2 Pfeile — auf Tablet und Smartphone. Unter 576 px Breite (Smartphone hoch) zusätzlich kleinere Felder und flachere Tasten, damit alles ohne Scrollen passt.
- Werte werden **optimistisch** sofort angezeigt, dann an den Server geschickt — Spotter tippt im Takt, ohne auf Netzwerk zu warten.
- Bereits erfasste Pfeile sind antippbar zur nachträglichen **Korrektur**; es gibt zusätzlich **Undo** (nimmt den letzten Pfeil zurück, autoritativ vom Server).
- Nach 6 Pfeilen: Satz muss aktiv vom Spotter **bestätigt** werden ("Satzende bestätigen"), bevor der nächste Satz beginnt — kein automatischer Übergang.
- Sonderfall **"ohne digitale Meldung"**: wenn die Mannschaftsaufstellung (welche 3 Schützen) nicht digital gemeldet wurde, muss der Spotter das explizit bestätigen, bevor er weiter Pfeile erfassen kann — Treffer können aber grundsätzlich auch vor jeder Meldung eintrudeln.
- Polling alle 3 Sekunden gegen den Server (kein Login/Auth über URL-Token hinaus, mobile-first, Touch-Targets ≥48px).

## Display-Workflow (Referenz: `display`-Route)

- **Ein Bildschirm pro Begegnung**, physisch zwischen den beiden zugehörigen Scheiben aufgestellt (42–49", 20–30 m Leseabstand — UI-Größen entsprechend dominant).
- **Pairing statt Login**: Bildschirm ruft beim ersten Start eine Registrierungs-URL auf, bekommt einen 6-stelligen Pairing-Code angezeigt (wie Chromecast/Smart-TV-Pairing) und pollt, bis ein Admin ihn im Verwaltungsbereich einer Begegnung/zwei Scheibennummern zuordnet.
- Einmal gepaired, zeigt der Bildschirm **automatisch über alle Runden hinweg**, was gerade auf seinen zwei fest zugeordneten Scheibennummern läuft — kein erneutes Pairing pro Runde nötig.
- Zeigt beide Mannschaften nebeneinander (jede zu "ihrer" Scheibe hin orientiert), pro Seite ein Status: `WARTET` → `SCHUETZEN_GEMELDET` → `SATZ_LAEUFT` ⇄ `SATZ_FERTIG` (pro Satz wiederholt) → `MATCH_FERTIG`.
- Zeigt die Pfeile des **aktuell offenen Satzes** (wächst von links nach rechts; immer 6 Felder reserviert, noch nicht geschossene Pfeile als leere graue Kästchen, damit sich die Feldgröße nicht ändert — Entscheidung Gero, 2026-10-12), plus Ringsumme des Satzes und, sobald ein Satz bestätigt ist (`currentSetConfirmed`), die Satzergebnisse und Satzpunkte farblich (führt/liegt zurück). In diesem Zwischenstand zeigt ein graues Kästchen je noch möglichen weiteren Satz (frühestmöglicher Abschluss: Felder gesamt = gespielte Sätze + aufgerundet (6 − Satzpunkte des Führenden) / 2, max. 5; z. B. 0:0 → 3, 2:0 → 3, 2:2 → 4, 4:2 → 4, 4:4 → 5, 5:3 → 5). Die Satzergebnis-Kästchen sind dabei immer so groß wie bei 5 Sätzen, egal wie viele zu sehen sind (Entscheidung Auftraggeber, 2026-12-13, Issue #62). Die Zahlen in allen Kästchen und Boxen sind bewusst größer als in den Proportionen des Referenzprojekts, die Kästchen selbst nicht (Entscheidung Auftraggeber, 2026-12-13, Issue #63). Schützennamen werden nie abgeschnitten: Vorname klein oben, Nachname groß darunter; was nicht in die Kachel passt, wird kleiner geschrieben (Entscheidung Auftraggeber, 2026-12-13, Issue #61).
- **Bewusste Erweiterung ggü. dem Referenzprojekt** (Entscheidung Auftraggeber, 2026-09-28, Issue #27): Neue Pfeile rasten animiert ein (~400 ms; mehrere Pfeile aus einer Abfrage nacheinander, ~150 ms versetzt), Ringsumme und Satzpunkte pulsieren kurz bei Änderung — damit Zuschauer die Änderung aus der Distanz wahrnehmen. Keine Animation beim ersten Laden, bei Undo/Korrektur, zwischen den Sätzen und bei aktivierter Einstellung „Bewegung reduzieren".

## Veranstaltungs-Setup und Admin-Workflow

> Quelle: Nutzerbeschreibung + Mockups/Ablauf-Skizzen in `/home/gero/Downloads/Spotter-Bildschirm/` (siehe Referenzen unten). Das dortige `Ablauf.md` ist explizit als „ENTWURF – noch nicht abgestimmt" markiert — anders als die Binocular-/Display-UI im Referenzprojekt (siehe Migrations-Prinzip oben) ist dieser Teil **kein** fertig abgestimmtes Verhalten, sondern Diskussionsstand. Als Design-Richtung/Ausgangspunkt behandeln, nicht als fixe Vorgabe.

**Account-Rollen** (`User.role`, siehe `src/lib/api/auth.ts`) — genau zwei, keine weiteren:

- **`user`**: normaler registrierter Account, verwaltet **nur eigene** Veranstaltungen (Ownership-Scoping — ein `user` sieht/ändert nie Veranstaltungen eines anderen `user`, analog zum `owner`-Feld im `scoring`-Referenzprojekt).
- **`admin`**: verwaltet zusätzlich **alle** Benutzer und **alle** Veranstaltungen, nicht nur eigene.

Diese Achse ist unabhängig von den Wettkampf-Rollen (Schütze/Spotter/Zuschauer, siehe oben) — die Verwaltungsoberfläche ist die einzige Stelle in ArchScore, die echten Benutzerkonto-Login (statt passwortloser Token-URLs) braucht.

1. **Veranstaltung anlegen**: ein `user` (oder `admin`) legt eine Veranstaltung an — gehört danach diesem Account (Ownership).
2. **Datenquelle für Begegnungen** — zwei Wege, im Verwaltungs-UI nur als Auswahl sichtbar:
   - **Initiale Tabelle**: der Veranstalter trägt die Ausgangstabelle (Platz, Mannschaft, Satzpunkte, Matchpunkte) direkt ein (je Mannschaft Satzpunkte + − und Matchpunkte + −, Platz = Zeilenposition → Fawkes `rank`) → Backend berechnet daraus den Spielplan/die Begegnungen. Die Tabelle ist nicht zurücklesbar, das Formular merkt sich die zuletzt gespeicherte pro Veranstaltung im Browser (localStorage).
   - **Ligaverwaltung verbinden**: der Veranstalter verbindet die Veranstaltung stattdessen mit einer externen Liga-App (z. B. „BSApp Liga") über URL + Login-PIN; zusätzlich wird angegeben, ob dort ein **digitaler Schusszettel** eingesetzt wird (Ja/Nein) — das entspricht den drei Ablauf-Varianten in `Ablauf.md` (ohne externes System / mit Liga-App / mit Liga-App + separater Schusszettel-App).
   - **Für das Frontend später identisch**: Das Backend bereitet in beiden Fällen dieselben aufbereiteten Begegnungs-Daten auf — das Frontend selbst unterscheidet nach der Einrichtung nicht mehr, woher die Daten kommen. Im Verwaltungs-UI ist nur die Einrichtung selbst (Tabelle vs. Verbindung) unterschiedlich.
3. **Matchkontrolle**: sobald Begegnungen existieren, gibt es pro **„Match"** (= Terminologie hier für das, was im Referenzprojekt „Runde" heißt: 4 gleichzeitige Begegnungen, 8 Scheiben parallel im Einsatz) eine Karte mit Aktiv/Inaktiv-Status und einem Freigabe-Button. Genau **ein Match/eine Runde ist immer aktiv** — erst dieses „Freigeben" sagt allen Tablets und Displays der 4 enthaltenen Begegnungen, dass ihre jeweiligen Sätze (bis zu 5 pro Begegnungsseite) jetzt laufen. Deckungsgleich mit der `LOCKED → ACTIVE → COMPLETED`-Zustandsmaschine des Referenzprojekts, nur andere Bezeichnung („Match" statt „Runde") — kein Widerspruch.
4. **Bildschirm- und Tablet-Verwaltung**: eigener Bereich, um Scheiben-Hardware der Veranstaltung zuzuordnen (siehe eigener Abschnitt unten).

## Bildschirm-Pairing (Displays)

- Displays werden **paarweise pro Scheiben-Paar** verwaltet (z. B. „Scheibe 1+2", „Scheibe 3+4", …), jedes mit eigenem **Anmelde-PIN** (kurzer alphanumerischer Code) und Aktiv/Inaktiv-Schalter.
- Ein wartendes Display (noch ungepaired, zeigt seinen Pairing-Code — siehe Referenzprojekt-Verhalten) wird vom Admin über diesen PIN einem Scheiben-Paar zugeordnet.
- **Anzeigemodus umschaltbar pro Display**: „Ergebnisse" (Trefferanzeige, Standardmodus — das bisherige Binocular-Display-Verhalten) vs. „Tabelle" (zeigt stattdessen die aktuelle Ligatabelle, z. B. während der Pause).
- **Anzeigemodus „Übersicht“** zeigt links alle Matches der Runde und rechts die Tabelle. Das Verhältnis Tabelle : Matches ist pro Display wählbar (2:1, 1:1, 1:2; Standard 2:1, Issue #60).
- **Zusätzliche Bildschirme über die Standard-Scheibenpaare hinaus** lassen sich hinzufügen (Button „Bildschirm hinzufügen"), z. B. ein frei benannter Bildschirm („Beamer"), der dauerhaft im Tabellen-Modus läuft, unabhängig von einem festen Scheiben-Paar — für permanente Tabellenanzeige zusätzlich zu den Treffer-Displays.

## Tablet-Pairing (Spotter)

- Anders als beim Display: Tablet-Pairing läuft über **QR-Code**, nicht über einen einzutippenden Code.
- Pro Scheibe (nicht pro Scheiben-Paar!) gibt es im Verwaltungs-UI einen Button („Tablet Scheibe N"), der ein Modal mit einem QR-Code öffnet.
- Der QR-Code kodiert eine Auth-URL nach dem Muster `/tablet/<UUID4>/<scheibennummer>` — die UUID4 dient gleichzeitig als Zuordnung _und_ als Auth-Token. Tablet scannt, landet direkt auf der authentifizierten Spotter-Seite für genau diese Scheibe, keine manuelle Code-Eingabe nötig.

## Tabellenansicht (Referenz-Design)

Für den „Tabelle"-Anzeigemodus (Pause-Anzeige/Beamer) gibt es bereits ein gutes Vorbild in einem dritten Projekt: `/home/gero/PycharmProjects/liga/frontend/src/routes/beamer/[veranstaltung_id]` (ebenfalls nur lesend zu behandeln). Wichtige Design-Eigenschaften dort:

- Dort helles Theme (weißer Hintergrund, blauer Akzent) — für ArchScore **bewusst nicht übernehmen**: die Tabellenansicht läuft auf denselben Displays wie die Trefferanzeige, deshalb einheitlich das **dunkle Theme** der bestehenden Trefferanzeige (`#10151c` u. Ä.) verwenden. Nur Layout/Berechnung (Spalten, dynamische Schriftgröße) aus diesem Referenzprojekt übernehmen, die Farben nicht.
- Schriftgröße wird **dynamisch aus der gemessenen Container-Höhe berechnet** (`ResizeObserver`, `fontSize = (Höhe / (Zeilenzahl + 1.5)) × 0.58`), nicht rein über CSS `clamp()`/`vh` — damit füllt die Tabelle immer die verfügbare Höhe unabhängig von der Anzahl Mannschaften.
- Spalten: Platz, Rang-Badge (▲ grün/▼ rot + Anzahl Plätze aus `rankDifference`, „–" bei 0; `rankDifference` = aktueller Rang − Rang zu Tabellenbeginn, also negativ = verbessert), Mannschaft, Satzpunkte-Netto (farbig: grün bei positiv, rot bei negativ), Matchpunkte (nur der Wert, ohne Klammer — Entscheidung Gero, 2026-10-12).
- Kopfzeile mit Liga-Name + Uhrzeit (Uhrzeit aktualisiert minütlich), Tabelle selbst pollt/lädt sekündlich.
- Zebra-Streifen bei den Zeilen, `table-layout: fixed` mit festen Prozent-Breiten je Spalte.

## Wichtiges Prinzip aus dem Referenzprojekt

Das alte Projekt (`/home/gero/PycharmProjects/scoring`, siehe unten) berechnet **keine eigenen Ergebnisse** — es ist reiner Proxy/Zwischenspeicher zwischen Fernglas-Erfassung/Anzeige und einer externen Liga-Verwaltungs-App (dort liegt die Wahrheit für Satzpunkte/Matchpunkte). Für ArchScore ist das laut Auftrag **nicht** 1:1 gesetzt — ArchScore soll die Binocular-/Display-Funktionen übernehmen und dabei **auch autark ohne Schusszettel** arbeiten können. Ob/wie ArchScore selbst zur Quelle der Wahrheit für Ergebnisse wird (statt nur Proxy zu sein), ist noch offen und beim Ausbau zu klären — an dieser Stelle bewusst nicht vorweggenommen.

## Referenzquellen (alle nur lesen, nicht bearbeiten)

### `/home/gero/PycharmProjects/scoring` — bestehende Binocular-/Display-App

Dient als Vorlage zum Verständnis/zur Migration der Binocular- und Display-Funktionalität — Design/Verhalten dort ist **abgestimmt**, siehe Migrations-Prinzip oben.

- `frontend/src/routes/binocular/[event_token]/[scheibennummer]/+page.svelte` — Spotter-UI (Keypad, Satz-Anzeige, Korrektur/Undo)
- `frontend/src/routes/display/+page.svelte` + `frontend/src/lib/components/MonitorTeamBlock.svelte` — Zuschauer-Bildschirm (Pairing, Monitor-Status-Anzeige)
- `frontend/src/lib/api/binocular.ts`, `frontend/src/lib/api/display.ts`, `frontend/src/lib/api/score.ts` — Response-Shapes als Vorlage für eigene API-Typen
- `backend/core/api.py`: `_derive_monitor_status()`, `_build_display_side()`, `BinocularController`, `DisplayController` — serverseitige Zustandslogik hinter beiden Seiten
- `backend/core/models.py`: `Display`-Modell (`pairing_code`, `display_token`, `scheibe_a`/`scheibe_b`)
- `CLAUDE.md` dort dokumentiert das volle Datenmodell (`EventConnection` → `BegegnungSession` → `MatchSession`) und die Zustandsmaschine `LOCKED → ACTIVE → COMPLETED`

### `/home/gero/PycharmProjects/liga/frontend/src/routes/beamer/[veranstaltung_id]` — Tabellenansicht-Design

Referenz für den „Tabelle"-Anzeigemodus, siehe Abschnitt oben. Eigenständige, ungepairte Route dort (`veranstaltung_id` direkt in der URL, kein Pairing) — für ArchScore vermutlich nur das **Rendering-Design** übernehmen, nicht den Zugriffsmechanismus (der läuft hier über das gepairte Display).

### `/home/gero/Downloads/Spotter-Bildschirm/` — Mockups & Ablauf-Entwürfe (Diskussionsstand, nicht abgestimmt)

Skizzen für Admin-UI, die es in `scoring` noch nicht gibt (Veranstaltungs-Setup, Matchkontrolle, Bildschirm-/Tablet-Verwaltung) sowie `Ablauf.md` mit drei Sequenzdiagramm-Varianten (ohne externes System / mit Liga-App / mit Liga-App + separater Schusszettel-App). Explizit als Entwurf markiert — Design-Richtung, keine feste Vorgabe wie beim Referenzprojekt oben.

- `1-Mockup-...-Veranstaltung-Uebersicht.png` … `5Mockup-...-Bildschirm und Tablet.png` — Admin-UI-Mockups in Reihenfolge des Setup-Flows
- `Ablauf.md` — die drei Sequenzdiagramme
- `Schützenmeldung.png`, `Treffereingabe.png`, `Treffereingabe-Fertig.png`, `Match-Beendet.png` — Zusatz-Mockups für Display-Zustände, decken sich weitgehend mit dem bereits gebauten `MonitorTeamBlock.svelte` im `scoring`-Projekt
