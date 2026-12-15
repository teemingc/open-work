import { formatHours } from './format';
import type { DayKind } from './worklog';

const MISS = Array.from({ length: 9 }, (_, index) => `var(--heat-miss-${index + 1})`);

/**
 * The colours a heatmap square's fill takes, all between green and red. Green is kept for a working
 * day on its target, so a day only just off it is not read as one that met it. A day off its
 * target, short of it or over it alike, runs through the hues from lime to red with nothing logged
 * or twice the target. A weekend or holiday worked starts at orange and is red at a full day's
 * target. They are the same in both themes, and all take the one dark ink.
 */
export const HEAT = { target: 'var(--heat-target)', miss: MISS, off: MISS.slice(-3) };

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
 * how far they are from one to the other, so every quarter hour has a shade of its own. A working
 * day's distance from its target is spread by its square root, which gives the hours near the
 * target, where most days fall, half of the colours: an hour off an 8 hour target is already a
 * third of the way to red, and two hours off is half way.
 */
export function heatShade({ hours, hoursPerDay, workday }: Day) {
	if (onTarget({ hours, hoursPerDay, workday })) return HEAT.target;
	const stops = workday ? HEAT.miss : HEAT.off;
	const part =
		hoursPerDay > 0
			? Math.min(1, (workday ? Math.abs(hours - hoursPerDay) : hours) / hoursPerDay)
			: 0;
	const at = (workday ? Math.sqrt(part) : part) * (stops.length - 1);
	const from = Math.min(Math.floor(at), stops.length - 2);
	const share = Math.round((at - from) * 100);
	return `color-mix(in oklch, ${stops[from + 1]} ${share}%, ${stops[from]})`;
}

/**
 * What a square stands for in words, with why it has its colour: how far a working day's hours are
 * from its target, or that the hours fell on a day off. `hours` is null on a day that expected none
 * and has none, and on one still to come.
 */
export function dayStatus({
	hours,
	hoursPerDay,
	kind,
	name
}: {
	hours: number | null;
	hoursPerDay: number;
	kind: DayKind;
	name?: string;
}) {
	if (hours) {
		if (kind !== 'work') {
			return `${formatHours(hours)} h on ${kind === 'weekend' ? 'a weekend' : (name ?? 'a holiday')}`;
		}
		if (hours === hoursPerDay) return `${formatHours(hours)} h, on target`;
		return `${formatHours(hours)} h, ${formatHours(Math.abs(hours - hoursPerDay))} h ${hours > hoursPerDay ? 'over' : 'under'} the target`;
	}
	if (kind !== 'work') return name ?? 'Day off';
	return hours === 0 ? 'Nothing logged' : 'Still to come';
}
