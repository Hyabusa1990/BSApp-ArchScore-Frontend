import { isMatchBeendet, SIEG_SATZPUNKTE } from './matchResult';

/** Die Felder einer Display-Seite, die für die Match-Auswertung gebraucht werden. */
export interface MatchSide {
	setPoints: number | null;
	setScores: number[] | null;
}

/** Ein Match geht über höchstens 5 Sätze, pro Satz gibt es höchstens 2 Satzpunkte. */
const MAX_SAETZE = 5;
const SATZPUNKTE_PRO_SATZ = 2;

export interface MatchView {
	beendet: boolean;
	aFuehrt: boolean;
	bFuehrt: boolean;
	unentschieden: boolean;
	verbleibendeSaetze: number;
}

/**
 * Auswertung eines Matches aus den beiden Display-Seiten (Match- und Übersichts-Display).
 *
 * Satzpunkte kommen unverändert aus der Backend-Antwort. Grün/Rot (und das graue Unentschieden
 * bei 5:5) gibt es erst nach Matchende, vorher bleibt der Kasten neutral (FACHLICHKEIT.md) —
 * sonst suggeriert die Farbe ein Ergebnis mitten im Match.
 *
 * `verbleibendeSaetze`: Platzhalter für die noch zu schießenden Sätze (keine eigene
 * Ergebnisberechnung): gezeigt wird der frühestmögliche Abschluss — der Führende braucht noch
 * aufgerundet (6 − Satzpunkte) / 2 Sätze. Gesamtfelder = gespielt + verbleibend: 0:0 -> 3,
 * 2:0 -> 3, 2:2 -> 4, 4:2 -> 4, 4:4 -> 5, 5:3 -> 5, 6:0 -> 3. Gespielt = der weitere der beiden
 * Spotter-Stände, Obergrenze 5 Sätze insgesamt.
 */
export function deriveMatchView(a: MatchSide | null, b: MatchSide | null): MatchView {
	const beendet = isMatchBeendet(a?.setPoints, b?.setPoints);
	const gespielt = Math.max(a?.setScores?.length ?? 0, b?.setScores?.length ?? 0);
	const fuehrend = Math.max(a?.setPoints ?? 0, b?.setPoints ?? 0);
	const bisZumSieg = Math.ceil(Math.max(0, SIEG_SATZPUNKTE - fuehrend) / SATZPUNKTE_PRO_SATZ);
	return {
		beendet,
		aFuehrt: beendet && a!.setPoints! > b!.setPoints!,
		bFuehrt: beendet && b!.setPoints! > a!.setPoints!,
		unentschieden: beendet && a!.setPoints! === b!.setPoints!,
		verbleibendeSaetze: Math.max(0, Math.min(MAX_SAETZE - gespielt, bisZumSieg))
	};
}
