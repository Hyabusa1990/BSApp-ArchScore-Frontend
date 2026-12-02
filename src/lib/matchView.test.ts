import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deriveMatchView, type MatchSide } from './matchView';

const side = (setPoints: number | null, played = 0): MatchSide => ({
	setPoints,
	setScores: Array.from({ length: played }, () => 50)
});

test('laufendes Match: neutral, keine Führung eingefärbt', () => {
	const v = deriveMatchView(side(4, 2), side(2, 2));
	assert.equal(v.beendet, false);
	assert.equal(v.aFuehrt, false);
	assert.equal(v.bFuehrt, false);
	assert.equal(v.unentschieden, false);
});

test('beendetes Match: Sieger und Unentschieden', () => {
	assert.equal(deriveMatchView(side(6, 3), side(2, 3)).aFuehrt, true);
	assert.equal(deriveMatchView(side(1, 3), side(7, 3)).bFuehrt, true);
	assert.equal(deriveMatchView(side(5, 5), side(5, 5)).unentschieden, true);
});

test('verbleibende Sätze bis zum frühestmöglichen Abschluss', () => {
	assert.equal(deriveMatchView(side(0), side(0)).verbleibendeSaetze, 3);
	assert.equal(deriveMatchView(side(2, 1), side(0, 1)).verbleibendeSaetze, 2);
	assert.equal(deriveMatchView(side(4, 3), side(2, 3)).verbleibendeSaetze, 1);
	assert.equal(deriveMatchView(side(4, 4), side(4, 4)).verbleibendeSaetze, 1);
	assert.equal(deriveMatchView(side(6, 3), side(0, 3)).verbleibendeSaetze, 0);
});

test('ohne Seiten: nichts beendet, 3 Sätze offen', () => {
	const v = deriveMatchView(null, null);
	assert.equal(v.beendet, false);
	assert.equal(v.verbleibendeSaetze, 3);
});
