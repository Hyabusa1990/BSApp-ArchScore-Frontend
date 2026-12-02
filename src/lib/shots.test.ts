import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	normalizeCertainty,
	normalizeShots,
	normalizeShotsOrNull,
	uncertainIndexes
} from './shots';

test('Füllzeichen am Ende werden entfernt', () => {
	assert.equal(normalizeShots('+     '), '+');
	assert.equal(normalizeShots('+0899 '), '+0899');
	assert.equal(normalizeShots('+08999'), '+08999');
});

test('leere, nur aufgefüllte und fehlende Werte ergeben einen leeren String', () => {
	assert.equal(normalizeShots('      '), '');
	assert.equal(normalizeShots(''), '');
	assert.equal(normalizeShots(null), '');
	assert.equal(normalizeShots(undefined), '');
});

test('normalizeShotsOrNull lässt null stehen', () => {
	assert.equal(normalizeShotsOrNull(null), null);
	assert.equal(normalizeShotsOrNull('+     '), '+');
});

test('certainty ist immer so lang wie shots, fehlende Zeichen zählen als sicher', () => {
	assert.equal(normalizeCertainty(' * ', '+08'), ' * ');
	assert.equal(normalizeCertainty('', '+08'), '   ');
	assert.equal(normalizeCertainty(null, '+08'), '   ');
	assert.equal(normalizeCertainty(' *', '+08'), ' * ');
	assert.equal(normalizeCertainty(' *   ', '+0'), ' *');
});

test('certainty wird an die bereinigte shots-Länge angepasst (Füllzeichen zählen nicht)', () => {
	assert.equal(normalizeCertainty('*     ', '+     '), '*');
	assert.equal(normalizeCertainty('x', null), '');
});

test('uncertainIndexes liefert die Positionen der Sternchen', () => {
	assert.deepEqual(uncertainIndexes(' * *'), [1, 3]);
	assert.deepEqual(uncertainIndexes(undefined), []);
});
