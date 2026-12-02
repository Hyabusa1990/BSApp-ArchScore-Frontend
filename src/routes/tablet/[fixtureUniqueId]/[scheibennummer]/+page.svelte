<script lang="ts">
	import { binocularApi, decodeShot, encodeShot, type BinocularMatch } from '$lib/api/binocular';
	import { APIError } from '$lib/api/client';
	import { normalizeCertainty, uncertainIndexes } from '$lib/shots';

	import { _ } from 'svelte-i18n';
	import { Alert, Spinner } from '@sveltestrap/sveltestrap';
	import QrScanModal from '$lib/components/QrScanModal.svelte';
	import ConnectivityBanner from '$lib/components/ConnectivityBanner.svelte';
	import { connectivity } from '$lib/stores/connectivity.svelte';

	// Noch keine Runde gestartet (409 ROUND_NOT_STARTED, seit Backend `e5cef653`) oder keine Scheibe
	// in der aktuellen Runde (404) — beides: warten auf Freigabe.
	function isWaiting(err: unknown): boolean {
		return (
			err instanceof APIError &&
			(err.status === 404 ||
				(err.status === 409 && (err.data as { code?: string })?.code === 'ROUND_NOT_STARTED'))
		);
	}

	let { data } = $props<{ data: { fixtureUniqueId: string; scheibennummer: number } }>();
	// Lokal weiterhin `token` genannt (matcht `binocularApi`s Parameternamen, siehe binocular.ts)
	// — der Routen-Parameter selbst heißt seit Issue #22 `fixtureUniqueId`, weil es das jetzt
	// auch tatsächlich ist: kein eigenes Pairing-Token mehr, das QR kodiert direkt die
	// `fixtureUniqueId` der Veranstaltung.
	const token = $derived(data.fixtureUniqueId);
	const scheibennummer = $derived(data.scheibennummer);

	type ViewState = 'LOADING' | 'ERROR' | 'WARTET' | 'READY' | 'EXPIRED';

	let view = $state<ViewState>('LOADING');
	let loadError = $state<string | null>(null);
	let matchData = $state<BinocularMatch | null>(null);
	let actionError = $state<string | null>(null);
	let sending = $state(false);
	// Issue #19: eingebauter QR-Scanner, sowohl über den permanenten Trigger-Button als auch
	// automatisch bei abgelaufenem Token (HTTP 440) geöffnet.
	let qrModalOpen = $state(false);

	// ── Satz-Anzeige (alle 6 Pfeile des aktuellen Satzes) ───────────────────────
	// Welcher Satz gerade läuft, entscheidet allein die Turnierleitung über die
	// Match-Freigabe (roundNo, #10) — das Backend leitet den Satz-Fortschritt aus
	// den Spotter-Confirms ab. Der Client kennt daher keine Satznummer/Navigation
	// mehr, sondern zeigt nur noch matchData.shots des aktuell laufenden Satzes.
	let arrows = $state<(number | null)[]>(emptyArrows());
	let satzSaving = $state(false);
	// Nach erfolgreichem Bestätigen: Satznummer, auf deren Wechsel gewartet wird. Solange gesetzt,
	// deckt ein Ladefenster die Seite ab, damit der Tap nicht wie "nicht angekommen" wirkt.
	let wartetAufSatz = $state<number | null>(null);
	// Ohne Wechsel (z. B. weil erst die Turnierleitung freigeben muss) nach dieser Zeit
	// aufgeben und den normalen "Bestätigt — warte"-Hinweis zeigen.
	const NAECHSTER_SATZ_TIMEOUT_MS = 15000;
	let zeigeNiedrigeWerte = $state(false);
	// Index (0-5) eines bereits erfassten Pfeils, der gerade korrigiert wird —
	// null = normaler Modus (Tap füllt den nächsten freien Pfeil).
	let korrekturIndex = $state<number | null>(null);

	function emptyArrows(): (number | null)[] {
		return [null, null, null, null, null, null];
	}

	function arrowsFromShots(shots: string | null): (number | null)[] {
		const chars = (shots ?? '').split('');
		return Array.from({ length: 6 }, (_, i) => (i < chars.length ? decodeShot(chars[i]) : null));
	}

	const gefuellteAnzahl = $derived(arrows.filter((v) => v !== null).length);
	// Unsicher markierte Pfeile (Index in `arrows`), vom Server — `*` = unsicher.
	const unsichere = $derived(
		new Set(uncertainIndexes(normalizeCertainty(matchData?.certainty, matchData?.shots)))
	);
	// Der gerade zur Korrektur gewählte Pfeil ist als unsicher markiert.
	const gewaehlterUnsicher = $derived(korrekturIndex !== null && unsichere.has(korrekturIndex));
	const aktivePosition = $derived(Math.min(Math.floor(gefuellteAnzahl / 2), 2));
	// Alle 6 Pfeile erfasst, aber noch nicht bestätigt -> Bestätigen-Button zeigen.
	const confirming = $derived(
		matchData !== null &&
			!matchData.isConfirmed &&
			!matchData.matchComplete &&
			gefuellteAnzahl === 6
	);
	// Vom Spotter final bestätigt -> Eingabe gesperrt, bis die Turnierleitung den
	// nächsten Satz freigibt (erkennbar am nächsten Poll: leerer shots-Stand).
	// Ist das Match entschieden (matchComplete), bleibt die Eingabe unabhängig von
	// isConfirmed gesperrt.
	const matchComplete = $derived(matchData?.matchComplete === true);
	const locked = $derived(matchData?.isConfirmed === true || matchComplete);

	function uebernehmeMatchDaten(md: BinocularMatch) {
		matchData = md;
		arrows = arrowsFromShots(md.shots);
		korrekturIndex = null;
		actionError = null;
	}

	// ── Laden ─────────────────────────────────────────────────────────────────
	// 401 (unbekannter/ungültiger Token) ist ein echter Fehler. 404 (bekannter Token,
	// aber kein aktives Match auf dieser Scheibe) ist ein normaler, erwartbarer
	// Zwischenzustand ("warte auf Freigabe") — siehe #4's saubere Statuscode-Trennung.

	$effect(() => {
		let active = true;
		(async () => {
			try {
				const md = await binocularApi.getScheibe(token, scheibennummer);
				if (!active) return;
				uebernehmeMatchDaten(md);
				view = 'READY';
			} catch (err) {
				if (!active) return;
				if (isWaiting(err)) {
					view = 'WARTET';
				} else if (err instanceof APIError && err.status === 440) {
					view = 'EXPIRED';
				} else {
					loadError = $_('binocular.load_error');
					view = 'ERROR';
				}
			}
		})();
		return () => {
			active = false;
		};
	});

	// ── Polling ──────────────────────────────────────────────────────────────
	// In READY mit UNVERÄNDERTEM Match und ohne laufende Aktion (!sending): Server-Stand
	// direkt übernehmen — das ist jetzt immer die Wahrheit (keine lokale Satz-Buchführung
	// mehr zu schützen). Genau darüber erkennt die UI auch die Freigabe des nächsten Satzes
	// durch die Turnierleitung: shots wird leer, isConfirmed fällt zurück auf false.
	// Während einer laufenden Aktion (sending) wird nicht synchronisiert, um ein
	// optimistisches Tap-Update nicht mit einer zwischenzeitlich veralteten Poll-Antwort zu
	// überschreiben. In WARTET oder bei geändertem teamName (andere Begegnung jetzt auf
	// derselben Scheibe — einzig verfügbares echtes Signal dafür, seit `GetTargetResponse` kein
	// eigenes Match-Kennzeichen mehr hat, siehe `$lib/api/binocular.ts`): vollständig neu
	// übernehmen.
	$effect(() => {
		if (view !== 'READY' && view !== 'WARTET') return;
		const interval = setInterval(async () => {
			try {
				const md = await binocularApi.getScheibe(token, scheibennummer);
				// Server hat geantwortet -> Verbindung steht, unabhängig davon, ob sich der
				// Match-Stand geändert hat (Issue #20).
				connectivity.reportSuccess();
				if (view === 'WARTET' || matchData?.teamName !== md.teamName) {
					uebernehmeMatchDaten(md);
					view = 'READY';
				} else if (!sending) {
					matchData = md;
					arrows = arrowsFromShots(md.shots);
				}
			} catch (err) {
				if (isWaiting(err)) {
					// Bekannter, erwartbarer Zwischenstand ("warte auf Freigabe") — der Server ist
					// erreichbar, das zählt für #20 als Erfolg, nicht als Verbindungsproblem.
					connectivity.reportSuccess();
					matchData = null;
					view = 'WARTET';
				} else if (err instanceof APIError && err.status === 401) {
					loadError = $_('binocular.load_error');
					view = 'ERROR';
				} else if (err instanceof APIError && err.status === 440) {
					matchData = null;
					view = 'EXPIRED';
				} else {
					// Netzwerkfehler — nächste Runde versuchen, aber #20s Banner nach 3x in Folge.
					connectivity.reportFailure();
				}
			}
		}, 3000);
		return () => clearInterval(interval);
	});

	// Ladefenster nach dem Bestätigen: schneller pollen (1 s) und beenden, sobald der nächste Satz
	// da ist (neue Satznummer, Match komplett oder wieder entsperrt) oder die Wartezeit um ist.
	$effect(() => {
		if (wartetAufSatz === null) return;
		const vorherig = wartetAufSatz;
		const timeout = setTimeout(() => (wartetAufSatz = null), NAECHSTER_SATZ_TIMEOUT_MS);
		const interval = setInterval(async () => {
			try {
				const md = await binocularApi.getScheibe(token, scheibennummer);
				connectivity.reportSuccess();
				matchData = md;
				arrows = arrowsFromShots(md.shots);
				if (md.currentSetNo !== vorherig || md.matchComplete || !md.isConfirmed) {
					wartetAufSatz = null;
				}
			} catch {
				connectivity.reportFailure();
			}
		}, 1000);
		return () => {
			clearTimeout(timeout);
			clearInterval(interval);
		};
	});

	// ── Keypad ────────────────────────────────────────────────────────────────
	// 10-6 + M sind die häufigsten Werte bei der Fernglas-Erfassung und bleiben
	// groß und permanent sichtbar. 5-1 sind selten und stehen hinter einem
	// Ein-/Ausblenden-Button, damit die Haupttasten mehr Platz bekommen.

	const primaryKeys = [
		[10, 9, 8],
		[7, 6, 'M']
	] as const;
	const secondaryKeys = [5, 4, 3, 2, 1] as const;

	function keypadColor(key: number | string): string {
		if (key === 'M') return 'btn-success';
		const n = key as number;
		if (n >= 9) return 'btn-warning';
		if (n >= 7) return 'btn-danger';
		if (n >= 5) return 'btn-primary';
		if (n >= 3) return 'btn-dark';
		return 'btn-light border-secondary';
	}

	function pfeilColorClass(val: number | null): string {
		if (val === null) return 'pfeil-leer';
		if (val === 0) return 'pfeil-gruen';
		if (val >= 9) return 'pfeil-gelb';
		if (val >= 7) return 'pfeil-rot';
		if (val >= 5) return 'pfeil-blau';
		if (val >= 3) return 'pfeil-schwarz';
		return 'pfeil-weiss';
	}

	function pfeilLabel(val: number | null): string {
		if (val === null) return '–';
		return val === 0 ? 'M' : String(val);
	}

	function onKeypadTap(key: number | string) {
		const ringzahl = key === 'M' ? 0 : (key as number);
		if (korrekturIndex !== null) {
			applyCorrection(korrekturIndex, ringzahl);
		} else {
			handleKey(ringzahl);
		}
	}

	async function handleKey(ringzahl: number) {
		if (sending || locked) return;
		const n = gefuellteAnzahl;
		if (n >= 6) return;

		// Optimistisch sofort anzeigen — der Spotter tippt im Takt, ohne auf das
		// Netzwerk zu warten (postPfeil macht seit #9 intern einen GET+PUT-Roundtrip).
		const updated = [...arrows];
		updated[n] = ringzahl;
		arrows = updated;

		sending = true;
		actionError = null;
		try {
			matchData = await binocularApi.postPfeil(token, scheibennummer, ringzahl);
			arrows = arrowsFromShots(matchData.shots);
		} catch (err) {
			// Fehlgeschlagen — optimistische Anzeige zurücknehmen
			const reverted = [...arrows];
			reverted[n] = null;
			arrows = reverted;
			const detail = err instanceof APIError ? (err.data as { detail?: string })?.detail : null;
			actionError = detail ?? $_('binocular.pfeil_error');
		} finally {
			sending = false;
		}
	}

	function toggleKorrektur(index: number) {
		if (sending || locked || arrows[index] === null) return;
		korrekturIndex = korrekturIndex === index ? null : index;
	}

	// Korrigiert einen bereits erfassten Pfeil, auch wenn danach schon weitere Pfeile getippt
	// wurden: ersetzt den Wert und schreibt den kompletten Satz per PUT zurück.
	async function applyCorrection(index: number, ringzahl: number) {
		if (sending) return;

		// Neuer Stand komplett lokal berechnet und in einem Rutsch gesetzt: der korrigierte Pfeil
		// gilt danach als sicher, die Markierung der übrigen Pfeile bleibt erhalten.
		const updated = [...arrows];
		updated[index] = ringzahl;
		const gefuellt = updated.filter((v): v is number => v !== null);
		const shots = gefuellt.map(encodeShot).join('');
		const certainty = gefuellt
			.map((_, i) => (i !== index && unsichere.has(i) ? '*' : ' '))
			.join('');

		// Optimistisch sofort anzeigen
		arrows = updated;
		korrekturIndex = null;

		sending = true;
		actionError = null;
		try {
			const md = await binocularApi.putShots(token, scheibennummer, shots, certainty);
			matchData = md;
			arrows = arrowsFromShots(md.shots);
		} catch (err) {
			// Lokaler Stand nicht mehr zuverlässig — Server-Stand neu laden statt zu raten.
			try {
				const fresh = await binocularApi.getScheibe(token, scheibennummer);
				matchData = fresh;
				arrows = arrowsFromShots(fresh.shots);
			} catch {
				/* Fehleranzeige unten reicht, wenn auch das fehlschlägt */
			}
			const detail = err instanceof APIError ? (err.data as { detail?: string })?.detail : null;
			actionError = detail ?? $_('binocular.korrektur_error');
		} finally {
			sending = false;
		}
	}

	// Schaltet den gewählten Pfeil zwischen sicher und unsicher um.
	async function toggleUnsicher() {
		if (sending || locked || korrekturIndex === null) return;
		const index = korrekturIndex;
		sending = true;
		actionError = null;
		try {
			const md = await binocularApi.toggleUnsicher(token, scheibennummer, index);
			matchData = md;
			arrows = arrowsFromShots(md.shots);
			korrekturIndex = null;
		} catch (err) {
			const detail = err instanceof APIError ? (err.data as { detail?: string })?.detail : null;
			actionError = detail ?? $_('binocular.unsicher_error');
		} finally {
			sending = false;
		}
	}

	// Bestätigt den aktuellen Satz final ans Backend (PUT .../spotter/shots/confirm) —
	// danach sperrt matchData.isConfirmed die Eingabe, bis die Turnierleitung den
	// nächsten Satz freigibt (siehe Polling oben).
	async function bestaetigen() {
		if (satzSaving) return;
		satzSaving = true;
		actionError = null;
		try {
			const vorherigerSatz = matchData?.currentSetNo ?? null;
			matchData = await binocularApi.postBestaetigeSatz(token, scheibennummer);
			arrows = arrowsFromShots(matchData.shots);
			korrekturIndex = null;
			if (
				vorherigerSatz !== null &&
				matchData.currentSetNo === vorherigerSatz &&
				!matchData.matchComplete
			) {
				wartetAufSatz = vorherigerSatz;
			}
		} catch (err) {
			const detail = err instanceof APIError ? (err.data as { detail?: string })?.detail : null;
			actionError = detail ?? $_('binocular.satz_speichern_error');
		} finally {
			satzSaving = false;
		}
	}

	async function handleUndo() {
		if (sending || locked) return;
		korrekturIndex = null;
		sending = true;
		actionError = null;
		try {
			const md = await binocularApi.postUndo(token, scheibennummer);
			matchData = md;
			arrows = arrowsFromShots(md.shots);
		} catch (err) {
			const detail = err instanceof APIError ? (err.data as { detail?: string })?.detail : null;
			actionError = detail ?? $_('binocular.undo_error');
		} finally {
			sending = false;
		}
	}
</script>

<svelte:head>
	<title>{$_('binocular.page_title')}</title>
</svelte:head>

<!-- Permanenter QR-Scan-Trigger (Issue #19) — bewusst klein/dezent (Ausnahme vom
     ≥48px-Touch-Target-Prinzip aus FACHLICHKEIT.md), damit er nicht aus Versehen angetippt
     wird. Immer sichtbar, unabhängig vom view-Zustand. -->
<button
	type="button"
	class="qr-trigger-btn"
	aria-label={$_('qr_scan.title')}
	onclick={() => (qrModalOpen = true)}
>
	<i class="bi bi-qr-code-scan"></i>
</button>

<QrScanModal isOpen={qrModalOpen} onClose={() => (qrModalOpen = false)} />

<ConnectivityBanner variant="prominent" />

{#if view === 'LOADING'}
	<div class="d-flex justify-content-center align-items-center min-vh-100">
		<Spinner />
	</div>
{:else if view === 'ERROR'}
	<div class="p-3">
		<Alert color="danger">{loadError}</Alert>
	</div>
{:else if view === 'EXPIRED'}
	<div class="d-flex flex-column align-items-center justify-content-center min-vh-100 p-3">
		<Alert color="warning" class="text-center py-4 w-100 mb-0">
			<i class="bi bi-qr-code-scan fs-1 d-block mb-3"></i>
			<h5 class="fw-bold mb-2">{$_('binocular.expired_title')}</h5>
			<p class="mb-3 small">{$_('binocular.expired_hint')}</p>
			<button type="button" class="btn btn-warning" onclick={() => (qrModalOpen = true)}>
				{$_('binocular.expired_rescan_btn')}
			</button>
		</Alert>
	</div>
{:else if view === 'WARTET'}
	<div class="d-flex flex-column align-items-center justify-content-center min-vh-100 p-3">
		<span class="small text-muted mb-3"
			>{$_('binocular.lane_label', { values: { lane: scheibennummer } })}</span
		>
		<Alert color="warning" class="text-center py-4 w-100 mb-0">
			<i class="bi bi-hourglass-split fs-1 d-block mb-3"></i>
			<h5 class="fw-bold mb-2">{$_('binocular.waiting_title')}</h5>
			<p class="mb-0 small">{$_('binocular.waiting_release_hint')}</p>
		</Alert>
	</div>
{:else if view === 'READY' && matchData}
	<div class="binocular-page">
		{#if wartetAufSatz !== null}
			<div
				class="position-fixed top-0 start-0 w-100 h-100 d-flex flex-column align-items-center justify-content-center bg-white bg-opacity-75"
				style="z-index: 2000;"
				role="status"
				aria-live="polite"
			>
				<Spinner color="primary" style="width: 4rem; height: 4rem;" />
				<div class="fw-bold fs-5 mt-3">{$_('binocular.next_set_loading')}</div>
			</div>
		{/if}
		<div class="binocular-header border-bottom px-3 py-2">
			<span class="small text-muted"
				>{$_('binocular.lane_label', { values: { lane: scheibennummer } })}</span
			>
			<div class="fw-bold text-truncate">{matchData.teamName}</div>
		</div>

		<div class="binocular-content d-flex flex-column align-items-center justify-content-center">
			<!-- Satzweise Anzeige: alle 6 Pfeile des aktuellen Satzes. Bereits erfasste Pfeile
			     sind antippbar, um sie nachträglich zu korrigieren (solange nicht
			     bestätigt/gesperrt). `locked` deckt sowohl "nächster Satz noch nicht freigegeben"
			     als auch "Match komplett entschieden" ab; `matchComplete` unterscheidet nur den
			     Hinweistext. -->
			<div class="satz-grid">
				{#each [0, 1, 2] as posIdx (posIdx)}
					<div
						class="passe-row {posIdx === aktivePosition &&
						!confirming &&
						!locked &&
						korrekturIndex === null
							? 'passe-aktiv'
							: ''}"
					>
						{#each [posIdx * 2, posIdx * 2 + 1] as idx (idx)}
							<button
								type="button"
								class="pfeil-feld {pfeilColorClass(arrows[idx])} {korrekturIndex === idx
									? 'pfeil-korrektur'
									: ''} {arrows[idx] !== null && unsichere.has(idx) ? 'pfeil-unsicher' : ''}"
								disabled={arrows[idx] === null || sending || locked}
								onclick={() => toggleKorrektur(idx)}
							>
								{pfeilLabel(arrows[idx])}
							</button>
						{/each}
					</div>
				{/each}
			</div>

			{#if korrekturIndex !== null}
				<Alert color="info" class="text-center mt-3 mb-0 w-100 py-2">
					{$_('binocular.korrektur_hint', { values: { n: korrekturIndex + 1 } })}
					<button
						type="button"
						class="btn btn-sm btn-link p-0 ms-2"
						onclick={() => (korrekturIndex = null)}
					>
						{$_('binocular.korrektur_cancel')}
					</button>
					<button
						type="button"
						class="btn w-100 mt-2 unsicher-btn {gewaehlterUnsicher
							? 'btn-primary'
							: 'btn-outline-primary'}"
						disabled={sending}
						aria-pressed={gewaehlterUnsicher}
						onclick={toggleUnsicher}
					>
						{gewaehlterUnsicher
							? $_('binocular.unsicher_btn_on')
							: $_('binocular.unsicher_btn_off')}
					</button>
				</Alert>
			{:else if confirming}
				<Alert color="success" class="text-center mt-3 mb-0 w-100">
					<div class="fw-bold mb-2">{$_('binocular.confirm_title')}</div>
					<button
						class="btn btn-success w-100 py-2 fw-bold"
						disabled={satzSaving}
						onclick={bestaetigen}
					>
						{#if satzSaving}
							<Spinner size="sm" class="me-2" />
						{/if}
						{$_('binocular.confirm_btn')}
					</button>
				</Alert>
			{:else if locked}
				<Alert color="info" class="text-center mt-3 mb-0 w-100 py-3">
					<i class="bi bi-check2-circle fs-2 d-block mb-2"></i>
					{matchComplete ? $_('binocular.match_complete') : $_('binocular.confirmed_waiting')}
				</Alert>
			{/if}
		</div>

		{#if actionError}
			<div class="px-3">
				<Alert color="danger" class="py-2 mb-2">{actionError}</Alert>
			</div>
		{/if}

		{#if !locked}
			<div class="binocular-keypad border-top bg-white p-2">
				{#if korrekturIndex !== null || !confirming}
					<div class="row g-2 mb-2">
						{#each primaryKeys as row, rowIdx (rowIdx)}
							{#each row as key (key)}
								<div class="col-4">
									<button
										class="btn w-100 keypad-btn-primary {keypadColor(key)}"
										disabled={sending}
										onclick={() => onKeypadTap(key)}
									>
										{key}
									</button>
								</div>
							{/each}
						{/each}
					</div>

					<button
						class="btn btn-outline-secondary w-100 mb-2 toggle-btn"
						onclick={() => (zeigeNiedrigeWerte = !zeigeNiedrigeWerte)}
					>
						{zeigeNiedrigeWerte ? $_('binocular.toggle_hide_low') : $_('binocular.toggle_show_low')}
					</button>

					{#if zeigeNiedrigeWerte}
						<div class="row g-2 mb-2">
							{#each secondaryKeys as key (key)}
								<div class="col">
									<button
										class="btn w-100 keypad-btn-secondary {keypadColor(key)}"
										disabled={sending}
										onclick={() => onKeypadTap(key)}
									>
										{key}
									</button>
								</div>
							{/each}
						</div>
					{/if}
				{/if}

				<button
					class="btn btn-outline-danger w-100 undo-btn"
					disabled={sending}
					onclick={handleUndo}
				>
					{$_('binocular.undo_btn')}
				</button>
			</div>
		{/if}
	</div>
{/if}

<style>
	/* Bewusst klein (28px) und niedrigkontrastig statt des sonst geltenden ≥48px-Touch-Target-
	   Prinzips (FACHLICHKEIT.md) — hier ist "schwer versehentlich zu treffen" das Ziel, nicht
	   Treffsicherheit (Issue #19). */
	.qr-trigger-btn {
		position: fixed;
		top: 0.5rem;
		right: 0.5rem;
		z-index: 1050;
		width: 28px;
		height: 28px;
		padding: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		border: none;
		border-radius: 50%;
		background: rgba(0, 0, 0, 0.06);
		color: rgba(0, 0, 0, 0.35);
		font-size: 0.9rem;
	}

	.binocular-page {
		display: flex;
		flex-direction: column;
		height: 100dvh;
		overflow: hidden;
	}

	.binocular-header {
		flex-shrink: 0;
	}
	.binocular-content {
		flex: 1;
		overflow-y: auto;
		padding: 1rem;
	}
	.binocular-keypad {
		flex-shrink: 0;
	}

	.keypad-btn-primary {
		min-height: 84px;
		font-size: 1.85rem;
		font-weight: 700;
	}

	.keypad-btn-secondary {
		min-height: 48px;
		font-size: 1.1rem;
		font-weight: 700;
	}

	.toggle-btn {
		min-height: 44px;
		font-size: 0.9rem;
	}

	.undo-btn {
		min-height: 56px;
		font-size: 1.1rem;
		font-weight: 700;
	}

	/* ── Satzweise Pfeilanzeige ──
	   Alle 6 Pfeile in einer Zeile, nach Schütze gruppiert (2|2|2): innerhalb einer Gruppe
	   kleiner, zwischen den Gruppen großer Abstand. Bewusste Abweichung vom Referenzprojekt
	   (dort 3 Zeilen à 2 Pfeile) — auf Wunsch des Auftraggebers nach Issue #25 auch fürs
	   Tablet übernommen, nicht nur fürs Smartphone. */
	.satz-grid {
		display: flex;
		flex-direction: row;
		justify-content: center;
		gap: 1.5rem;
	}

	.passe-row {
		display: flex;
		gap: 0.5rem;
		justify-content: center;
		border-radius: 0.75rem;
		padding: 0.25rem;
	}

	.passe-aktiv {
		outline: 3px solid #0d6efd;
		outline-offset: 2px;
	}

	.pfeil-feld {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 4.5rem;
		height: 4.5rem;
		border: 2px solid #dee2e6;
		border-radius: 0.6rem;
		font-weight: 800;
		font-size: 1.75rem;
		padding: 0;
		/* Button-Reset — sieht weiterhin wie ein Anzeigefeld aus, ist aber antippbar */
		cursor: pointer;
	}

	.pfeil-feld:disabled {
		cursor: default;
	}

	/* .pfeil-feld:focus-Variante nötig, da Bootstrap button:focus:not(:focus-visible) {
	   outline: 0; } bei Touch/Maus-Klick höhere Spezifität hat als eine einzelne Klasse
	   und die Markierung sonst sofort beim Antippen wieder verschwinden lässt. */
	.pfeil-korrektur,
	.pfeil-feld.pfeil-korrektur:focus {
		outline: 3px solid #fd7e14;
		outline-offset: 2px;
	}

	/* Unsicherer Pfeil (vom Spotter markiert): blauer Ring mit weißem Abstand, damit er auch auf
	   den blauen Pfeilfeldern (5-6) erkennbar bleibt. Wie auf dem Display (Issue #56). */
	.pfeil-unsicher {
		box-shadow:
			0 0 0 3px #fff,
			0 0 0 6px #0d6efd;
	}

	.unsicher-btn {
		min-height: 48px;
		font-weight: 700;
	}

	.pfeil-leer {
		color: #adb5bd;
		background: #f8f9fa;
	}
	.pfeil-gruen {
		background: #198754;
		color: #fff;
	}
	.pfeil-gelb {
		background: #ffc107;
		color: #000;
	}
	.pfeil-rot {
		background: #dc3545;
		color: #fff;
	}
	.pfeil-blau {
		background: #0d6efd;
		color: #fff;
	}
	.pfeil-schwarz {
		background: #212529;
		color: #fff;
	}
	.pfeil-weiss {
		background: #fff;
		color: #000;
		border-color: #212529;
	}

	/* ── Smartphone im Hochformat (Issue #25) ──
	   Nur unterhalb des Bootstrap-`sm`-Breakpoints — ab 576 px (jedes Tablet, hoch und quer)
	   greift ausschließlich das Tablet-Layout oben, dieser Block ändert dort nichts. Engpass
	   auf dem Handy ist Höhe und Breite: kleinere Pfeilfelder, flachere Tasten. Touch-Targets
	   bleiben ≥ 44 px (außer dem bewusst kleinen QR-Trigger, Issue #19). */
	@media (max-width: 575.98px) {
		.binocular-header {
			/* Platz für den fixen QR-Trigger (28 px + Abstand) rechts oben */
			padding-right: 2.75rem !important;
			padding-top: 0.35rem !important;
			padding-bottom: 0.35rem !important;
			line-height: 1.25;
		}

		.binocular-content {
			/* Genug Rand, damit die Outlines (aktiver Schütze/Korrektur, je 3 px + 2 px Offset)
			   nicht vom overflow abgeschnitten werden. */
			padding: 0.6rem 0.5rem;
		}

		.satz-grid {
			gap: 0.7rem;
		}

		.passe-row {
			gap: 0.25rem;
			padding: 0.15rem;
			border-radius: 0.6rem;
		}

		.pfeil-feld {
			width: clamp(44px, 13vw, 3.25rem);
			height: clamp(44px, 13vw, 3.25rem);
			font-size: clamp(1.2rem, 6vw, 1.6rem);
			border-radius: 0.5rem;
		}

		.binocular-content :global(.alert) {
			margin-top: 0.6rem !important;
			padding: 0.5rem 0.75rem !important;
		}

		.binocular-content :global(.alert .fs-2) {
			font-size: 1.5rem !important;
			margin-bottom: 0.25rem !important;
		}

		.binocular-content :global(.alert .btn) {
			min-height: 44px;
		}

		.binocular-content :global(.alert .btn-link) {
			display: inline-flex;
			align-items: center;
		}

		.binocular-keypad {
			padding: 0.4rem !important;
		}

		.binocular-keypad :global(.row) {
			--bs-gutter-x: 0.4rem;
			--bs-gutter-y: 0.4rem;
			margin-bottom: 0.4rem !important;
		}

		.keypad-btn-primary {
			min-height: 64px;
			font-size: 1.6rem;
		}

		.keypad-btn-secondary {
			min-height: 48px;
		}

		.toggle-btn {
			margin-bottom: 0.4rem !important;
		}

		.undo-btn {
			min-height: 48px;
			font-size: 1rem;
		}
	}
</style>
