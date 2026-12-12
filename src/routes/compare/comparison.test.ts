import { describe, expect, it } from 'vitest';
import type { Month } from '#lib/financials.js';
import { compareSearch, contributionChange, figures, parseSlugs, trendPoints } from './comparison';

function month(key: string, values: Partial<Month> = {}): Month {
	const income = values.income ?? 0;
	const expenses = values.expenses ?? 0;
	return { key, income, expenses, net: income - expenses, balance: 0, partial: false, ...values };
}

describe('parseSlugs', () => {
	it('reads the collectives in order, one of each, in lowercase', () => {
		expect(parseSlugs('svelte, Vite,svelte,eslint')).toEqual(['svelte', 'vite', 'eslint']);
	});

	it('drops what cannot be a slug', () => {
		expect(parseSlugs('svelte,,-vite,a b,../x')).toEqual(['svelte']);
		expect(parseSlugs(null)).toEqual([]);
	});

	it('keeps no more than can be compared', () => {
		expect(parseSlugs('a,b,c,d,e,f,g')).toEqual(['a', 'b', 'c', 'd', 'e']);
	});
});

describe('compareSearch', () => {
	it('names the collectives with plain commas and keeps the other settings', () => {
		expect(compareSearch(['svelte', 'vite'], '?show=1y&c=eslint')).toBe('?show=1y&c=svelte,vite');
	});

	it('leaves the collectives out when there are none', () => {
		expect(compareSearch([], '?c=svelte')).toBe('');
	});
});

describe('figures', () => {
	const fetchedAt = '2026-11-18T00:00:00Z';

	it('averages the last 12 complete months and says how long the balance lasts', () => {
		const months = [
			// Too long ago to count.
			month('2025-10', { income: 99_000 }),
			...Array.from({ length: 12 }, (_, i) =>
				month(`${i < 2 ? 2025 : 2026}-${String(((i + 10) % 12) + 1).padStart(2, '0')}`, {
					income: 1000,
					expenses: 3000
				})
			),
			month('2026-11', { income: 50, balance: 24_000, partial: true })
		];
		expect(figures({ months, fetchedAt })).toEqual({
			balance: 24_000,
			income: 1000,
			expenses: 3000,
			change: null,
			runway: 12
		});
	});

	it('has no runway while the balance is not shrinking', () => {
		const months = [month('2026-10', { income: 500, expenses: 100, balance: 400 })];
		expect(figures({ months, fetchedAt }).runway).toBeNull();
	});
});

describe('contributionChange', () => {
	const now = new Date('2026-11-18T00:00:00Z');
	/** A month's contributions for each of the 24 complete months up to October 2026, oldest first. */
	const years = (income: (index: number) => number) =>
		Array.from({ length: 24 }, (_, i) => {
			const date = new Date(Date.UTC(2024, 10 + i, 1));
			return month(date.toISOString().slice(0, 7), { income: income(i) });
		});

	it('holds the last 12 complete months against the 12 before, leaving out the month in progress', () => {
		const months = [
			...years((i) => (i < 12 ? 1000 : 1250)),
			month('2026-11', { income: 99_000, partial: true })
		];
		expect(contributionChange({ months, now })).toBeCloseTo(0.25);
	});

	it('has no change for a collective younger than two years, or one given nothing the year before', () => {
		expect(contributionChange({ months: years(() => 1000).slice(1), now })).toBeNull();
		expect(contributionChange({ months: years((i) => (i < 12 ? 0 : 1000)), now })).toBeNull();
	});
});

describe('trendPoints', () => {
	const now = new Date('2026-11-18T00:00:00Z');
	const months = [
		month('2026-09', { balance: 10, income: 1 }),
		month('2026-10', { balance: 20, income: 2 }),
		month('2026-11', { balance: 30, income: 3, partial: true })
	];

	it('ends the month in progress today', () => {
		const points = trendPoints({ months, metric: 'balance', count: Infinity, now });
		expect(points.map((point) => point.value)).toEqual([10, 20, 30]);
		expect(points[1].date).toEqual(new Date('2026-10-31T23:59:59.999Z'));
		expect(points[2].date).toEqual(now);
	});

	it('leaves the month in progress out of contributions and expenses', () => {
		const points = trendPoints({ months, metric: 'income', count: Infinity, now });
		expect(points.map((point) => point.value)).toEqual([1, 2]);
	});

	it('counts the months back on the calendar, not the months the collective has', () => {
		expect(trendPoints({ months, metric: 'balance', count: 2, now })).toHaveLength(2);
		// A collective that stopped a year ago has no line in the last 2 months.
		const stopped = [month('2025-10', { balance: 5 })];
		expect(trendPoints({ months: stopped, metric: 'balance', count: 2, now })).toEqual([]);
	});
});
