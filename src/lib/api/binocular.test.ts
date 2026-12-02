import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { binocularApi } from './binocular';
import { uncertainIndexes } from '../shots';
import { athleteLabel, deriveMonitorStatus, displayApi, type DisplaySeite } from './display';

/**
 * Regression: Fawkes füllt `shots` beim Lesen mit Leerzeichen auf Satzlänge auf ("+     ").
 * Früher hängte `postPfeil` den nächsten Pfeil dahinter ("+     0"), Fawkes schnitt ihn ab und
 * die Leerzeichen wurden als "M" angezeigt — es ließ sich nur ein Pfeil erfassen.
 *
 * Fake-Fawkes: merkt sich den zuletzt per PUT gesetzten Stand (auf 6 Zeichen gekürzt) und gibt
 * ihn beim Lesen wie die echte API auf 6 Zeichen aufgefüllt zurück.
 */
const originalFetch = globalThis.fetch;
let stored = '';
let puts: string[] = [];
let storedCertainty = '';
let putCertainties: string[] = [];

function padded(shots: string) {
	return shots ? shots.padEnd(6, ' ') : shots;
}

beforeEach(() => {
	stored = '';
	storedCertainty = '';
	puts = [];
	putCertainties = [];
	globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = String(input);
		const method = init?.method ?? 'GET';
		const body = (shots: string) =>
			JSON.stringify({
				targetNo: 1,
				teamName: 'A',
				currentSetNo: 1,
				currentSetScore: null,
				isConfirmed: false,
				matchComplete: false,
				shots,
				certainty: padded(storedCertainty)
			});
		if (url.endsWith('/spotter/shots') && method === 'PUT') {
			const sent = JSON.parse(String(init?.body)).shots as string;
			const sentCertainty = (JSON.parse(String(init?.body)).certainty as string | undefined) ?? '';
			puts.push(sent);
			putCertainties.push(sentCertainty);
			storedCertainty = sentCertainty.slice(0, 6).trimEnd();
			stored = sent.slice(0, 6).trimEnd();
			return new Response(body(stored));
		}
		if (url.endsWith('/spotter/info')) return new Response(body(padded(stored)));
		if (url.endsWith('/displays/data')) {
			return new Response(
				JSON.stringify({
					displayType: 'Match',
					displayTheme: 'Light',
					targets: [{ targetNo: 1, teamName: 'A', shots: padded(stored), setScores: null }],
					leagueTablePositions: null,
					deviceCode: '1'
				})
			);
		}
		return new Response('', { status: 404 });
	}) as typeof fetch;
});

afterEach(() => {
	globalThis.fetch = originalFetch;
});

test('mehrere Pfeile nacheinander werden erfasst (kein Anhängen hinter Füllzeichen)', async () => {
	await binocularApi.postPfeil('guid', 1, 10);
	await binocularApi.postPfeil('guid', 1, 0);
	await binocularApi.postPfeil('guid', 1, 8);
	const last = await binocularApi.postPfeil('guid', 1, 9);

	assert.deepEqual(puts, ['+', '+0', '+08', '+089']);
	assert.equal(last.shots, '+089');
});

test('getScheibe liefert shots ohne Füllzeichen', async () => {
	await binocularApi.postPfeil('guid', 1, 10);
	const info = await binocularApi.getScheibe('guid', 1);
	assert.equal(info.shots, '+');
});

test('Undo entfernt den letzten Pfeil, nicht ein Füllzeichen', async () => {
	await binocularApi.postPfeil('guid', 1, 10);
	await binocularApi.postPfeil('guid', 1, 7);
	const after = await binocularApi.postUndo('guid', 1);
	assert.equal(puts.at(-1), '+');
	assert.equal(after.shots, '+');
});

test('Anzeige: aufgefüllter leerer Satz gilt nicht als laufend, Füllzeichen sind keine Pfeile', async () => {
	stored = '+';
	const data = await displayApi.getData('token');
	assert.equal(data.targets[0].shots, '+');

	stored = '';
	const empty = await displayApi.getData('token');
	assert.equal(deriveMonitorStatus(empty.targets[0] as DisplaySeite), 'VOR_DEM_MATCH');
});

test('Anzeige: offener Satz in setScores erscheint nicht', async () => {
	const orig = globalThis.fetch;
	const antwort = (shots: string, setScores: (number | null)[]) =>
		(async () =>
			new Response(
				JSON.stringify({
					displayType: 'Match',
					displayTheme: 'Light',
					targets: [{ targetNo: 1, teamName: 'A', shots, setScores }],
					leagueTablePositions: null,
					deviceCode: null
				})
			)) as typeof fetch;

	globalThis.fetch = antwort('      ', [56, 56, null]);
	const zwischen = (await displayApi.getData('t')).targets[0] as DisplaySeite;
	assert.deepEqual(zwischen.setScores, [56, 56]);
	assert.equal(deriveMonitorStatus(zwischen), 'ZWISCHEN_SAETZEN');
	globalThis.fetch = orig;
});

test('toggleUnsicher markiert einen beliebigen Pfeil und schaltet zurück', async () => {
	await binocularApi.postPfeil('guid', 1, 10);
	await binocularApi.postPfeil('guid', 1, 8);

	const unsicher = await binocularApi.toggleUnsicher('guid', 1, 0);
	assert.equal(putCertainties.at(-1), '*');
	assert.equal(unsicher.certainty, '* ');

	const beide = await binocularApi.toggleUnsicher('guid', 1, 1);
	assert.equal(beide.certainty, '**');

	const sicher = await binocularApi.toggleUnsicher('guid', 1, 0);
	assert.equal(sicher.certainty, ' *');
});

test('Markierung bleibt beim Anhängen erhalten, neuer Pfeil ist sicher, Undo kürzt certainty', async () => {
	await binocularApi.postPfeil('guid', 1, 10);
	await binocularApi.toggleUnsicher('guid', 1, 0);
	const mit = await binocularApi.postPfeil('guid', 1, 7);
	assert.equal(mit.shots, '+7');
	assert.equal(mit.certainty, '* ');

	await binocularApi.postUndo('guid', 1);
	assert.equal(putCertainties.at(-1), '*');
	const zurueck = await binocularApi.postUndo('guid', 1);
	assert.equal(zurueck.shots, '');
	assert.equal(putCertainties.at(-1), '');
});

test('Toggle ohne erfassten Pfeil ändert nichts', async () => {
	const before = puts.length;
	await binocularApi.toggleUnsicher('guid', 1, 0);
	assert.equal(puts.length, before);
});

test('putShots sendet certainty mit', async () => {
	const md = await binocularApi.putShots('guid', 1, '+08', ' * ');
	assert.equal(md.certainty, ' * ');
});

test('Anzeige: certainty kommt index-gleich zu shots an und markiert unsichere Pfeile', async () => {
	const orig = globalThis.fetch;
	globalThis.fetch = (async () =>
		new Response(
			JSON.stringify({
				displayType: 'Match',
				displayTheme: 'Light',
				targets: [
					{ targetNo: 1, teamName: 'A', shots: '+08   ', certainty: ' *    ', setScores: null },
					{ targetNo: 2, teamName: 'B', shots: '9     ', setScores: null }
				],
				leagueTablePositions: null,
				deviceCode: null
			})
		)) as typeof fetch;
	const [a, b] = (await displayApi.getData('t')).targets as DisplaySeite[];
	globalThis.fetch = orig;

	assert.equal(a.shots, '+08');
	assert.equal(a.certainty, ' * ');
	assert.deepEqual(uncertainIndexes(a.certainty), [1]);
	// Fehlendes Feld = alles sicher
	assert.deepEqual(uncertainIndexes(b.certainty), []);
});

test('athleteLabel: Vorname Nachname, ohne Vornamen nur der Nachname', () => {
	assert.equal(athleteLabel({ no: 1, surname: 'Müller', firstNames: 'Anna' }), 'Anna Müller');
	assert.equal(athleteLabel({ no: 2, surname: 'Wagner' }), 'Wagner');
	assert.equal(athleteLabel({ no: 3, surname: ' Weber ', firstNames: ' ' }), 'Weber');
});

test('Anzeige: athletes kommt nie null an und behält die Meldereihenfolge', async () => {
	const orig = globalThis.fetch;
	globalThis.fetch = (async () =>
		new Response(
			JSON.stringify({
				displayType: 'Match',
				displayTheme: 'Light',
				targets: [
					{
						targetNo: 1,
						teamName: 'A',
						shots: null,
						setScores: null,
						athletes: [
							{ no: 7, surname: 'Zweiter' },
							{ no: 3, surname: 'Erster' }
						]
					},
					{ targetNo: 2, teamName: 'B', shots: null, setScores: null, athletes: null }
				],
				leagueTablePositions: null,
				deviceCode: null
			})
		)) as typeof fetch;
	const [a, b] = (await displayApi.getData('t')).targets as DisplaySeite[];
	globalThis.fetch = orig;

	assert.deepEqual(
		a.athletes?.map((x) => x.surname),
		['Zweiter', 'Erster']
	);
	assert.deepEqual(b.athletes, []);
});
