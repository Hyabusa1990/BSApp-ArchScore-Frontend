import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitFontPx, nameScales, tileSizePx } from './tileSize';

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

test('Boxzahl: in hohen Boxen begrenzt die Breite, in breiten die Höhe', () => {
	// textEm = Breite des Textes in em (zwei Stellen ≈ 1,16 em)
	assert.equal(Math.round(fitFontPx({ width: 300, height: 400, textEm: 1.2 })), 230);
	assert.equal(Math.round(fitFontPx({ width: 300, height: 100, textEm: 1.2 })), 115);
});

test('Boxzahl: noch nicht gemessen: 0', () => {
	assert.equal(fitFontPx({ width: 0, height: 100, textEm: 1.2 }), 0);
	assert.equal(fitFontPx({ width: 300, height: 100, textEm: 0 }), 0);
});

// Maße der Zeilen in voller Größe; der Vorname ist mit 60 % der Nachnamen-Schrift gesetzt.
const chip = { width: 300, height: 200, firstRatio: 0.6 };
const line = (width: number, height = 50) => ({ width, height });

test('Schützenname: was passt, bleibt in voller Größe', () => {
	assert.deepEqual(nameScales({ ...chip, first: line(150, 30), last: line(280) }), {
		first: 1,
		last: 1
	});
});

test('Schützenname: nur die zu breite Zeile schrumpft', () => {
	assert.deepEqual(nameScales({ ...chip, first: line(150, 30), last: line(400) }), {
		first: 1,
		last: 0.75
	});
	assert.deepEqual(nameScales({ ...chip, first: line(600, 30), last: line(280) }), {
		first: 0.5,
		last: 1
	});
});

test('Schützenname: der Vorname wird nie größer als der Nachname', () => {
	const s = nameScales({ ...chip, first: line(150, 30), last: line(750) });
	assert.equal(s.last, 0.4);
	assert.equal(s.first * chip.firstRatio, s.last);
});

test('Schützenname: zu niedrige Kachel verkleinert beide Zeilen gleich', () => {
	assert.deepEqual(nameScales({ ...chip, height: 40, first: line(150, 30), last: line(280) }), {
		first: 0.5,
		last: 0.5
	});
});

test('Schützenname: ohne Vornamen zählt nur der Nachname', () => {
	assert.equal(nameScales({ ...chip, height: 50, first: null, last: line(600) }).last, 0.5);
});
