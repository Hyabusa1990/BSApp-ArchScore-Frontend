<script lang="ts">
	import type { LeagueTablePosition, MatchDisplayData } from '$lib/api/display';
	import { deriveMatchView } from '$lib/matchView';
	import { OVERVIEW_PARTS, type OverviewLayout } from '$lib/overviewLayout';
	import MonitorTeamBlock from './MonitorTeamBlock.svelte';
	import DisplayLeagueTable from './DisplayLeagueTable.svelte';

	/**
	 * Übersichts-Display (`displayType === 'Overview'`): links alle Matches der aktuellen Runde
	 * untereinander (je zwei kompakte Teamblöcke, gleiche Anzeige wie im Match-Display), rechts
	 * die Tabelle. Die Breite teilt sich nach `layout` (Issue #60). Liefert das Backend keine Tabelle, nehmen die Matches die ganze Breite ein.
	 */
	let { matches, leagueTable, layout } = $props<{
		matches: MatchDisplayData[];
		leagueTable: LeagueTablePosition[];
		layout: OverviewLayout;
	}>();

	const anteile = $derived(OVERVIEW_PARTS[layout as OverviewLayout]);

	// Höhe des Match-Bereichs wird gemessen; jeder Teamblock bekommt davon seinen Anteil
	// (2 Blöcke je Match). `--blk` steuert die Typografie in `MonitorTeamBlock compact`, damit
	// immer alle Matches auf einen Bildschirm passen, egal wie viele es sind.
	let matchesHeight = $state(0);

	const paare = $derived(
		matches
			.filter((m: MatchDisplayData) => m.targets.length >= 2)
			.map((m: MatchDisplayData) => ({
				matchNo: m.matchNo,
				a: m.targets[0],
				b: m.targets[1],
				view: deriveMatchView(m.targets[0], m.targets[1])
			}))
	);

	const blk = $derived(matchesHeight > 0 ? matchesHeight / (Math.max(1, paare.length) * 2) : 0);
</script>

<div class="overview">
	<div
		class="overview-matches"
		bind:clientHeight={matchesHeight}
		style:flex-grow={anteile.matches}
		style:--blk={blk > 0 ? `${blk}px` : undefined}
	>
		{#each paare as p (p.matchNo)}
			<div class="overview-match">
				<MonitorTeamBlock
					compact
					seite={p.a}
					satzpunkteFuehrt={p.view.aFuehrt}
					satzpunkteZurueck={p.view.bFuehrt}
					satzpunkteUnentschieden={p.view.unentschieden}
					gegnerSetScores={p.b.setScores ?? null}
					verbleibendeSaetze={p.view.verbleibendeSaetze}
				/>
				<MonitorTeamBlock
					compact
					rechtsOrientiert
					seite={p.b}
					satzpunkteFuehrt={p.view.bFuehrt}
					satzpunkteZurueck={p.view.aFuehrt}
					satzpunkteUnentschieden={p.view.unentschieden}
					gegnerSetScores={p.a.setScores ?? null}
					verbleibendeSaetze={p.view.verbleibendeSaetze}
				/>
			</div>
		{/each}
	</div>

	{#if leagueTable.length > 0}
		<div class="overview-table" style:flex-grow={anteile.table}>
			<DisplayLeagueTable eintraege={leagueTable} />
		</div>
	{/if}
</div>

<style>
	.overview {
		flex: 1;
		display: flex;
		min-height: 0;
		min-width: 0;
	}

	.overview-matches {
		/* Anteil per `flex-grow` aus dem Layout; Basis 0, damit nur das Verhältnis zählt. */
		flex: 1 1 0;
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
		overflow: hidden;
		/* `cqw` in `MonitorTeamBlock compact`: bei schmaler Spalte schrumpfen Boxen und Namen mit,
		   damit den Pfeilfeldern Platz bleibt (Issue #60). */
		container-type: inline-size;
	}

	/* Ein Match = zwei Teamblöcke; dünne Linie zwischen den Matches. */
	.overview-match {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-height: 0;
		/* Matches klar voneinander absetzen: dickere Trennlinie + abwechselnd leicht getönter
		   Hintergrund; die zwei Teams eines Matches bleiben durch eine dünne Linie verbunden. */
		border-bottom: 4px solid var(--monitor-match-divider);
	}

	.overview-match:nth-child(even) {
		background: var(--monitor-match-alt);
	}

	.overview-match:last-child {
		border-bottom: none;
	}

	.overview-match > :global(.monitor-block + .monitor-block) {
		border-top: 1px solid var(--monitor-divider-line);
	}

	.overview-table {
		flex: 1 1 0;
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
		border-left: 1px solid var(--monitor-divider-line);
	}
</style>
