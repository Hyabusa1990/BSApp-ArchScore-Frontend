# API-Kontrakt

`Fawkes-OpenApi.json` ist eine **vendorierte Kopie** (kein Submodule mehr) der OpenAPI-Spec aus dem
Backend-Repo — die Single Source of Truth für den API-Kontrakt zwischen diesem Frontend und dem
C#-Backend „Fawkes".

- **Quelle:** https://github.com/Hyabusa1990/BSApp-ArchScore-Backend/blob/main/Fawkes-OpenApi.json
- **Übernommen von Commit:** `d7b5696fc79004cbd9b3a2981a9c03859cb47750` (2026-08-31) — unverändert
  aktuellster Commit auf `main`, der `Fawkes-OpenApi.json` berührt (Stand 2026-09-28 geprüft).
- **Aktueller Stand (2026-10-05):** vom offiziellen Docker-Release des Backends übernommen
  (`ghcr.io/hyabusa1990/bsapp-archscore-backend:latest`, Image-Revision
  `84fe229783d833ea508e8d72e330bf1d4d2e04a3`, `GET /swagger/v1/swagger.json` gegen eine lokal per
  `docker-compose.yml` hochgezogene Instanz). Die Backend-Commits dieses Tages
  (`19abb9ea` „Added missing implementations to Dos Controller" u. a.) berühren
  `Fawkes-OpenApi.json` im Repo nicht — die Datei auf `main` ist weiterhin auf dem Stand von
  2026-08-31, der Vertrag ist also weiter als der öffentliche Commit-Stand. Sobald ein passender
  Commit auf `main` existiert, hier wieder auf den GitHub-Commit-Hash umstellen. Änderungen ggü.
  2026-09-28: `UpdateSetScoreRequest` nur noch `{score: int?}` (`confirmed` entfernt),
  `TargetInformation.setScores` ist `int?[]`. Die Datei ist mit Tab-Einrückung aus dem
  Swagger-JSON neu serialisiert (gleiches Format wie vorher, kleiner Diff).

- **Stand 2026-10-26:** wieder vom Docker-Release übernommen (Image-Revision
  `6760332441891de5afae29c1f2e95722d12294bf`, gegen `GET /swagger/v1/swagger.json`, per Prettier
  auf das Repo-Format gebracht); `main`-Commit der Spec weiterhin `d7b5696f`. Änderung ggü.
  2026-10-05: `GetSpotterTargetInfo.matchComplete` (bool) neu — Match auf der Scheibe abgeschlossen.

- **Stand 2026-10-27:** Docker-Release, Image-Revision `e5cef653ec6f8c5883a1d3891681a7d0b2b1e15d`
  (Spec-Commit auf `main` weiter `d7b5696f`). Spec-Änderung: `roundCount` in `GetPhaseResponse`
  und `GetRoundResponse`. Verhalten (nicht in der Spec): `GET rounds/{n}` außerhalb des
  Spielplans = 404 `ROUND_NOT_FOUND` (vorher 200 mit leerem `targets`); Fehler sind
  ProblemDetails (`detail` + `code`, kein `message` mehr); 409 statt 400 für Zustandskonflikte
  (`MATCH_PLAY_CHART_EXISTS`, `ROUND_NOT_STARTED`, `EMAIL_EXISTS`), 403 für fehlende Rechte /
  unbestätigte E-Mail; 201/204 als Erfolgscodes; neue Validierungen (`INVALID_ROUND_NO`,
  `INVALID_MATCH_NO`, `MATCH_NO_REQUIRED`, `INVALID_SCORE`, `USER_NOT_FOUND`).

- **Stand 2026-12-02:** Test-Instanz (`https://spotter-test.bsapp.de/api/swagger/v1/swagger.json`),
  per Prettier ins Repo-Format gebracht; Spec-Commit auf `main` unbekannt. Rein additiv ggü.
  2026-10-27: `PUT /fixtures/{id}/rounds/{n}/targets/{t}/athletes` (Schützenmeldung, bis zu 3,
  kommt im Betrieb aus einer externen App), `AthleteData`, `athletes` in `TargetInformation` und
  `TargetDisplayData`; `certainty` (ein Zeichen pro Pfeil, `*` = unsicher) in `SubmitShotsRequest`,
  `GetSpotterTargetInfo` und `TargetDisplayData`; `DisplayType.Overview` +
  `DisplayDataResponse.matches[]` (`MatchDisplayDataResponse`).

- **Stand 2026-12-13:** Test-Instanz (dieselbe URL), per Prettier ins Repo-Format gebracht; entspricht
  Backend-`main` `b77fc131`. Rein additiv ggü. 2026-12-02: `OverviewLayout`
  (`TwoToOne`/`OneToOne`/`OneToTwo`, erster Wert = Tabelle) als `overviewLayout` in den
  Geräte-Schemas und in `DisplayDataResponse`. Verhalten: Default `TwoToOne`; fehlt das Feld beim
  Geräte-`PUT`, setzt das Backend auf `TwoToOne` zurück.

Das frühere `ArchScore-SpecsAndDocu`-Submodule (separates Repo mit `openapi.yaml`) ist entfernt —
diese Datei existiert im Backend-Repo nicht mehr, `Fawkes-OpenApi.json` ist die einzige verbleibende
Spec-Quelle.

**Aktualisieren:** Datei manuell neu herunterladen, wenn sich der Kontrakt geändert hat:

```bash
curl -sL https://raw.githubusercontent.com/Hyabusa1990/BSApp-ArchScore-Backend/main/Fawkes-OpenApi.json \
  -o docs/Fawkes-OpenApi.json
```

Es gibt keine Automatik (kein Submodule-Pinning mehr) — die Datei kann also vom tatsächlichen Stand
des Backend-Repos abweichen, wenn sie nicht manuell nachgezogen wird.

## Integrationstests gegen das Original-Backend

`npm run test:integration` fährt die API-Module des Frontends gegen ein echtes Fawkes (lokal per
`docker/fawkes-local.compose.yaml`, siehe CLAUDE.md). Stand 2026-12-02 (Image `latest`, Spec identisch
mit `Fawkes-OpenApi.json`): alle Tests grün, u. a.

- `certainty` übersteht Anhängen/Markieren/Undo/Lesen; `putShots` mit `certainty` in einem Schritt
- `athletes` (per `PUT …/athletes` gesetzt) kommen in Runden-Ansicht und Display an
- `Overview` liefert `matches[]` (4 Matches × 2 Scheiben) **und** `leagueTablePositions` (8 Einträge)

Auffälligkeiten (Backend, nicht in der Spec): `POST /Auth/register/{token}` verlangt den Query-Parameter
`email` (sonst 400 `INVALID_REQUEST`, „Email is required“) und liefert für Tokens mit `/` 400
`VERIFICATION_FAILED` bzw. 404 (Token steht im Pfad). `authApi.verifyRegistration` sendet bisher keine
E-Mail — die Registrierungsbestätigung der Oberfläche hängt daran.
