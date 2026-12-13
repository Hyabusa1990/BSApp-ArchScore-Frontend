import type {
	AthleteData,
	DeviceTokenResponse,
	DisplayDataResponse,
	DisplaySeite
} from '$lib/api/display';
import {
	begegnungenForMatch,
	findAktivesMatchFuerScheibe,
	findAssignedDeviceByCode,
	getCurrentRoundNo,
	getLeagueTable,
	mannschaftUndGegner,
	registerDeviceCode
} from './veranstaltungen';
import { berechneMatchStand, peekScoringState, ringSumme } from './shared-state';
import { certaintyFor, encodeShots, padShots } from './binoculars';
import { loadState, saveState } from './persist';
import { randomUUID } from './uuid';

/**
 * Fake-Backend-Zustand für Displays (Issue #17) — folgt seit hier dem echten
 * `GET /Display/register`/`GET /Display/data`-Kontrakt: ein Gerät registriert sich selbst und
 * bekommt einen `deviceCode` (denselben Pool, den der Admin-Zuordnen-Flow prüft, siehe
 * `veranstaltungen.ts`), danach ist es ein normaler Bearer-Client (`accessToken`). Zuordnung zu
 * einer Fixture passiert ausschließlich admin-seitig (`assignDevice`) — dieses Modul liest den
 * Zuordnungs-Zustand nur, es schreibt ihn nie.
 *
 * Token-Maps über `localStorage` persistiert (siehe `persist.ts`), NICHT nur In-Memory (Issue
 * #20, Fehlerbericht Gero 2026-08-18): MSW-Handler laufen im JS-Kontext der Seite, nicht im
 * eigentlichen Service-Worker-Skript — ein reines Reload (F5) legt diesen Kontext komplett neu
 * an, In-Memory-Maps wären dann leer. Ohne Persistenz hätte das Gerät seinen eigenen, im
 * `+page.svelte` in `localStorage` gemerkten `accessToken` serverseitig verloren, der
 * Refresh-Versuch wäre ebenfalls ins Leere gelaufen (auch das `refreshToken` unbekannt) —
 * Ergebnis: kompletter Re-Register bei jedem F5, neuer `deviceCode`, Admin-Zuordnung futsch.
 *
 * Refresh-Rotation (Issue #19, Wunsch Gero 2026-08-18): der `deviceCode` soll erhalten bleiben,
 * solange sich das Gerät irgendwie authentifizieren kann — ein abgelaufener `accessToken` allein
 * darf keine Neu-Registrierung (= neuer `deviceCode`, der Admin müsste erneut zuordnen)
 * auslösen, nur ein abgelaufenes/ungültiges `refreshToken`. `rotateDeviceTokens` wird über den
 * geteilten `POST /Auth/refresh`-Endpunkt aufgerufen (siehe `handlers/auth.ts`).
 */

interface SessionState {
	accessTokens: Record<string, string>; // accessToken -> deviceCode
	refreshTokens: Record<string, string>; // refreshToken -> deviceCode
}

const STORAGE_KEY = 'displaySessions';

function loadSessions(): SessionState {
	return loadState(STORAGE_KEY, () => ({ accessTokens: {}, refreshTokens: {} }));
}

function persistSessions(state: SessionState): void {
	saveState(STORAGE_KEY, state);
}

function issueDeviceTokens(deviceCode: string): DeviceTokenResponse {
	const state = loadSessions();
	const accessToken = `mock-display.${randomUUID()}`;
	const refreshToken = `mock-display-refresh.${randomUUID()}`;
	state.accessTokens[accessToken] = deviceCode;
	state.refreshTokens[refreshToken] = deviceCode;
	persistSessions(state);
	return { deviceCode, accessToken, refreshToken, expiresIn: 3600 };
}

/** Entspricht `GET /Display/register`. */
export function registerDevice(): DeviceTokenResponse {
	return issueDeviceTokens(registerDeviceCode());
}

/** Refresh-Rotation für Geräte-Token — analog `db.ts`s `rotateTokens`, aber gegen den
 * `deviceCode` statt eine User-ID. `undefined` = `refreshToken` unbekannt/schon verbraucht,
 * der Aufrufer (`handlers/auth.ts`) probiert dann noch die User-Account-Rotation. */
export function rotateDeviceTokens(refreshToken: string): DeviceTokenResponse | undefined {
	const state = loadSessions();
	const deviceCode = state.refreshTokens[refreshToken];
	if (!deviceCode) return undefined;
	delete state.refreshTokens[refreshToken];
	persistSessions(state);
	return issueDeviceTokens(deviceCode);
}

function leereSeite(targetNo: number | null): DisplaySeite {
	return {
		targetNo,
		teamName: null,
		shots: null,
		setScores: null,
		currentSetScore: null,
		currentSetConfirmed: false,
		setPoints: null
	};
}

/**
 * Mock-Schützenmeldung (im Betrieb kommt sie aus einer externen App, das Admin-Modell kennt
 * keine): je nach Scheibe volle, partielle (2 Namen) oder keine Meldung, damit alle Zustände
 * testbar sind. Unabhängig vom Scoring-Zustand — die Matchkontrolle legt ihn für jede Scheibe
 * schon beim Öffnen an, die Meldung muss trotzdem vor dem ersten Pfeil sichtbar sein.
 */
function mockAthletes(scheibennummer: number): AthleteData[] {
	if (scheibennummer % 3 === 1) {
		return [
			{ no: 1, surname: 'Müller', firstNames: 'Anna' },
			// Sehr lang, damit die Verkleinerung in der Anzeige sichtbar ist (Issue #61).
			{ no: 2, surname: 'Schwarzenberger-Hohenstein', firstNames: 'Maximilian Alexander' },
			{ no: 3, surname: 'Weber', firstNames: 'Lena' }
		];
	}
	if (scheibennummer % 3 === 2) {
		return [
			{ no: 1, surname: 'Fischer', firstNames: 'Tom' },
			{ no: 2, surname: 'Wagner' }
		];
	}
	return [];
}

function buildSeiteForScheibe(scheibennummer: number | null): DisplaySeite {
	if (scheibennummer === null) return leereSeite(null);

	const found = findAktivesMatchFuerScheibe(scheibennummer);
	if (!found) return leereSeite(scheibennummer);

	const { mannschaft } = mannschaftUndGegner(found.begegnung, found.seite);
	const scoringOwn = peekScoringState(scheibennummer);

	// Match aktiv, aber der Spotter hat diese Scheibe noch nie geöffnet — Scoring-Zustand
	// existiert dann noch gar nicht (peekScoringState legt ihn bewusst nicht an, siehe
	// shared-state.ts). shots/setScores bleiben leer -> deriveMonitorStatus liefert
	// VOR_DEM_MATCH.
	if (!scoringOwn) {
		return {
			targetNo: scheibennummer,
			teamName: mannschaft,
			shots: null,
			setScores: null,
			currentSetScore: null,
			currentSetConfirmed: false,
			setPoints: null,
			athletes: mockAthletes(scheibennummer)
		};
	}

	const gegnerScheibe = found.seite === 'a' ? found.begegnung.scheibe_b : found.begegnung.scheibe_a;
	const stand = berechneMatchStand(
		found.seite === 'a' ? scheibennummer : gegnerScheibe,
		found.seite === 'a' ? gegnerScheibe : scheibennummer
	);
	const eigeneSatzpunkte = found.seite === 'a' ? stand.satzpunkteA : stand.satzpunkteB;

	const lfdNr = scoringOwn.aktueller_satz;
	const passenAktuellerSatz = scoringOwn.vorlaeufige_passen.filter((p) => p.lfd_nr === lfdNr);
	const shotsAktuellerSatz = encodeShots(passenAktuellerSatz);

	// Eigene Ringsummen aller vom eigenen Spotter schon bestätigten Sätze — unabhängig davon,
	// ob die Gegenseite auch schon fertig ist (Fortschritt bleibt pro Spotter unabhängig,
	// siehe FACHLICHKEIT.md). Kein eigener "Match fertig"-Zustand mehr (#16): die letzten
	// setScores bleiben nach Matchende einfach stehen.
	const currentSetConfirmed = scoringOwn.schuetze_bestaetigte_saetze.includes(lfdNr);
	// Bestätigter aktueller Satz zählt (wie bei Fawkes) schon als abgeschlossen mit.
	const setScores = Array.from({ length: currentSetConfirmed ? lfdNr : lfdNr - 1 }, (_, i) =>
		ringSumme(scoringOwn.vorlaeufige_passen, i + 1)
	);

	return {
		targetNo: scheibennummer,
		teamName: mannschaft,
		shots: padShots(shotsAktuellerSatz) || null,
		certainty: padShots(certaintyFor(scoringOwn, shotsAktuellerSatz)),
		athletes: mockAthletes(scheibennummer),
		setScores: setScores.length > 0 ? setScores : null,
		currentSetScore: shotsAktuellerSatz ? ringSumme(scoringOwn.vorlaeufige_passen, lfdNr) : null,
		currentSetConfirmed,
		setPoints: eigeneSatzpunkte
	};
}

/**
 * Entspricht `GET /Display/data`. `undefined` = `accessToken` unbekannt/abgelaufen (401, siehe
 * Handler). Solange der Admin den `deviceCode` noch keiner Fixture zugeordnet hat, bleibt
 * `displayType` auf `Unassigned` — genau der Zustand, den die Konsum-Seite als Pairing-Screen
 * zeigt (siehe `+page.svelte`).
 *
 * `matchNo` bei `displayType === 'Match'` ist entgegen dem Namen KEINE Runden-/Match-Nummer
 * (das wäre `Match.nummer`, 1–7 in der Setzliste) — ein Gerät hängt physisch fest zwischen zwei
 * Scheiben (FACHLICHKEIT.md) und zeigt über alle Runden hinweg, was dort gerade läuft. `matchNo`
 * ist stattdessen der 1-basierte Index der Begegnung *innerhalb der aktuell über die
 * Matchkontrolle freigegebenen Runde* (`currentRoundNo`) — 1=Scheibe 1/2, 2=Scheibe 3/4, 3=Scheibe
 * 5/6, 4=Scheibe 7/8 (Reihenfolge der `begegnungen`-Arrays in `veranstaltungen.ts`, siehe dort).
 * Klargestellt 2026-09-04 (Gero) — vorher fälschlich als Runden-Nummer behandelt, wodurch jedes
 * Gerät unabhängig vom gewählten Wert immer die erste Begegnung (Scheibe 1/2) zeigte.
 *
 * `LeagueTable` (Issue #18) liest unabhängig vom `matches`/`currentRoundNo`-Zustand direkt aus
 * `leagueTables` — die Ligatabelle läuft über den ganzen Wettkampftag, nicht pro Runde.
 */
export function getDisplayData(accessToken: string): DisplayDataResponse | undefined {
	const deviceCode = loadSessions().accessTokens[accessToken];
	if (!deviceCode) return undefined;

	const assigned = findAssignedDeviceByCode(deviceCode);
	if (!assigned) {
		// Noch keiner Fixture zugeordnet — kein Device-Record mit eigenem `displayTheme`
		// existiert an dieser Stelle. Kein echter Referenz-Endpunkt verifizierbar (siehe
		// veranstaltungen.ts, `assignDevice`), Default mangels Vorgabe auf `Dark`.
		return {
			displayType: 'Unassigned',
			displayTheme: 'Dark',
			targets: [],
			leagueTablePositions: [],
			matches: [],
			deviceCode
		};
	}

	const { veranstaltungId, device } = assigned;

	if (device.displayType === 'LeagueTable') {
		return {
			displayType: 'Table',
			displayTheme: device.displayTheme,
			targets: [],
			leagueTablePositions: getLeagueTable(veranstaltungId),
			matches: [],
			deviceCode
		};
	}

	if (device.displayType === 'Overview') {
		// Alle Begegnungen der freigegebenen Runde; Match n = Scheiben 2n-1/2n (wie Fawkes).
		const runde = getCurrentRoundNo(veranstaltungId);
		const begegnungen = runde !== undefined ? begegnungenForMatch(veranstaltungId, runde) : [];
		return {
			displayType: 'Overview',
			displayTheme: device.displayTheme,
			overviewLayout: device.overviewLayout,
			targets: [],
			leagueTablePositions: getLeagueTable(veranstaltungId),
			matches: begegnungen.map((b, i) => ({
				matchNo: i + 1,
				targets: [buildSeiteForScheibe(b.scheibe_a), buildSeiteForScheibe(b.scheibe_b)]
			})),
			deviceCode
		};
	}

	if (device.displayType !== 'Match' || device.matchNo === null) {
		return {
			displayType: 'None',
			displayTheme: device.displayTheme,
			targets: [],
			leagueTablePositions: [],
			matches: [],
			deviceCode
		};
	}

	const aktiveRundeNo = getCurrentRoundNo(veranstaltungId);
	const begegnung =
		aktiveRundeNo !== undefined
			? begegnungenForMatch(veranstaltungId, aktiveRundeNo)[device.matchNo - 1]
			: undefined;
	if (!begegnung) {
		return {
			displayType: 'None',
			displayTheme: device.displayTheme,
			targets: [],
			leagueTablePositions: [],
			matches: [],
			deviceCode
		};
	}

	return {
		displayType: 'Match',
		displayTheme: device.displayTheme,
		targets: [buildSeiteForScheibe(begegnung.scheibe_a), buildSeiteForScheibe(begegnung.scheibe_b)],
		leagueTablePositions: [],
		matches: [],
		deviceCode
	};
}
