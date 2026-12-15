/**
 * The colours a heatmap square's fill runs through by how far the day's hours are from its target,
 * short of it or over it alike: green on the target, yellow a third of the target off, orange two
 * thirds off, and red with nothing logged or twice the target. They are the same in both themes,
 * and all take the one dark ink, so no square's figure depends on a pale tint over the card behind
 * it.
 */
export const HEAT_STOPS = ['var(--heat-1)', 'var(--heat-2)', 'var(--heat-3)', 'var(--heat-4)'];

/**
 * A day's fill: the two colours its distance from the target falls between, mixed by how far it is
 * from one to the other, so every half hour shifts the shade and no two days share a band. A
 * weekend or holiday has no target, so its hours run from yellow to red at a full day's target and
 * are never green.
 */
export function heatShade({
	hours,
	hoursPerDay,
	workday
}: {
	hours: number;
	hoursPerDay: number;
	workday: boolean;
}) {
	const ofTarget = (part: number) => (hoursPerDay > 0 ? Math.min(1, part / hoursPerDay) : 0);
	const at = workday
		? ofTarget(Math.abs(hours - hoursPerDay)) * (HEAT_STOPS.length - 1)
		: 1 + ofTarget(hours) * (HEAT_STOPS.length - 2);
	const from = Math.min(Math.floor(at), HEAT_STOPS.length - 2);
	const share = Math.round((at - from) * 100);
	return `color-mix(in oklch, ${HEAT_STOPS[from + 1]} ${share}%, ${HEAT_STOPS[from]})`;
}
