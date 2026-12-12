/** Collectives side by side: which ones the address names, and the figures and lines drawn for each. */
import type { Search } from '#lib/dashboard-search.svelte.js';
import type { LogoTint } from './logo-color';
import { forecast, monthEnd, monthsBetween, type Month } from '#lib/financials.js';

/** As many as there are spare colours for logos that give none, and few enough to load without reaching Open Collective's limit. */
export const MAX_COMPARED = 5;

/** The months the averages are taken over: a year, so a yearly sponsorship counts once. */
export const AVERAGE_MONTHS = 12;

/** A collective as the comparison needs it: who it is, and each month's money. */
export interface Compared {
	slug: string;
	name: string;
	imageUrl: string | null;
	/** What its logo gives to colour it by. */
	logo: LogoTint;
	currency: string;
	fetchedAt: string;
	months: Month[];
}

/** A collective the address names that Open Collective does not have, or did not give just now. */
export interface Missing {
	slug: string;
	missing: string;
	/** Whether asking again may work, as after reaching the rate limit. */
	retry: boolean;
}

/**
 * The collectives in the address's `c`, like "svelte,vite": lowercase, one of each, in the order
 * given, and no more than can be compared. Anything that cannot be a slug is dropped.
 */
export function parseSlugs(param: string | null): string[] {
	const slugs = (param ?? '')
		.split(',')
		.map((slug) => slug.trim().toLowerCase())
		.filter((slug) => /^[a-z0-9][a-z0-9-]*$/.test(slug) && slug.length <= 100);
	return [...new Set(slugs)].slice(0, MAX_COMPARED);
}

/** The search that compares `slugs`, keeping the other settings in `search`. */
export function compareSearch(slugs: string[], search = ''): Search {
	const params = new URLSearchParams(search);
	if (slugs.length) params.set('c', slugs.join(','));
	else params.delete('c');
	// Commas are allowed in a query as they are, and read better than "%2C".
	const query = params.toString().replaceAll('%2C', ',');
	return query ? `?${query}` : '';
}

export interface Figures {
	balance: number;
	/** Average contributions a month over the last `AVERAGE_MONTHS` complete months. */
	income: number;
	/** Average expenses a month over the same months. */
	expenses: number;
	/**
	 * Contributions over those months against the same months a year before, like 0.25 for a
	 * quarter more, or null where there is no year before to hold them against.
	 */
	change: number | null;
	/** Whole months until the balance runs out at those averages, or null while it is not shrinking. */
	runway: number | null;
}

export function figures({ months, fetchedAt }: Pick<Compared, 'months' | 'fetchedAt'>): Figures {
	const now = new Date(fetchedAt);
	const { avgIncome, avgExpenses, zeroDate } = forecast({ months, basis: AVERAGE_MONTHS, now });
	return {
		balance: months.at(-1)?.balance ?? 0,
		income: avgIncome,
		expenses: avgExpenses,
		change: contributionChange({ months, now }),
		runway: zeroDate ? monthsBetween(now, zeroDate) : null
	};
}

/**
 * The last `AVERAGE_MONTHS` complete months' contributions against the months before them, or null
 * for a collective that started within those earlier months, whose first year would read as a
 * jump, or that received nothing in them.
 */
export function contributionChange({ months, now }: { months: Month[]; now: Date }): number | null {
	const monthKey = (back: number) =>
		new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1)).toISOString().slice(0, 7);
	const current = monthKey(0);
	const recent = monthKey(AVERAGE_MONTHS);
	const earlier = monthKey(2 * AVERAGE_MONTHS);
	if (!months.length || months[0].key > earlier) return null;
	const received = (from: string, to: string) =>
		months
			.filter((month) => month.key >= from && month.key < to)
			.reduce((total, month) => total + month.income, 0);
	const before = received(earlier, recent);
	return before > 0 ? received(recent, current) / before - 1 : null;
}

export type Metric = 'balance' | 'income' | 'expenses';

/** A month on a collective's line. */
export interface TrendPoint {
	date: Date;
	value: number;
}

/**
 * A collective's line: a point for each of its months among the last `count` on the calendar,
 * oldest first, so one that started later starts later and one that stopped stops. The month in
 * progress is drawn for the balance, which is its latest, but not for contributions or expenses,
 * where a part of a month would read as a drop.
 */
export function trendPoints({
	months,
	metric,
	count,
	now
}: {
	months: Month[];
	metric: Metric;
	/** How many months back to show, this month included, or `Infinity` for all of them. */
	count: number;
	now: Date;
}): TrendPoint[] {
	const first = Number.isFinite(count)
		? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - count + 1, 1))
				.toISOString()
				.slice(0, 7)
		: '';
	return months
		.filter((month) => month.key >= first && !(month.partial && metric !== 'balance'))
		.map((month) => {
			// The month in progress ends today rather than at its end, which has not come.
			const end = monthEnd(month.key);
			return { date: end > now ? now : end, value: Math.round(month[metric]) };
		});
}
