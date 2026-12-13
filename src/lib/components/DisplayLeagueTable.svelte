<script lang="ts">
	import type { LeagueTablePosition } from '$lib/api/display';
	import { orderLeagueTable } from '$lib/leagueTable';
	import { _ } from 'svelte-i18n';

	let { eintraege } = $props<{ eintraege: LeagueTablePosition[] }>();

	// Schriftgröße dynamisch aus dem gemessenen Platz berechnen (ResizeObserver), NICHT über
	// statisches CSS clamp()/vh — Vorbild: liga-Referenzprojekt (beamer-Route). Gemessen wird der
	// Innenbereich (ohne Padding), damit die Tabelle garantiert auf EINEN Bildschirm passt, egal
	// wie viele Mannschaften und wie schmal die Spalte ist (Übersichts-Display: halbe Breite).
	let fitEl = $state<HTMLElement | null>(null);
	let fontSize = $state('1.5rem');

	/** Zeilenhöhe in em: Zeile = line-height 1.4 + 2 × 0.25em Padding + 1px Linie (≈ 0.05em). */
	const ZEILE_EM = 1.95;
	/** Kopfzeile: 0.55em Schrift × 1.4 + 2 × 0.3em Padding, plus Linie. */
	const KOPF_EM = 1.45;
	/** Mannschaftsnamen sollen in die Breite passen: ≈ 24em Gesamtbreite (Name ≈ 12em bei 50 %). */
	const BREITE_EM = 24;

	// Server liefert `rank` explizit (Gleichstand = gleicher Platz). Haben alle Mannschaften denselben
	// Rang (initiale Tabelle), gilt die API-Reihenfolge mit aufsteigenden Plätzen, ohne Trendanzeige.
	const tabelle = $derived(orderLeagueTable(eintraege));
	const sortiert = $derived(tabelle.rows);
	const hatRang = $derived(tabelle.ranked);

	$effect(() => {
		if (!fitEl || sortiert.length === 0) return;
		const berechneFontSize = () => {
			const hoehe = fitEl!.clientHeight / (sortiert.length * ZEILE_EM + KOPF_EM);
			const breite = fitEl!.clientWidth / BREITE_EM;
			fontSize = `${Math.max(8, Math.floor(Math.min(hoehe, breite)))}px`;
		};
		berechneFontSize();
		const ro = new ResizeObserver(berechneFontSize);
		ro.observe(fitEl);
		return () => ro.disconnect();
	});
</script>

<div class="tabelle-page">
	<div class="tabelle-fit" bind:this={fitEl}>
		{#if sortiert.length === 0}
			<p class="tabelle-status">{$_('display.tabelle_empty')}</p>
		{:else}
			<table class="tabelle" style="font-size: {fontSize}">
				<thead>
					<tr>
						<th class="col-pos">{$_('display.tabelle_pos')}</th>
						<th class="col-trend"></th>
						<th class="col-mannschaft">{$_('display.tabelle_mannschaft')}</th>
						<th class="col-sp">{$_('display.tabelle_sp')}</th>
						<th class="col-mp">{$_('display.tabelle_mp')}</th>
					</tr>
				</thead>
				<tbody>
					{#each sortiert as eintrag, i (eintrag.teamName)}
						{@const spNetto = eintrag.setPointsWon - eintrag.setPointsLost}
						<tr class:even={i % 2 === 1}>
							<td class="col-pos">{eintrag.position}</td>
							<td class="col-trend">
								<!-- rankDifference = aktueller Rang − Rang zu Tabellenbeginn (Fawkes
							     StandardLeagueRuleSet): negativ = nach oben gerutscht = verbessert. -->
								{#if !hatRang}
									<span class="trend trend-same"></span>
								{:else if eintrag.rankDifference < 0}
									<span class="trend trend-up">▲ {-eintrag.rankDifference}</span>
								{:else if eintrag.rankDifference > 0}
									<span class="trend trend-down">▼ {eintrag.rankDifference}</span>
								{:else}
									<span class="trend trend-same">–</span>
								{/if}
							</td>
							<td class="col-mannschaft">{eintrag.teamName}</td>
							<td class="col-sp" class:positive={spNetto >= 0} class:negative={spNetto < 0}>
								{spNetto >= 0 ? '+' : ''}{spNetto}
							</td>
							<td class="col-mp">{eintrag.matchPointsWon}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}
	</div>
</div>

<style>
	.tabelle-page {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
		justify-content: center;
		padding: clamp(1rem, 3vh, 3rem) clamp(1rem, 3vw, 3rem);
		box-sizing: border-box;
	}

	/* Innenbereich, an dem die Schriftgröße gemessen wird (ohne das Padding der Seite). */
	.tabelle-fit {
		flex: 1;
		min-height: 0;
		min-width: 0;
		display: flex;
		flex-direction: column;
		justify-content: center;
		overflow: hidden;
	}

	.tabelle-status {
		text-align: center;
		font-size: 1.5rem;
		color: var(--monitor-muted);
	}

	.tabelle {
		width: 100%;
		border-collapse: collapse;
		table-layout: fixed;
		color: var(--monitor-fg);
		/* font-size wird per inline-style gesetzt */
	}

	.tabelle thead tr {
		border-bottom: 2px solid var(--monitor-divider-line);
	}

	.tabelle thead th {
		font-size: 0.55em;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: var(--monitor-muted);
		padding: 0.3em 0.6rem;
	}

	.tabelle tbody tr {
		border-bottom: 1px solid var(--monitor-row-border);
		line-height: 1.4;
	}

	.tabelle tbody tr.even {
		background: var(--monitor-row-even);
	}

	.tabelle tbody td {
		/* Seitlicher Abstand schrumpft bei kleiner Schrift mit, sonst werden in schmalen Spalten
		   Platz und Satzpunkte abgeschnitten (Übersicht 1:2, Issue #60). */
		padding: 0.25em min(0.6rem, 0.4em);
		vertical-align: middle;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.col-pos {
		width: 7%;
		text-align: center;
		font-weight: 700;
		color: var(--monitor-muted);
	}
	.col-trend {
		width: 11%;
		text-align: center;
	}
	/* Die Trend-Marke braucht in schmalen Spalten die ganze Zellbreite. */
	.tabelle tbody td.col-trend {
		padding-left: 0;
		padding-right: 0;
		text-overflow: clip;
	}
	.trend {
		display: inline-block;
		min-width: 3.2em;
		padding: 0.05em 0.45em;
		border-radius: 0.5em;
		font-size: 0.7em;
		font-weight: 700;
		line-height: 1.3;
		white-space: nowrap;
	}
	/* Wie die Satzpunkt-Ampel: in beiden Themes gleich. */
	.trend-up {
		background: #2f9e4f;
		color: #fff;
	}
	.trend-down {
		background: #c8304a;
		color: #fff;
	}
	.trend-same {
		color: var(--monitor-muted);
	}
	.col-mannschaft {
		text-align: left;
		font-weight: 600;
	}
	.col-mp {
		width: 20%;
		text-align: right;
		font-weight: 700;
	}
	.col-sp {
		width: 12%;
		text-align: right;
		font-weight: 700;
	}

	/* Bleiben in beiden Themes gleich — Ampelfarben lesen auf hell wie dunkel. */
	.col-sp.positive {
		color: #2f9e4f;
	}
	.col-sp.negative {
		color: #c8304a;
	}
</style>
