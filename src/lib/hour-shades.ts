/**
 * The fills of a calendar's day squares: an empty square for a working day with nothing logged,
 * then four strengths of the page's primary colour.
 */
export const HOUR_SHADES = [
	'var(--card)',
	...[25, 50, 75, 100].map((share) => `color-mix(in oklab, var(--primary) ${share}%, transparent)`)
];

/**
 * Where one shade gives way to the next: any time at all, half a day, a whole one, and a quarter
 * over it.
 */
export function hourSteps(hoursPerDay: number): number[] {
	return [0.01, hoursPerDay / 2, hoursPerDay, hoursPerDay * 1.25];
}
