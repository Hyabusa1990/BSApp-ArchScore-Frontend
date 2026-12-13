import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tileSizePx } from './tileSize';

// Schmaler, hoher Bereich: die Breite begrenzt die Kachelgröße.
const area = { width: 1000, height: 500, gap: 14 };

test('zwischen den Sätzen: 3, 4 und 5 Kacheln sind gleich groß', () => {
	const sizes = [3, 4, 5].map((tiles) => tileSizePx({ ...area, tiles, minSlots: 5 }));
	assert.deepEqual(sizes, [188.8, 188.8, 188.8]);
});

test('ohne Mindestzahl richtet sich die Größe nach der Kachelzahl', () => {
	assert.equal(tileSizePx({ ...area, tiles: 6 }), 155);
});

test('die Höhe begrenzt die Kachelgröße', () => {
	assert.equal(tileSizePx({ ...area, height: 100, tiles: 3, minSlots: 5 }), 100);
});

test('keine Kacheln oder noch nicht gemessen: 0', () => {
	assert.equal(tileSizePx({ ...area, tiles: 0, minSlots: 5 }), 0);
	assert.equal(tileSizePx({ ...area, width: 0, tiles: 3 }), 0);
	assert.equal(tileSizePx({ ...area, height: 0, tiles: 3 }), 0);
});
