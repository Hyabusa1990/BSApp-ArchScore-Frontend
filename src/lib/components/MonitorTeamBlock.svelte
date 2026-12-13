<script lang="ts">
	import { athleteLabel, deriveMonitorStatus, type DisplaySeite } from '$lib/api/display';
	import { decodeShot } from '$lib/api/binocular';
	import { uncertainIndexes } from '$lib/shots';
	import { fitFontPx, nameScales, tileSizePx } from '$lib/tileSize';
	import { _ } from 'svelte-i18n';
	import { onMount } from 'svelte';

	let {
		seite,
		rechtsOrientiert = false,
		satzpunkteFuehrt = false,
		satzpunkteZurueck = false,
		satzpunkteUnentschieden = false,
		gegnerSetScores = null,
		verbleibendeSaetze = 0,
		compact = false
	} = $props<{
		seite: DisplaySeite;
		rechtsOrientiert?: boolean;
		satzpunkteFuehrt?: boolean;
		satzpunkteZurueck?: boolean;
		satzpunkteUnentschieden?: boolean;
		/** setScores der gegnerischen Seite, für den Positionsvergleich in ZWISCHEN_SAETZEN
		 * (siehe Issue #16) — von +page.svelte durchgereicht. */
		gegnerSetScores?: number[] | null;
		/** Anzahl noch möglicher weiterer Sätze (0 wenn das Match entschieden ist) — wird in
		 * ZWISCHEN_SAETZEN als graue Platzhalter hinter den Satz-Kästchen gezeigt. */
		verbleibendeSaetze?: number;
		/** Kleine Typografie für das Übersichts-Display (mehrere Matches untereinander). */
		compact?: boolean;
	}>();

	const status = $derived(deriveMonitorStatus(seite));

	// Zielscheiben-Farbschema: 10-9 gelb, 8-7 rot, 6-5 blau, 4-3 schwarz, 2-1 weiß, M grün.
	function ringColorClass(val: number | null): string {
		if (val === null) return 'ring-leer';
		if (val === 0) return 'ring-gruen';
		if (val >= 9) return 'ring-gelb';
		if (val >= 7) return 'ring-rot';
		if (val >= 5) return 'ring-blau';
		if (val >= 3) return 'ring-schwarz';
		return 'ring-weiss';
	}

	function ringLabel(val: number | null): string {
		if (val === null) return '–';
		return val === 0 ? 'M' : String(val);
	}

	// Vergleich mit demselben Satz der gegnerischen Mannschaft (gleiche Index-Position) —
	// eigener Wert höher = grün (führt), niedriger = rot (liegt zurück), gleich = hellgrau.
	function vergleichsKlasse(eigen: number, gegner: number | null | undefined): string {
		if (gegner == null) return 'punkte-gleich';
		if (eigen > gegner) return 'punkte-fuehrend';
		if (eigen < gegner) return 'punkte-rueckstand';
		return 'punkte-gleich';
	}

	/** `unsicher`: der Spotter hat den Pfeil als unsicher markiert (blauer Ring). */
	type AnzeigeWert = { label: string; colorClass: string; unsicher?: boolean };

	// Pfeilwerte des laufenden Satzes, aus dem shots-String geparst (gleiche Dekodierung wie
	// beim Spotter, siehe #9) — wächst von links nach rechts mit jedem Treffer, keine
	// Platzhalter für noch nicht geschossene Pfeile (bewusst reduziert für die
	// Zuschauer-Anzeige aus der Distanz).
	const unsichereIndizes = $derived(new Set(uncertainIndexes(seite.certainty)));
	const shotsWerte = $derived<AnzeigeWert[]>(
		status === 'SATZ_LAEUFT' && seite.shots
			? seite.shots.split('').map((zeichen: string, i: number) => {
					const ringzahl = decodeShot(zeichen);
					return {
						label: ringLabel(ringzahl),
						colorClass: ringColorClass(ringzahl),
						unsicher: unsichereIndizes.has(i)
					};
				})
			: []
	);

	// Ein Kästchen pro abgeschlossenem Satz, farblich gegen die gegnerische Mannschaft an
	// derselben Index-Position verglichen.
	const setScoreWerte = $derived<AnzeigeWert[]>(
		status === 'ZWISCHEN_SAETZEN' && seite.setScores
			? seite.setScores.map((wert: number, i: number) => ({
					label: String(wert),
					colorClass: vergleichsKlasse(wert, gegnerSetScores?.[i])
				}))
			: []
	);

	const boxWerte = $derived<AnzeigeWert[]>(
		status === 'SATZ_LAEUFT' ? shotsWerte : status === 'ZWISCHEN_SAETZEN' ? setScoreWerte : []
	);

	// SATZ_LAEUFT: immer 6 Pfeilfelder reserviert, damit sich die Feldgröße beim Eintragen neuer
	// Pfeile nicht ändert. ZWISCHEN_SAETZEN: je ein Platzhalter pro noch möglichem Satz. Noch
	// nicht Belegtes erscheint als leeres graues Kästchen.
	const PFEIL_SLOTS = 6;
	const leereSlots = $derived(
		status === 'SATZ_LAEUFT'
			? Math.max(0, PFEIL_SLOTS - boxWerte.length)
			: status === 'ZWISCHEN_SAETZEN'
				? Math.max(0, verbleibendeSaetze)
				: 0
	);

	const satzpunkteBoxClass = $derived(
		satzpunkteFuehrt
			? 'punkte-fuehrend'
			: satzpunkteZurueck
				? 'punkte-rueckstand'
				: satzpunkteUnentschieden
					? 'punkte-gleich'
					: ''
	);

	// Pfeilgröße wird in JS aus der tatsächlich gemessenen Breite/Höhe des Containers
	// berechnet, NICHT über CSS aspect-ratio + flex-shrink + Container-Queries — diese
	// Kombination löst in Chromium einen Layout-Bug aus (Höhe folgt nicht der Breite,
	// die Zeile bläht sich auf ein Vielfaches der verfügbaren Höhe auf; reproduziert bei
	// 720p/FullHD mit 5-6 Pfeilen). Die pixelgenaue JS-Berechnung ist zwar weniger elegant,
	// aber deterministisch: Pfeile passen garantiert in eine Zeile (nie Umbruch) und ihre
	// Schrift bleibt immer proportional zum tatsächlichen Kästchen. Gilt gleichermaßen für
	// die setScores-Boxen in ZWISCHEN_SAETZEN — dieselbe Größenberechnung, andere Werte.
	let arrowsWidth = $state(0);
	let arrowsHeight = $state(0);
	// Platz für den Ring unsicherer Pfeile (Ring + Abstand = 6 px je Seite, zwei Nachbarn = 12 px).
	const ARROW_GAP_PX = 14;
	// Zwischen den Sätzen wird immer mit der größtmöglichen Satzzahl gerechnet, damit die Kacheln
	// bei 3, 4 und 5 gleich groß sind (Issue #62).
	const MAX_SAETZE = 5;
	const arrowSizePx = $derived(
		tileSizePx({
			width: arrowsWidth,
			height: arrowsHeight,
			tiles: boxWerte.length + leereSlots,
			minSlots: status === 'ZWISCHEN_SAETZEN' ? MAX_SAETZE : 0,
			gap: ARROW_GAP_PX
		})
	);

	// Größere Zahlen in den beiden Boxen rechts (Issue #63): Die Box behält ihre Maße — sie
	// werden von einem unsichtbaren Platzhalter in der bisherigen CSS-Schriftgröße bestimmt. Die
	// sichtbare Zahl liegt darüber und bekommt die größte Schrift, die in die gemessene Box passt.
	function zahlFuellen(box: HTMLElement) {
		const platzhalter = box.querySelector<HTMLElement>('.monitor-box-platzhalter')!;
		const anpassen = () => {
			const px = fitFontPx({
				width: box.clientWidth,
				height: box.clientHeight,
				textEm: platzhalter.offsetWidth / parseFloat(getComputedStyle(platzhalter).fontSize)
			});
			if (px > 0) box.style.setProperty('--zahl', `${px}px`);
		};
		anpassen();
		const ro = new ResizeObserver(anpassen);
		ro.observe(box);
		ro.observe(platzhalter);
		return { destroy: () => ro.disconnect() };
	}

	// Schützennamen nie abschneiden (Issue #61): Passt eine Zeile nicht in die Kachel, wird nur
	// ihre Schrift verkleinert. Gemessen wird immer in voller Größe (Faktoren zurückgesetzt); die
	// Kachelgröße hängt nicht vom Text ab, es kann also keine Resize-Schleife entstehen.
	/** Schriftgröße des Vornamens im Verhältnis zum Nachnamen, passend zum CSS unten. */
	const VORNAME_ANTEIL = 0.6;

	function namePassen(chip: HTMLElement, name: string) {
		const anpassen = () => {
			chip.style.removeProperty('--vor');
			chip.style.removeProperty('--nach');
			const stil = getComputedStyle(chip);
			const zeile = (klasse: string) => {
				const el = chip.querySelector<HTMLElement>(klasse);
				return el ? { width: el.offsetWidth, height: el.offsetHeight } : null;
			};
			const scales = nameScales({
				width: chip.clientWidth - parseFloat(stil.paddingLeft) - parseFloat(stil.paddingRight),
				height: chip.clientHeight - parseFloat(stil.paddingTop) - parseFloat(stil.paddingBottom),
				firstRatio: VORNAME_ANTEIL,
				first: zeile('.monitor-vorname'),
				last: zeile('.monitor-nachname')!
			});
			chip.style.setProperty('--vor', String(scales.first));
			chip.style.setProperty('--nach', String(scales.last));
		};
		let aktuell = name;
		anpassen();
		const ro = new ResizeObserver(anpassen);
		ro.observe(chip);
		return {
			// Polling liefert meist denselben Namen — nur bei einer Änderung neu messen.
			update(neu: string) {
				if (neu === aktuell) return;
				aktuell = neu;
				anpassen();
			},
			destroy: () => ro.disconnect()
		};
	}

	// ── Animationen (Issue #27) ─────────────────────────────────────────────────
	// Bewusste Erweiterung ggü. dem Referenzprojekt (dort keine Animationen, siehe
	// FACHLICHKEIT.md „Display-Workflow"): neue Pfeile rasten ein, Ringsumme/Satzpunkte
	// pulsieren bei Änderung — damit der Zuschauer aus 20–30 m die Änderung mitbekommt.
	//
	// Erkennung neuer Pfeile ohne Vergleichslogik pro Wert: Die Pfeil-Schleife ist nach
	// `satzKey` + Index geschlüsselt. Innerhalb eines Satzes bleibt ein Element für seinen Index
	// bestehen (Korrektur = nur neuer Wert, keine Animation, Undo = Element fällt weg), neu
	// erzeugt wird ein Element nur für einen wirklich neu dazugekommenen Pfeil — oder für alle,
	// sobald ein neuer Satz beginnt. Die Animationsklasse wird genau beim Erzeugen gesetzt
	// (`einrasten`-Action), nie nachträglich — Größenänderungen (`arrowSizePx`) spielen also
	// nichts erneut ab. Beim ersten Anzeigen der Komponente (Seite geladen/neu geladen) wird
	// bewusst nichts animiert (`bereit`).
	const satzKey = $derived(`${status}-${seite.setScores?.length ?? 0}`);

	let bereit = false;
	let vorigerSatzKey: string | null = null;
	let vorigeAnzahl = 0;
	// Index des ersten Pfeils, der mit der aktuellen Abfrage neu dazugekommen ist — Basis für
	// den Versatz, wenn in einer 3-s-Abfrage mehrere Pfeile auf einmal kommen.
	let batchStart = 0;

	$effect.pre(() => {
		const key = satzKey;
		const anzahl = boxWerte.length;
		if (key !== vorigerSatzKey) batchStart = 0;
		else if (anzahl > vorigeAnzahl) batchStart = vorigeAnzahl;
		vorigerSatzKey = key;
		vorigeAnzahl = anzahl;
	});

	onMount(() => {
		bereit = true;
	});

	const PFEIL_VERSATZ_MS = 150;

	function einrasten(node: HTMLElement, index: number) {
		if (!bereit || status !== 'SATZ_LAEUFT') return;
		node.style.animationDelay = `${Math.max(0, index - batchStart) * PFEIL_VERSATZ_MS}ms`;
		spieleAnimation(node, 'monitor-arrow-neu');
	}

	function pulsieren(node: HTMLElement) {
		if (bereit) spieleAnimation(node, 'monitor-puls');
	}

	function spieleAnimation(node: HTMLElement, klasse: string) {
		// Ohne Animation käme nie ein `animationend` — Klasse dann gar nicht erst setzen (das CSS
		// schaltet sie für diesen Fall zusätzlich ab).
		if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		node.classList.add(klasse);
		node.addEventListener(
			'animationend',
			() => {
				node.classList.remove(klasse);
				node.style.animationDelay = '';
			},
			{ once: true }
		);
	}
</script>

<div class="monitor-block" class:compact>
	<div class="monitor-header {rechtsOrientiert ? 'monitor-header-rechts' : ''}">
		<span class="monitor-badge">{seite.targetNo ?? '–'}</span>
		<span class="monitor-team-name">{seite.teamName ?? $_('display.no_team')}</span>
	</div>

	{#if status === 'VOR_DEM_MATCH'}
		<!-- Immer 3 Plätze (ein Platz je Schütze): fehlende Namen als graue Platzhalter-Kachel,
		     gleiche Geometrie wie der Namens-Chip, damit nichts springt, wenn Namen eintreffen. -->
		<div class="monitor-schuetzen-grid">
			{#each [0, 1, 2] as i (i)}
				{@const athlete = seite.athletes?.[i]}
				{@const name = athlete ? athleteLabel(athlete) : ''}
				{#if athlete && name}
					{@const vorname = athlete.firstNames?.trim()}
					<div class="monitor-schuetze-chip" title={name} use:namePassen={name}>
						{#if vorname}
							<span class="monitor-vorname">{vorname}</span>
						{/if}
						<span class="monitor-nachname">{athlete.surname.trim()}</span>
					</div>
				{:else}
					<div class="monitor-schuetze-chip monitor-schuetze-platzhalter"></div>
				{/if}
			{/each}
		</div>
	{:else}
		<div class="monitor-satz-row">
			<div class="monitor-arrows" bind:clientWidth={arrowsWidth} bind:clientHeight={arrowsHeight}>
				<!-- Einzelne style:-Direktiven statt eines style-Attributs: ein Attribut würde bei
				     jeder Größenänderung komplett neu gesetzt und das von `einrasten` gesetzte
				     animation-delay überschreiben. -->
				{#each boxWerte as wert, i (`${satzKey}-${i}`)}
					<div
						class="monitor-arrow {wert.colorClass} {wert.unsicher ? 'monitor-arrow-unsicher' : ''}"
						style:width="{arrowSizePx}px"
						style:height="{arrowSizePx}px"
						style:font-size="{arrowSizePx * 0.7}px"
						use:einrasten={i}
					>
						{wert.label}
					</div>
				{/each}
				{#each { length: leereSlots } as _unused, i (`leer-${i}`)}
					<div
						class="monitor-arrow monitor-arrow-leer"
						style:width="{arrowSizePx}px"
						style:height="{arrowSizePx}px"
					></div>
				{/each}
			</div>
			<div class="monitor-boxes">
				{#if status === 'SATZ_LAEUFT'}
					{#key seite.currentSetScore}
						<div class="monitor-box monitor-box-neutral" use:zahlFuellen use:pulsieren>
							<!-- Immer zweistellig bemessen, damit die Box nicht mit der Summe springt. -->
							<span class="monitor-box-platzhalter" aria-hidden="true">00</span>
							<span class="monitor-box-zahl">{seite.currentSetScore ?? 0}</span>
						</div>
					{/key}
				{/if}
				{#if seite.setPoints !== null}
					{#key seite.setPoints}
						<div
							class="monitor-box monitor-box-punkte {satzpunkteBoxClass}"
							use:zahlFuellen
							use:pulsieren
						>
							<span class="monitor-box-platzhalter" aria-hidden="true">0</span>
							<span class="monitor-box-zahl">{seite.setPoints}</span>
						</div>
					{/key}
				{/if}
			</div>
		</div>
	{/if}
</div>

<style>
	/* Zielgruppe: 42-49" Bildschirme zwischen den Scheiben, 20-30m Leseabstand.
	   Alle Größen bewusst dominant vh-basiert (nicht vw) — die Höhe der beiden
	   gestapelten Team-Blöcke ist die knappe Ressource, und vh skaliert mit der
	   physischen Bildschirmgröße unabhängig von der Auflösung (TVs haben i.d.R.
	   devicePixelRatio 1). Maximalwerte dienen nur als Notbremse nach oben. */
	.monitor-block {
		flex: 1;
		display: flex;
		flex-direction: column;
		padding: 0.6rem clamp(1rem, 2vw, 2rem);
		gap: clamp(0.4rem, 1vh, 1rem);
		min-height: 0;
	}

	.monitor-header {
		display: flex;
		align-items: center;
		gap: clamp(0.6rem, 1.5vh, 1.5rem);
		flex-shrink: 0;
		min-width: 0;
	}

	/* Untere Mannschaft rechtsbündig, Name vor Scheibennummer-Badge (Bildschirm steht
	   zwischen den Scheiben — jede Mannschaft ist zu "ihrer" Seite hin orientiert). */
	.monitor-header-rechts {
		flex-direction: row-reverse;
		justify-content: flex-start;
	}

	.monitor-badge {
		display: flex;
		align-items: center;
		justify-content: center;
		width: clamp(3rem, 7.5vh, 6rem);
		height: clamp(3rem, 7.5vh, 6rem);
		background: var(--monitor-elevated);
		color: var(--monitor-elevated-fg);
		border-radius: 0.4rem;
		font-size: clamp(1.6rem, 4vh, 3.2rem);
		font-weight: 800;
		flex-shrink: 0;
	}

	.monitor-team-name {
		font-size: clamp(3rem, 9vh, 8rem);
		font-weight: 800;
		letter-spacing: 0.01em;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		min-width: 0;
	}

	.monitor-schuetzen-grid {
		flex: 1;
		display: grid;
		/* minmax(0, …): lange Namen dürfen die Spalten nicht verbreitern. */
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: clamp(0.75rem, 1.5vw, 1.5rem);
		align-content: stretch;
	}

	.monitor-schuetze-chip {
		background: var(--monitor-chip-bg);
		border-radius: 0.75rem;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		min-width: 0;
		min-height: 0;
		padding: 0.5rem 1rem;
		font-size: clamp(2rem, 8vh, 6.5rem);
		font-weight: 700;
		text-align: center;
		/* Kein overflow:hidden — sonst würden in engen Kacheln Unterlängen (g, y) angeschnitten. */
		white-space: nowrap;
	}

	/* `--vor`/`--nach` setzt `namePassen`, wenn eine Zeile nicht passt. */
	.monitor-vorname,
	.monitor-nachname {
		flex-shrink: 0;
		line-height: 1.1;
	}

	.monitor-vorname {
		font-size: calc(0.6em * var(--vor, 1)); /* 0.6 = VORNAME_ANTEIL */
		font-weight: 500;
	}

	.monitor-nachname {
		font-size: calc(1em * var(--nach, 1));
	}

	.monitor-schuetze-platzhalter {
		background: var(--monitor-slot-bg);
	}

	.monitor-satz-row {
		flex: 1;
		display: flex;
		align-items: stretch;
		justify-content: space-between;
		gap: clamp(1rem, 2.5vw, 2.5rem);
		min-width: 0;
		/* Klassischer Flexbox-Fallstrick: ohne min-height:0 darf der Inhalt (aspect-ratio-
		   Pfeile in .monitor-arrows) die Zeile über ihren fairen Anteil hinaus aufblähen,
		   statt sich der zugewiesenen Höhe unterzuordnen — Ursache für den Größen-Bug. */
		min-height: 0;
	}

	.monitor-arrows {
		flex: 1;
		display: flex;
		align-items: center;
		gap: 14px; /* muss zu ARROW_GAP_PX im Script passen (Platzberechnung) */
		/* NIE umbrechen — bis zu 6 Pfeile pro Satz müssen immer in eine Zeile passen, auch
		   bei 720p/FullHD. Die Größe pro Pfeil wird deshalb in JS aus der gemessenen Breite
		   berechnet statt über CSS zu schrumpfen (siehe arrowSizePx im Script). */
		flex-wrap: nowrap;
		min-width: 0;
	}

	.monitor-arrow {
		display: flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		border-radius: 0.6rem;
		font-weight: 800;
		line-height: 1;
	}

	.monitor-boxes {
		display: flex;
		gap: clamp(0.6rem, 1.2vw, 1.1rem);
		flex-shrink: 0;
		align-self: stretch;
	}

	.monitor-box {
		display: flex;
		align-items: center;
		justify-content: center;
		min-width: clamp(6rem, 17vw, 15rem);
		border-radius: 0.6rem;
		font-weight: 800;
		font-size: clamp(3.5rem, 27vh, 15rem);
		padding: 0 1rem;
		line-height: 1;
		position: relative;
	}

	.monitor-box-platzhalter {
		visibility: hidden;
	}

	.monitor-box-zahl {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		overflow: hidden;
		font-size: var(--zahl, 1em);
		/* Ziffern sitzen in der Zeile unterhalb der Mitte — ohne Ausgleich stoßen sie unten an. */
		padding-bottom: 0.06em;
		box-sizing: border-box;
	}

	.monitor-box-neutral {
		background: var(--monitor-elevated);
		color: var(--monitor-elevated-fg);
	}

	.monitor-box-punkte {
		background: var(--monitor-points-bg);
		color: var(--monitor-points-fg);
	}

	/* Führend/Rückstand bleiben in beiden Themes gleich — Ampelfarben lesen auf hell wie dunkel. */
	.punkte-fuehrend {
		background: #2f9e4f;
		color: #fff;
	}

	.punkte-rueckstand {
		background: #c8304a;
		color: #fff;
	}

	/* Gleichstand im setScores-Vergleich (ZWISCHEN_SAETZEN) — neutrales Grau statt der
	   Elevated-Farbe, damit "gleich" optisch klar von "noch kein Vergleich möglich"
	   unterscheidbar bleibt. */
	.punkte-gleich {
		background: var(--monitor-compare-equal-bg);
		color: var(--monitor-compare-equal-fg);
	}

	/* Vom Spotter als unsicher markierter Pfeil: blauer Ring mit Abstand (outline-offset), damit
	   er auch auf den blauen 5-6er-Feldern und in beiden Themes erkennbar bleibt. Ring +
	   Abstand müssen in den Pfeilabstand (ARROW_GAP_PX) passen. */
	.monitor-arrow-unsicher {
		outline: 4px solid #2f8cff;
		outline-offset: 2px;
	}

	/* Übersichts-Display: alle Matches müssen auf EINEN Bildschirm. Die Größen richten sich
	   deshalb nach `--blk` — der Höhe, die ein Teamblock tatsächlich bekommt (gemessen und von
	   DisplayOverview gesetzt: Containerhöhe / Anzahl Blöcke). So passt jede Matchzahl, ohne
	   Überlauf; die Pfeilgröße folgt wie im Match-Display der gemessenen Zeilenhöhe. */
	.monitor-block.compact {
		--b: var(--blk, 4rem);
		padding: calc(var(--b) * 0.04) clamp(0.5rem, 1vw, 1rem);
		gap: calc(var(--b) * 0.05);
		overflow: hidden;
	}
	.compact .monitor-header {
		gap: calc(var(--b) * 0.12);
	}
	.compact .monitor-badge {
		width: calc(var(--b) * 0.34);
		height: calc(var(--b) * 0.34);
		font-size: calc(var(--b) * 0.22);
		border-radius: calc(var(--b) * 0.05);
	}
	/* Zweiter Wert in `min()`: Spaltenbreite des Übersichts-Displays, siehe `DisplayOverview`. */
	.compact .monitor-team-name {
		font-size: min(calc(var(--b) * 0.3), 4.4cqw);
		line-height: 1.1;
	}
	.compact .monitor-schuetzen-grid {
		gap: calc(var(--b) * 0.1);
	}
	.compact .monitor-schuetze-chip {
		font-size: calc(var(--b) * 0.28);
		padding: 0 calc(var(--b) * 0.12);
		border-radius: calc(var(--b) * 0.08);
	}
	.compact .monitor-box {
		min-width: min(calc(var(--b) * 1.1), 14cqw);
		font-size: min(calc(var(--b) * 0.55), 10cqw);
		padding: 0 min(calc(var(--b) * 0.1), 1cqw);
		border-radius: calc(var(--b) * 0.07);
	}
	.compact .monitor-boxes {
		gap: calc(var(--b) * 0.1);
	}
	.compact .monitor-satz-row {
		gap: calc(var(--b) * 0.2);
	}
	.compact .monitor-arrow {
		border-radius: calc(var(--b) * 0.06);
	}

	.monitor-arrow-leer {
		background: var(--monitor-slot-bg);
	}

	.ring-leer {
		color: var(--monitor-ring-empty-fg);
		background: var(--monitor-ring-empty-bg);
	}
	/* Klassische Zielscheiben-Farben (gelb/rot/blau/schwarz/weiß/grün-Fehler) — bewusst in beiden
	   Themes identisch, das sind Ring-Farben, keine UI-Farben. Schwarz UND Weiß bekommen immer
	   einen Rand: Schwarz braucht ihn auf dunklem Grund, Weiß auf hellem — beide Fälle decken. */
	.ring-gruen {
		background: #198754;
		color: #fff;
	}
	.ring-gelb {
		background: #ffc107;
		color: #000;
	}
	.ring-rot {
		background: #dc3545;
		color: #fff;
	}
	.ring-blau {
		background: #0d6efd;
		color: #fff;
	}
	.ring-schwarz {
		background: #212529;
		color: #fff;
		border: 1px solid var(--monitor-border);
	}
	.ring-weiss {
		background: #fff;
		color: #000;
		border: 1px solid var(--monitor-border);
	}

	/* ── Animationen (Issue #27) ──
	   Klassen werden per Action gesetzt (nicht im Template), deshalb :global() — sonst würde
	   Svelte die Selektoren als ungenutzt entfernen. Nur transform/opacity, damit das Layout
	   (JS-Größenberechnung der Pfeile) unberührt bleibt. */
	.monitor-arrow:global(.monitor-arrow-neu) {
		animation: monitor-pfeil-einrasten 400ms cubic-bezier(0.2, 0.8, 0.3, 1) backwards;
	}

	@keyframes -global-monitor-pfeil-einrasten {
		0% {
			opacity: 0;
			transform: scale(1.35);
		}
		70% {
			opacity: 1;
			transform: scale(0.95);
		}
		100% {
			opacity: 1;
			transform: scale(1);
		}
	}

	.monitor-box:global(.monitor-puls) {
		animation: monitor-puls 300ms ease-out;
	}

	@keyframes -global-monitor-puls {
		0% {
			transform: scale(1);
		}
		40% {
			transform: scale(1.08);
		}
		100% {
			transform: scale(1);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.monitor-arrow:global(.monitor-arrow-neu),
		.monitor-box:global(.monitor-puls) {
			animation: none;
		}
	}
</style>
