/**
 * Kantenlänge der quadratischen Kacheln (Pfeilwerte bzw. Satzsummen) eines Teamblocks: alle
 * Kacheln passen in eine Zeile der gemessenen Fläche. `minSlots` rechnet mit mindestens so vielen
 * Plätzen, auch wenn weniger Kacheln zu sehen sind — so bleibt die Größe gleich (Issue #62).
 * `0` = nichts anzuzeigen oder noch nicht gemessen.
 */
export function tileSizePx({
	width,
	height,
	tiles,
	gap,
	minSlots = 0
}: {
	width: number;
	height: number;
	tiles: number;
	gap: number;
	minSlots?: number;
}): number {
	if (tiles <= 0 || width <= 0 || height <= 0) return 0;
	const slots = Math.max(tiles, minSlots);
	return Math.max(0, Math.min(height, (width - gap * (slots - 1)) / slots));
}

/** Anteil der Boxbreite, den die Zahl höchstens belegt — der Rest ist Rand. */
const TEXT_BREITE = 0.92;
/** Schriftgröße je Boxhöhe: Ziffern sind rund 0,72 em hoch, füllen so ≈ 83 % der Höhe. */
const TEXT_HOEHE = 1.15;

/**
 * Größte Schrift, mit der eine Zahl in eine Box passt (Issue #63). `textEm` ist die gemessene
 * Breite des Textes in em. `0` = noch nicht gemessen.
 */
export function fitFontPx({
	width,
	height,
	textEm
}: {
	width: number;
	height: number;
	textEm: number;
}): number {
	if (width <= 0 || height <= 0 || textEm <= 0) return 0;
	return Math.min(height * TEXT_HOEHE, (width * TEXT_BREITE) / textEm);
}

/**
 * Verkleinerung der zwei Zeilen eines Schützennamens (Issue #61), Faktor je Zeile zur vollen
 * Größe. `first`/`last` sind die in voller Größe gemessenen Zeilen, `firstRatio` die
 * Schriftgröße des Vornamens im Verhältnis zum Nachnamen. Zu breite Zeilen schrumpfen einzeln
 * (der Vorname wird dabei nie größer als der Nachname), eine zu niedrige Kachel verkleinert beide.
 */
export function nameScales({
	width,
	height,
	firstRatio,
	first,
	last
}: {
	width: number;
	height: number;
	firstRatio: number;
	first: { width: number; height: number } | null;
	last: { width: number; height: number };
}): { first: number; last: number } {
	const passend = (natural: number) => (natural > width ? width / natural : 1);
	const lastScale = passend(last.width);
	const firstScale = first ? Math.min(passend(first.width), lastScale / firstRatio) : 1;
	const total = last.height * lastScale + (first ? first.height * firstScale : 0);
	const hoehe = total > height ? height / total : 1;
	return { first: firstScale * hoehe, last: lastScale * hoehe };
}
