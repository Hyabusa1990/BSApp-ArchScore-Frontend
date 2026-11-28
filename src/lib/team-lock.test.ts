import assert from 'node:assert/strict';
import { test } from 'node:test';
import { teamLockDecision } from './team-lock';

test('noch nicht gepinnt: ok', () => {
	assert.equal(teamLockDecision(null, 'Falken', false), 'ok');
});

test('gleiche Mannschaft, Match läuft: ok', () => {
	assert.equal(teamLockDecision('Falken', 'Falken', false), 'ok');
});

test('andere Mannschaft auf der Scheibe: TEAM_CHANGED', () => {
	assert.equal(teamLockDecision('Falken', 'Adler', false), 'TEAM_CHANGED');
});

test('Mannschaft verschwindet (null) nach Pin: TEAM_CHANGED', () => {
	assert.equal(teamLockDecision('Falken', null, false), 'TEAM_CHANGED');
});

test('gleiche Mannschaft, Match beendet: MATCH_COMPLETE', () => {
	assert.equal(teamLockDecision('Falken', 'Falken', true), 'MATCH_COMPLETE');
});

test('erster Load schon mit beendetem Match: MATCH_COMPLETE', () => {
	assert.equal(teamLockDecision(null, 'Falken', true), 'MATCH_COMPLETE');
});

test('Teamwechsel hat Vorrang vor Matchende', () => {
	assert.equal(teamLockDecision('Falken', 'Adler', true), 'TEAM_CHANGED');
});
