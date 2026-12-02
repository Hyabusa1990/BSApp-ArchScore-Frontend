/**
 * Fawkes füllt den `shots`-String eines Satzes beim Lesen mit Leerzeichen auf die Satzlänge
 * auf (`Scoresheet.AllShots`, `PadRight`): ein einzelner Pfeil `+` kommt als `"+     "` zurück,
 * ein bestätigter/leerer Satz als `"      "`. Leerzeichen sind also "nicht geschossen", nie ein
 * Pfeil — ohne Bereinigung hängt der Spotter den nächsten Pfeil hinter die Füllzeichen (Fawkes
 * schneidet ihn ab) und `decodeShot(' ')` ergibt fälschlich 0 = "M".
 */
export function normalizeShots(shots: string | null | undefined): string {
	return (shots ?? '').trimEnd();
}

/** Wie `normalizeShots`, lässt `null` aber `null` (Feld ist in der API nullable). */
export function normalizeShotsOrNull(shots: string | null): string | null {
	return shots === null ? null : normalizeShots(shots);
}

/**
 * `certainty` hat pro Pfeil in `shots` ein Zeichen: `*` = unsicher, Leerzeichen = sicher. Fehlende
 * Zeichen (Feld fehlt/kürzer als `shots`) zählen als sicher, überzählige werden abgeschnitten —
 * das Ergebnis ist immer genau so lang wie `shots` (nach `normalizeShots`).
 */
export function normalizeCertainty(
	certainty: string | null | undefined,
	shots: string | null | undefined
): string {
	const laenge = normalizeShots(shots).length;
	return (certainty ?? '').padEnd(laenge, ' ').slice(0, laenge);
}

/** Pfeil-Indizes (0-basiert), die als unsicher markiert sind. */
export function uncertainIndexes(certainty: string | null | undefined): number[] {
	return [...(certainty ?? '')].flatMap((c, i) => (c === '*' ? [i] : []));
}
