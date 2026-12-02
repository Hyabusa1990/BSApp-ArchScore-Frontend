import { normalizeCertainty, normalizeShots, normalizeShotsOrNull } from '$lib/shots';
import { apiClient } from './client';

/**
 * Pfade folgen dem Fawkes-Spotter-Kontrakt (`docs/Fawkes-OpenApi.json`,
 * `SpotterController`, Stand 2026-08-17, siehe #9): `token` im URL-Pfad ist die
 * `fixtureUniqueId`, `scheibennummer` ist `targetNo` — kein Bearer nötig, die schwer zu
 * erratende `fixtureUniqueId` selbst ist laut Spec die Absicherung.
 *
 * `BinocularMatch` entspricht seit 2026-09-04 1:1 `GetTargetResponse` — vorher liefen hier
 * zusätzlich diverse Legacy-Felder aus dem alten `scoring`-Referenzprojekt mit
 * (`status`/`extern_match_id`/`mannschaft_name`/`gegner_name`/`selected_members`/
 * `aktueller_satz`/`vorlaeufige_passen`/`schuetze_bestaetigte_saetze`), obwohl die echte API sie
 * nie liefert (`additionalProperties: false` in der Spec). Geprüft: von all dem las die
 * Spotter-Seite (`routes/tablet/.../+page.svelte`) nur `mannschaft_name` (-> `teamName`),
 * `extern_match_id` (Neues-Match-Erkennung beim Polling, jetzt über `teamName`-Wechsel gelöst)
 * und `status` (ACTIVE/COMPLETED-Umschaltung, jetzt über `isConfirmed` abgedeckt — siehe
 * `mocks/binoculars.ts`) — der Rest war reiner, nie gelesener Wire-Ballast.
 *
 * Pfad-Sync 2026-09-28 (erster Docker-Release): `GetTargetResponse` hat ein neues Feld
 * `currentSetNo` dazubekommen — mitgezogen, auch wenn die Spotter-UI es aktuell nicht liest.
 */

export interface BinocularMatch {
	targetNo: number;
	teamName: string | null;
	/** 1-indizierte Nummer des aktuell laufenden Satzes. */
	currentSetNo: number;
	/** Ringsumme des aktuell laufenden Satzes, `null` solange noch kein Pfeil erfasst ist. */
	currentSetScore: number | null;
	/**
	 * Fawkes-`shots`-String des aktuellen Satzes: 10 als "+", Fehlschuss (M) als "0", sonst
	 * Ziffer, konkateniert (z.B. 10,M,8 -> "+08"). Nicht geschossene Pfeile fehlen am
	 * Stringende, kein Platzhalter.
	 */
	shots: string | null;
	/** Spec-Sync 2026-12-02: ein Zeichen pro Pfeil in `shots`, `*` = unsicher, Leerzeichen =
	 * sicher. Nach `clean` immer so lang wie `shots`. */
	certainty?: string;
	/** Ob der aktuelle Satz vom Spotter final bestätigt wurde (danach keine Änderung mehr) —
	 * bleibt auch `true`, wenn das Match auf dieser Scheibe komplett entschieden ist (kein
	 * weiterer Satz kommt mehr), siehe `mocks/binoculars.ts`. */
	isConfirmed: boolean;
	/** Ob das Match auf dieser Scheibe abgeschlossen ist (kein weiterer Satz kommt mehr).
	 * Seit Docker-Release 2026-10-26 (`GetSpotterTargetInfo.matchComplete`). */
	matchComplete: boolean;
}

/** Ringzahl (0 = Miss/"M", 10, sonst 1-9) -> Fawkes-Zeichen. */
export function encodeShot(ringzahl: number): string {
	if (ringzahl === 10) return '+';
	return String(ringzahl);
}

/** Fawkes-Zeichen -> Ringzahl (0 = Miss/"M"). */
export function decodeShot(char: string): number {
	if (char === '+') return 10;
	return Number(char);
}

// `token` (die `fixtureUniqueId`) kommt aus dem URL-Pfad und kann ein URL-dekodiertes `/`
// enthalten (z. B. `%2F` in einem präparierten Link) — ohne Encoding würde das zusätzliche
// Pfadsegmente in die Fawkes-Anfrage einschleusen (Issue #17). `scheibennummer` ist `number`
// und bleibt unencodiert, ein TS-`number` kann strukturell kein `/` transportieren.
function spotterPath(token: string, scheibennummer: number): string {
	return `/fixtures/${encodeURIComponent(token)}/targets/${scheibennummer}/spotter`;
}

// Fawkes liefert `shots` mit Leerzeichen auf Satzlänge aufgefüllt (siehe `$lib/shots.ts`) —
// jede Antwort wird hier bereinigt, damit weder der nächste Pfeil hinter die Füllzeichen
// angehängt noch ein Leerzeichen als Miss ("M") angezeigt wird.
function clean(match: BinocularMatch): BinocularMatch {
	const shots = normalizeShotsOrNull(match.shots);
	return { ...match, shots, certainty: normalizeCertainty(match.certainty, shots) };
}

// Aktueller Stand für die "GET, ändern, PUT"-Aufrufe unten: `shots` ohne Füllzeichen und
// `certainty` genau so lang wie `shots` (fehlende Zeichen = sicher).
async function currentState(
	token: string,
	scheibennummer: number
): Promise<{ shots: string; certainty: string }> {
	const info = await apiClient.get<Pick<BinocularMatch, 'shots' | 'certainty'>>(
		`${spotterPath(token, scheibennummer)}/info`
	);
	const shots = normalizeShots(info.shots);
	return { shots, certainty: normalizeCertainty(info.certainty, shots) };
}

// PUT überschreibt `shots` und `certainty` zusammen: ohne `certainty` im Body gälte alles als
// sicher — daher wird sie bei jedem Schreibzugriff mitgesendet.
function putState(token: string, scheibennummer: number, shots: string, certainty: string) {
	return apiClient.put<BinocularMatch>(`${spotterPath(token, scheibennummer)}/shots`, {
		shots,
		certainty: certainty.trimEnd()
	});
}

export const binocularApi = {
	getScheibe: async (token: string, scheibennummer: number) =>
		clean(await apiClient.get<BinocularMatch>(`${spotterPath(token, scheibennummer)}/info`)),

	// PUT überschreibt bei jedem Aufruf den kompletten shots-String des aktuellen Satzes
	// (kein Einzelpfeil-Endpunkt) — daher hier erst den aktuellen Stand per GET holen, das
	// neue Zeichen anhängen und den vollen String senden. Ein neuer Pfeil gilt als sicher.
	postPfeil: async (token: string, scheibennummer: number, ringzahl: number) => {
		const cur = await currentState(token, scheibennummer);
		return clean(
			await putState(token, scheibennummer, cur.shots + encodeShot(ringzahl), cur.certainty + ' ')
		);
	},

	// Kein serverseitiger Undo-Call mehr: letztes Zeichen von shots und certainty entfernen,
	// verkürzten Stand per PUT senden.
	postUndo: async (token: string, scheibennummer: number) => {
		const cur = await currentState(token, scheibennummer);
		return clean(
			await putState(token, scheibennummer, cur.shots.slice(0, -1), cur.certainty.slice(0, -1))
		);
	},

	// Schaltet einen erfassten Pfeil (0-basierter Index) zwischen sicher und unsicher um
	// (`*`/Leerzeichen an dieser Position von `certainty`). Ein nicht erfasster Index ändert
	// nichts (aktueller Stand zurück).
	toggleUnsicher: async (token: string, scheibennummer: number, index: number) => {
		const cur = await currentState(token, scheibennummer);
		if (index < 0 || index >= cur.shots.length) {
			return binocularApi.getScheibe(token, scheibennummer);
		}
		const flipped = cur.certainty[index] === '*' ? ' ' : '*';
		return clean(
			await putState(
				token,
				scheibennummer,
				cur.shots,
				cur.certainty.slice(0, index) + flipped + cur.certainty.slice(index + 1)
			)
		);
	},

	// Setzt den kompletten shots-String des aktuellen Satzes in einem Rutsch (Team-Ansicht:
	// Summenkorrektur durch die Schützen, siehe `$lib/set-score.ts`; Pfeilkorrektur im Spotter).
	// Ohne `certainty` gilt alles als sicher.
	putShots: async (token: string, scheibennummer: number, shots: string, certainty = '') =>
		clean(await putState(token, scheibennummer, shots, certainty)),

	postBestaetigeSatz: async (token: string, scheibennummer: number) =>
		clean(
			await apiClient.put<BinocularMatch>(
				`${spotterPath(token, scheibennummer)}/shots/confirm`,
				undefined
			)
		)
};
