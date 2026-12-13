import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { displayApi } from '$lib/api/display';
import { OVERVIEW_PARTS } from './overviewLayout';

const originalFetch = globalThis.fetch;
after(() => {
	globalThis.fetch = originalFetch;
});

function antworte(body: unknown) {
	globalThis.fetch = (async () =>
		new Response(JSON.stringify(body), {
			headers: { 'Content-Type': 'application/json' }
		})) as typeof fetch;
}

test('der erste Teil des Verhältnisses ist die Tabelle', () => {
	assert.deepEqual(OVERVIEW_PARTS.TwoToOne, { table: 2, matches: 1 });
	assert.deepEqual(OVERVIEW_PARTS.OneToTwo, { table: 1, matches: 2 });
});

test('Display-Daten ohne overviewLayout bekommen den Backend-Default', async () => {
	antworte({ displayType: 'Overview', displayTheme: 'Dark' });
	assert.equal((await displayApi.getData('t')).overviewLayout, 'TwoToOne');
	antworte({ displayType: 'Overview', displayTheme: 'Dark', overviewLayout: 'OneToOne' });
	assert.equal((await displayApi.getData('t')).overviewLayout, 'OneToOne');
});
