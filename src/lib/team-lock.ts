/**
 * Pin/Sperre der Team-Ansicht (#53): Der QR hängt an der Scheibe, die Seite merkt sich aber, für
 * welche Mannschaft sie geöffnet wurde. Erscheint auf der Scheibe eine andere Mannschaft, darf
 * die Seite deren Daten weder anzeigen noch ändern lassen; nach Matchende ist ebenfalls Schluss.
 */
export type TeamLockDecision = 'ok' | 'TEAM_CHANGED' | 'MATCH_COMPLETE';

/**
 * `pinned` = Mannschaft des ersten Ladens (`null` = noch nicht gepinnt), `incoming` = `teamName`
 * der neuen Serverantwort. Ein Teamwechsel hat Vorrang vor Matchende, damit die Daten einer
 * fremden Mannschaft nie als „eigenes Match beendet" durchgehen.
 */
export function teamLockDecision(
	pinned: string | null,
	incoming: string | null,
	matchComplete: boolean
): TeamLockDecision {
	if (pinned !== null && incoming !== pinned) return 'TEAM_CHANGED';
	if (matchComplete) return 'MATCH_COMPLETE';
	return 'ok';
}
