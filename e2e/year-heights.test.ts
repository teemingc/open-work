import { expect, test } from '@playwright/test';
import type { WorkLogData } from '../src/lib/worklog';
import { seed } from './seed';

const AT = '2027-01-02T12:00:00';

const entry = (date: string, end: string) => ({
	id: date,
	updatedAt: AT,
	date,
	clientId: 'c1',
	start: '09:00',
	end,
	items: [{ kind: 'task' as const, text: 'Review' }]
});

/** Every weekday of 2026 but the 10th to the 12th of each month: a holiday and two days off. */
const WORKED = Array.from({ length: 365 }, (_, day) =>
	new Date(Date.UTC(2026, 0, day + 1)).toISOString().slice(0, 10)
).filter(
	(date) =>
		![0, 6].includes(new Date(date).getUTCDay()) && !['10', '11', '12'].includes(date.slice(8))
);

/** A year that is over, with public holidays and days off overspent, and one just begun. */
const LOG = {
	version: 1,
	updatedAt: AT,
	hoursPerDay: 8,
	replaceHolidays: true,
	allowance: { days: 14, holidays: true },
	deductions: [],
	invoices: [],
	hiddenTasks: [],
	deleted: [],
	settings: {
		organization: '',
		repositories: [],
		hourlyRate: 0,
		currency: 'MYR',
		collectiveSlug: ''
	},
	clients: [
		{ id: 'c1', updatedAt: AT, name: 'Svelte', rate: 150, currency: 'MYR', openCollective: false }
	],
	holidays: Array.from({ length: 12 }, (_, month) => ({
		date: `2026-${String(month + 1).padStart(2, '0')}-10`,
		name: 'Example Day',
		updatedAt: AT
	})),
	entries: [...WORKED.map((date) => entry(date, '17:00')), entry('2027-01-01', '10:00')]
} as unknown as WorkLogData;

// The iPhone Duo's Safari viewports, then a desktop.
for (const [width, height] of [
	[382, 580],
	[385, 571],
	[594, 368],
	[669, 867],
	[951, 585],
	[1280, 800]
]) {
	test(`the year's cards start where they did in the year before at ${width} × ${height}`, async ({
		page
	}) => {
		await page.clock.setFixedTime(new Date(AT));
		await page.setViewportSize({ width, height });
		await page.goto('/privacy');
		await seed(page, LOG);

		/** How far down the page the figures and the two cards under them start. */
		const tops = () =>
			page
				.locator('#main [data-slot="card"]')
				.evaluateAll((cards) =>
					cards.slice(0, 3).map((card) => Math.round(card.getBoundingClientRect().top + scrollY))
				);

		await page.goto('/year?year=2027');
		await expect(page.getByText('Needed a day')).toBeVisible();
		const thisYear = await tops();
		expect(thisYear).toHaveLength(3);

		await page.getByRole('link', { name: 'Previous year' }).click();
		await expect(page.getByText('Average a day')).toBeVisible();
		expect(await tops()).toEqual(thisYear);
	});
}
