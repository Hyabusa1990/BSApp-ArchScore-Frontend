import { decodeShot, encodeShot, type BinocularMatch } from '$lib/api/binocular';
import {
	findAktivesMatchFuerScheibe,
	findVeranstaltungByUniqueId,
	mannschaftUndGegner,
	type AktivesMatchFuerScheibe
} from './veranstaltungen';
import {
	berechneMatchStand,
	getScoringState,
	ringSumme,
	saveScoringState,
	type ScheibenScoringState,
	type VorlaeufigePasse
} from './shared-state';

/**
 * Auflösung jetzt über den echten Admin-Verwaltungs-Mock (#6–#9) statt eigener Demo-Tokens —
 * siehe Issue #10. Das aktive Match kommt aus der Matchkontrolle (#8). Der laufende Pfeil-/
 * Satz-Fortschritt lebt weiterhin separat (im geteilten `shared-state.ts`), weil das
 * Admin-Modell keine laufenden Scoring-Daten kennt — nur "welches Match ist aktiv".
 */

interface Resolved {
	found: AktivesMatchFuerScheibe;
	scoring: ScheibenScoringState;
}

type ResolveOutcome =
	| { kind: 'invalid-token' }
	| { kind: 'no-match' }
	| { kind: 'expired' }
	| { kind: 'ok'; resolved: Resolved };

// Fester Demo-Token für Issue #19: es gibt (noch) keinen echten Ablaufmechanismus im Mock, aber
// der 440-Flow (abgelaufenes Token -> eingebauter QR-Scanner) muss manuell testbar sein — daher
// wird genau dieser String immer als abgelaufen aufgelöst, unabhängig von Scheibennummer.
export const EXPIRED_DEMO_TOKEN = 'expired-demo-token';

// `token` ist hier IMMER die `fixtureUniqueId` der Veranstaltung — sowohl das Tablet-QR (Issue
// #22, ersetzt den vormaligen eigenen `generateTabletToken`-Mechanismus) als auch die
// Matchkontrolle (Confirm-Status pro Scheibe, #10) adressieren denselben Bearer-freien
// Spotter-Info-Call darüber. Kein eigenes Pairing-Token-Konzept mehr nötig.
function resolvePairing(token: string, scheibennummer: number): ResolveOutcome {
	if (token === EXPIRED_DEMO_TOKEN) return { kind: 'expired' };
	if (!findVeranstaltungByUniqueId(token)) return { kind: 'invalid-token' };

	const found = findAktivesMatchFuerScheibe(scheibennummer);
	if (!found) return { kind: 'no-match' };

	return {
		kind: 'ok',
		resolved: { found, scoring: getScoringState(scheibennummer, found.match.id) }
	};
}

/** Passen des aktuellen Satzes, Position-sortiert, -> Fawkes-shots-String (siehe binocular.ts).
 * Auch von displays.ts wiederverwendet, um das `shots`-Feld der Match-Anzeige aus denselben
 * Roh-Passen abzuleiten (Issue #16) — dieselbe Kodierung, keine zweite Implementierung. */
export function encodeShots(passenImSatz: VorlaeufigePasse[]): string {
	const sortiert = [...passenImSatz].sort((a, b) => a.position - b.position);
	const chars: string[] = [];
	for (const p of sortiert) {
		if (p.ringzahl_pfeil1 !== null) chars.push(encodeShot(p.ringzahl_pfeil1));
		if (p.ringzahl_pfeil2 !== null) chars.push(encodeShot(p.ringzahl_pfeil2));
	}
	return chars.join('');
}

/** Certainty des aktuellen Satzes, wie Fawkes immer so lang wie `shots`. */
export function certaintyFor(scoring: ScheibenScoringState, shots: string): string {
	return (scoring.certainty ?? '').padEnd(shots.length, ' ').slice(0, shots.length);
}

function buildMatch(scheibennummer: number, { found, scoring }: Resolved): BinocularMatch {
	const gegnerScheibe = found.seite === 'a' ? found.begegnung.scheibe_b : found.begegnung.scheibe_a;
	const stand = berechneMatchStand(
		found.seite === 'a' ? scheibennummer : gegnerScheibe,
		found.seite === 'a' ? gegnerScheibe : scheibennummer
	);
	const { mannschaft } = mannschaftUndGegner(found.begegnung, found.seite);
	// Nur der aktuelle Satz — 1:1 wie im scoring-Referenzprojekt (_binocular_dict filtert
	// dort genauso). scoring.vorlaeufige_passen selbst sammelt alle Sätze (für
	// displays.ts/berechneMatchStand gebraucht, siehe #16), aber die Binocular-UI indiziert
	// Pfeile rein über "position" (1-3) ohne lfd_nr — ungefiltert würden sich mehrere
	// Sätze in der Anzeige überlagern, sobald mehr als ein Satz gelaufen ist.
	const passenImSatz = scoring.vorlaeufige_passen.filter(
		(p) => p.lfd_nr === scoring.aktueller_satz
	);
	const shots = encodeShots(passenImSatz);

	return {
		targetNo: scheibennummer,
		teamName: mannschaft,
		currentSetNo: scoring.aktueller_satz,
		currentSetScore: shots ? ringSumme(scoring.vorlaeufige_passen, scoring.aktueller_satz) : null,
		shots: padShots(shots),
		certainty: padShots(certaintyFor(scoring, shots)),
		// Bewusst nicht nur "aktueller Satz schon bestätigt": ist das Match auf dieser Scheibe
		// komplett entschieden (stand.beendet), kommt nie wieder ein neuer Satz, den man
		// bestätigen könnte — ohne diese Ergänzung bliebe isConfirmed für immer `false`, obwohl
		// nichts mehr aussteht (Bug-Report Gero, 2026-09-04: Matchkontrolle-Badge hing für immer
		// auf "ausstehend"). `status`/`stand.beendet` selbst bleibt rein Mock-intern, die echte
		// Fawkes-API kennt dafür kein eigenes Feld — reduziert sich für den Client auf dieses
		// eine echte Boolean.
		matchComplete: stand.beendet,
		isConfirmed:
			stand.beendet || scoring.schuetze_bestaetigte_saetze.includes(scoring.aktueller_satz)
	};
}

type ResolveResult =
	| { kind: 'invalid-token' }
	| { kind: 'no-match' }
	| { kind: 'expired' }
	| { kind: 'ok'; match: BinocularMatch };

export function getScheibe(token: string, scheibennummer: number): ResolveResult {
	const outcome = resolvePairing(token, scheibennummer);
	if (outcome.kind !== 'ok') return outcome;
	return { kind: 'ok', match: buildMatch(scheibennummer, outcome.resolved) };
}

const SHOTS_PRO_SATZ = 6;

/** Fawkes liefert `shots` beim Lesen mit Leerzeichen auf Satzlänge aufgefüllt (`PadRight`) —
 * die Mocks bilden das nach, damit der Client die Füllzeichen wirklich behandeln muss. */
export function padShots(shots: string): string {
	return shots ? shots.padEnd(SHOTS_PRO_SATZ, ' ') : shots;
}

/** Fawkes-shots-String -> Passen des aktuellen Satzes (Gegenrichtung zu encodeShots). */
function decodeShots(shots: string, lfdNr: number): VorlaeufigePasse[] {
	const passen: VorlaeufigePasse[] = [];
	// Wie Fawkes: nur die ersten 6 Zeichen zählen (Satzlänge), Leerzeichen = nicht geschossen.
	const zeichen = shots.slice(0, SHOTS_PRO_SATZ).trimEnd();
	for (let i = 0; i < zeichen.length; i++) {
		const position = Math.floor(i / 2) + 1;
		let passe = passen.find((p) => p.position === position);
		if (!passe) {
			passe = { position, lfd_nr: lfdNr, ringzahl_pfeil1: null, ringzahl_pfeil2: null };
			passen.push(passe);
		}
		const ringzahl = decodeShot(zeichen[i]);
		if (i % 2 === 0) passe.ringzahl_pfeil1 = ringzahl;
		else passe.ringzahl_pfeil2 = ringzahl;
	}
	return passen;
}

// PUT .../spotter/shots überschreibt den kompletten shots-String des aktuellen Satzes bei
// jedem Aufruf (kein separater Einzelpfeil-/Undo-Endpunkt) — ersetzt die bisherigen
// applyPfeil/undoLast: der übergebene String wird komplett neu dekodiert und die Passen des
// aktuellen Satzes werden vollständig ersetzt.
export function setShots(
	token: string,
	scheibennummer: number,
	shots: string,
	certainty?: string
): ResolveResult {
	const outcome = resolvePairing(token, scheibennummer);
	if (outcome.kind !== 'ok') return outcome;

	const { scoring } = outcome.resolved;
	const lfdNr = scoring.aktueller_satz;
	scoring.vorlaeufige_passen = [
		...scoring.vorlaeufige_passen.filter((p) => p.lfd_nr !== lfdNr),
		...decodeShots(shots, lfdNr)
	];

	// Wie Fawkes: ohne `certainty` im Request gilt alles als sicher.
	scoring.certainty = certainty ?? '';

	saveScoringState(scheibennummer, scoring);
	return { kind: 'ok', match: buildMatch(scheibennummer, outcome.resolved) };
}

export function bestaetigeSatz(token: string, scheibennummer: number): ResolveResult {
	const outcome = resolvePairing(token, scheibennummer);
	if (outcome.kind !== 'ok') return outcome;

	const { scoring } = outcome.resolved;
	if (!scoring.schuetze_bestaetigte_saetze.includes(scoring.aktueller_satz)) {
		scoring.schuetze_bestaetigte_saetze.push(scoring.aktueller_satz);
	}
	scoring.aktueller_satz += 1;
	scoring.certainty = '';

	saveScoringState(scheibennummer, scoring);
	return { kind: 'ok', match: buildMatch(scheibennummer, outcome.resolved) };
}
