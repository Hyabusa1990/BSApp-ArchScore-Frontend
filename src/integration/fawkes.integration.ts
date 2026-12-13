/**
 * Integrationstest gegen ein ECHTES Fawkes-Backend (kein MSW): prüft, dass die API-Module des
 * Frontends (`$lib/api/*`) und die normalisierte Ausgabe (`shots`, `certainty`, `athletes`,
 * `matches`) mit dem tatsächlichen Verhalten des Backends zusammenspielen.
 *
 * Läuft NICHT bei `npm test` (andere Dateiendung, braucht ein Backend), sondern:
 *   docker compose -f docker/fawkes-local.compose.yaml -p fawkes-it up -d
 *   FAWKES_URL=http://localhost:18081 npm run test:integration
 * Ohne `FAWKES_URL` wird alles übersprungen. Der Test legt Benutzer/Fixture an — nur gegen eine
 * Wegwerf-Instanz laufen lassen (das lokale Compose-Setup), nicht gegen eine geteilte.
 *
 * Fawkes liegt lokal direkt unter `/` (der `/api`-Präfix wird sonst vom Reverse Proxy
 * abgeschnitten), deshalb schreibt der fetch-Shim `/api/...` auf `FAWKES_URL/...` um.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { authApi } from '$lib/api/auth';
import { bildschirmeApi } from '$lib/api/bildschirme';
import { binocularApi } from '$lib/api/binocular';
import { apiClient } from '$lib/api/client';
import { displayApi } from '$lib/api/display';
import { matchkontrolleApi } from '$lib/api/matchkontrolle';
import { veranstaltungApi, type MatchPlayChartTeam } from '$lib/api/veranstaltung';
import { uncertainIndexes } from '$lib/shots';

const BASE = process.env.FAWKES_URL?.replace(/\/$/, '');
const originalFetch = globalThis.fetch;

const TEAMS: MatchPlayChartTeam[] = Array.from({ length: 8 }, (_, i) => ({
	name: `Team ${i + 1}`,
	rank: i + 1,
	setPointsWon: 0,
	setPointsLost: 0,
	matchPointsWon: 0,
	matchPointsLost: 0
}));

describe('Fawkes-Integration', { skip: BASE ? false : 'FAWKES_URL nicht gesetzt' }, () => {
	let token = '';
	let fixtureId = 0;
	let uniqueId = '';

	before(async () => {
		globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
			const url = String(input);
			return originalFetch(url.startsWith('/api') ? `${BASE}${url.slice(4)}` : input, init);
		}) as typeof fetch;

		const password = 'Integration-Test-1234!';
		// Bekannte Backend-Eigenheit (siehe docs/README.md, Integrationstests): Die Verifizierung
		// verlangt `?email=` (nicht in der Spec) und scheitert, wenn das Token ein `/` enthält
		// (Token steht im Pfad; trifft nahezu jedes Token, nur ~4 % haben keins). Deshalb in
		// Schüben mehrere Benutzer parallel registrieren und einen mit brauchbarem Token nehmen.
		for (let schub = 0; schub < 20 && !token; schub++) {
			const kandidaten = await Promise.all(
				Array.from({ length: 25 }, async (_, i) => {
					const email = `it-${Date.now()}-${schub}-${i}@example.com`;
					const reg = await authApi.register(email, password);
					// Development-Backend nennt das Bestätigungstoken in der Antwort.
					const verifyToken = /token: (\S+)$/.exec(reg.message ?? '')?.[1];
					assert.ok(verifyToken, `kein Verifizierungstoken in: ${reg.message}`);
					return { email, verifyToken };
				})
			);
			const brauchbar = kandidaten.find((k) => !k.verifyToken.includes('/'));
			if (!brauchbar) continue;
			await apiClient.post(
				`/Auth/register/${encodeURIComponent(brauchbar.verifyToken)}?email=${encodeURIComponent(brauchbar.email)}`,
				undefined
			);
			token = (await authApi.login(brauchbar.email, password)).accessToken;
		}
		assert.ok(token, 'Registrierung/Verifizierung nicht gelungen');

		const fixture = await veranstaltungApi.create(token, {
			date: new Date().toISOString(),
			location: 'Integrationstest',
			leagueName: 'Testliga',
			fixtureName: 'Wettkampftag'
		});
		fixtureId = fixture.id;
		uniqueId = fixture.uniqueId;
		await veranstaltungApi.createMatchPlayChart(token, fixtureId, TEAMS);
		await matchkontrolleApi.setPhase(token, fixtureId, 1);
	});

	after(() => {
		globalThis.fetch = originalFetch;
	});

	test('Spielplan: 8 Mannschaften, 7 Runden, 8 Scheiben', async () => {
		const rounds = await matchkontrolleApi.loadRounds(token, fixtureId);
		assert.equal(rounds.length, 7);
		assert.equal(rounds[0].targets?.length, 8);
		const chart = await veranstaltungApi.getMatchPlayChart(token, fixtureId);
		assert.equal(chart.teamNames.length, 8);
	});

	test('Spotter: certainty bleibt über Anhängen, Markieren, Undo und Lesen erhalten', async () => {
		await binocularApi.postPfeil(uniqueId, 1, 10);
		await binocularApi.postPfeil(uniqueId, 1, 8);
		await binocularApi.postPfeil(uniqueId, 1, 9);

		const marked = await binocularApi.toggleUnsicher(uniqueId, 1, 1);
		assert.equal(marked.shots, '+89');
		assert.deepEqual(uncertainIndexes(marked.certainty), [1]);

		// Neuer Pfeil ist sicher, Markierung des zweiten bleibt.
		const more = await binocularApi.postPfeil(uniqueId, 1, 7);
		assert.equal(more.shots, '+897');
		assert.deepEqual(uncertainIndexes(more.certainty), [1]);

		// Frisch lesen: shots ohne Füllzeichen, certainty so lang wie shots.
		const read = await binocularApi.getScheibe(uniqueId, 1);
		assert.equal(read.shots, '+897');
		assert.equal(read.certainty?.length, read.shots?.length);
		assert.deepEqual(uncertainIndexes(read.certainty), [1]);

		// Undo kürzt beide; Markierung des zweiten Pfeils bleibt.
		const undone = await binocularApi.postUndo(uniqueId, 1);
		assert.equal(undone.shots, '+89');
		assert.deepEqual(uncertainIndexes(undone.certainty), [1]);

		// Zurückschalten auf sicher.
		const cleared = await binocularApi.toggleUnsicher(uniqueId, 1, 1);
		assert.deepEqual(uncertainIndexes(cleared.certainty), []);
	});

	test('Spotter: Pfeilkorrektur per putShots mit certainty in einem Schritt', async () => {
		const md = await binocularApi.putShots(uniqueId, 1, '+98', ' *');
		assert.equal(md.shots, '+98');
		assert.deepEqual(uncertainIndexes(md.certainty), [1]);
		// ohne certainty gilt alles als sicher
		const sure = await binocularApi.putShots(uniqueId, 1, '+98');
		assert.deepEqual(uncertainIndexes(sure.certainty), []);
	});

	test('Schützenmeldung (externe App) kommt in Runden-Ansicht an', async () => {
		await apiClient.put(
			`/fixtures/${fixtureId}/rounds/1/targets/1/athletes`,
			{
				athletes: [
					{ no: 7, surname: 'Zweiter', firstNames: 'Zoe' },
					{ no: 3, surname: 'Erster' }
				]
			},
			token
		);
		const round = await matchkontrolleApi.getRound(token, fixtureId, 1);
		const t1 = round.targets?.find((t) => t.targetNo === 1);
		assert.deepEqual(
			t1?.athletes?.map((a) => a.surname),
			['Zweiter', 'Erster']
		);
	});

	describe('Display', () => {
		let deviceToken = '';
		let deviceId = 0;

		before(async () => {
			await binocularApi.putShots(uniqueId, 1, '+98', ' *');
			const reg = await displayApi.register();
			deviceToken = reg.accessToken;
			const device = await bildschirmeApi.assign(token, fixtureId, reg.deviceCode);
			deviceId = device.id;
		});

		test('Match: shots, certainty und athletes normalisiert', async () => {
			await bildschirmeApi.update(token, fixtureId, deviceId, {
				displayType: 'Match',
				matchNo: 1,
				displayTheme: 'Dark',
				overviewLayout: 'TwoToOne'
			});
			const data = await displayApi.getData(deviceToken);
			assert.equal(data.displayType, 'Match');
			assert.equal(data.targets.length, 2);
			const [a, b] = data.targets;
			assert.equal(a.shots, '+98');
			assert.equal(a.certainty?.length, a.shots?.length);
			assert.deepEqual(uncertainIndexes(a.certainty), [1]);
			assert.deepEqual(
				a.athletes?.map((x) => x.surname),
				['Zweiter', 'Erster']
			);
			assert.ok(Array.isArray(b.athletes));
		});

		test('Overview: alle Matches der Runde, je zwei Scheiben', async () => {
			await bildschirmeApi.update(token, fixtureId, deviceId, {
				displayType: 'Overview',
				matchNo: null,
				displayTheme: 'Dark',
				overviewLayout: 'TwoToOne'
			});
			const data = await displayApi.getData(deviceToken);
			assert.equal(data.displayType, 'Overview');
			assert.equal(data.matches.length, 4);
			assert.deepEqual(
				data.matches.map((m) => m.matchNo),
				[1, 2, 3, 4]
			);
			for (const m of data.matches) assert.equal(m.targets.length, 2);
			const first = data.matches[0].targets[0];
			assert.equal(first.shots, '+98');
			assert.deepEqual(uncertainIndexes(first.certainty), [1]);
			// Offene Frage aus #58: liefert das Backend die Tabelle auch bei Overview?
			console.log(
				`Overview: leagueTablePositions = ${data.leagueTablePositions?.length ?? 'null'} Einträge`
			);
		});

		test('Overview: Verhältnis setzen und zurücklesen, Default TwoToOne', async () => {
			const overview = { displayType: 'Overview', matchNo: null, displayTheme: 'Dark' } as const;
			// Rohes PUT ohne das Feld: das Backend setzt auf seinen Default.
			await apiClient.put(`/fixtures/${fixtureId}/devices/${deviceId}`, overview, token);
			assert.equal((await displayApi.getData(deviceToken)).overviewLayout, 'TwoToOne');

			await bildschirmeApi.update(token, fixtureId, deviceId, {
				...overview,
				overviewLayout: 'OneToTwo'
			});
			assert.equal((await displayApi.getData(deviceToken)).overviewLayout, 'OneToTwo');
			const device = await bildschirmeApi.get(token, fixtureId, deviceId);
			assert.equal(device.overviewLayout, 'OneToTwo');
		});

		test('Tabelle und Match funktionieren nach dem Umschalten weiter', async () => {
			await bildschirmeApi.update(token, fixtureId, deviceId, {
				displayType: 'LeagueTable',
				matchNo: null,
				displayTheme: 'Light',
				overviewLayout: 'TwoToOne'
			});
			const table = await displayApi.getData(deviceToken);
			assert.equal(table.displayType, 'Table');
			assert.equal(table.matches.length, 0);
			assert.equal(table.leagueTablePositions?.length, 8);
		});
	});
});
