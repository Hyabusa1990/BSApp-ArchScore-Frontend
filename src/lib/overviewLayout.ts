/**
 * Aufteilung des Übersichts-Displays zwischen Tabelle und Matches (Issue #60), 1:1 das
 * Fawkes-Schema `OverviewLayout`. Der erste Teil ist die Tabelle: `TwoToOne` = Tabelle 2/3.
 */
export type OverviewLayout = 'TwoToOne' | 'OneToOne' | 'OneToTwo';

export const OVERVIEW_PARTS: Record<OverviewLayout, { table: number; matches: number }> = {
	TwoToOne: { table: 2, matches: 1 },
	OneToOne: { table: 1, matches: 1 },
	OneToTwo: { table: 1, matches: 2 }
};

/** Backend-Default; gilt auch, wenn ein älteres Backend das Feld nicht liefert. */
export const DEFAULT_OVERVIEW_LAYOUT: OverviewLayout = 'TwoToOne';
