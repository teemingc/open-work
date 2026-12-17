import { formatHours } from './format';
import type { DayKind } from './worklog';

const MISS = Array.from({ length: 9 }, (_, index) => `var(--heat-miss-${index + 1})`);

/**
 * The colours a heatmap square's fill takes, all between green and red. A working day is green on
 * its target and leaves it by degrees, short of it or over it alike: half an hour off is still a
 * green going yellow, and the hues run on through lime, yellow, amber and orange to red with
 * nothing logged or twice the target. A public holiday worked is green up to the target, as none of
 * it was expected, and leaves it only over it. A weekend worked starts at orange and is red at a
 * full day's target. They are the same in both themes, and all take the one dark ink.
 */
export const HEAT = { target: 'var(--heat-target)', miss: MISS, weekend: MISS.slice(-3) };

interface Day {
	hours: number;
	hoursPerDay: number;
	kind: DayKind;
}

/** Whether a working day's hours are exactly its target, which earns it a star. */
export function onTarget({ hours, hoursPerDay, kind }: Day) {
	return kind === 'work' && hoursPerDay > 0 && hours === hoursPerDay;
}

/** Under 1, so the hours near the target, where most days fall, take more of the colours. */
const SPREAD = 0.7;

/**
 * A day's fill: the two colours its hours fall between, mixed by how far they are from one to the
 * other, so every quarter hour has a shade of its own. On an 8 hour target, half an hour off is a
 * seventh of the way from green to red, two hours off over a third and four hours off over half.
 */
export function heatShade({ hours, hoursPerDay, kind }: Day) {
	const weekend = kind === 'weekend';
	const stops = weekend ? HEAT.weekend : [HEAT.target, ...HEAT.miss];
	const off = {
		work: Math.abs(hours - hoursPerDay),
		holiday: Math.max(0, hours - hoursPerDay),
		weekend: hours
	}[kind];
	const part = hoursPerDay > 0 ? Math.min(1, off / hoursPerDay) : 0;
	const at = (weekend ? part : part ** SPREAD) * (stops.length - 1);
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
