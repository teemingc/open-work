const MISS = Array.from({ length: 6 }, (_, index) => `var(--heat-miss-${index + 1})`);

/**
 * The colours a heatmap square's fill takes, all between green and red. Green is kept for a working
 * day on its target, so a day only just off it is not read as one that met it. A day off its
 * target, short of it or over it alike, runs from lime through yellow, amber and orange to red with
 * nothing logged or twice the target. A weekend or holiday worked starts at orange and is red at a
 * full day's target. They are the same in both themes, and all take the one dark ink.
 */
export const HEAT = { target: 'var(--heat-target)', miss: MISS, off: MISS.slice(-2) };

interface Day {
	hours: number;
	hoursPerDay: number;
	workday: boolean;
}

/** Whether a working day's hours are exactly its target, which earns it a star. */
export function onTarget({ hours, hoursPerDay, workday }: Day) {
	return workday && hoursPerDay > 0 && hours === hoursPerDay;
}

/**
 * A day's fill: green on its target, and otherwise the two colours its hours fall between, mixed by
 * how far they are from one to the other, so every half hour shifts the shade and no two days share
 * a band.
 */
export function heatShade({ hours, hoursPerDay, workday }: Day) {
	if (onTarget({ hours, hoursPerDay, workday })) return HEAT.target;
	const stops = workday ? HEAT.miss : HEAT.off;
	const part = workday ? Math.abs(hours - hoursPerDay) : hours;
	const at = (hoursPerDay > 0 ? Math.min(1, part / hoursPerDay) : 0) * (stops.length - 1);
	const from = Math.min(Math.floor(at), stops.length - 2);
	const share = Math.round((at - from) * 100);
	return `color-mix(in oklch, ${stops[from + 1]} ${share}%, ${stops[from]})`;
}
