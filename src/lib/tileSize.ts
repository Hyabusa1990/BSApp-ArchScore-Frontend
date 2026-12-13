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
