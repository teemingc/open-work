import { expect, test } from '@playwright/test';
import type { WorkLogData } from '../src/lib/worklog';
import { seed } from './seed';

const AT = '2026-12-01T12:00:00';

const LOG = {
	version: 1,
	updatedAt: AT,
	hoursPerDay: 8,
	replaceHolidays: true,
	deductions: [],
	invoices: [],
	hiddenTasks: [],
	submitted: [],
	deleted: [],
	holidays: [{ date: '2026-12-08', name: 'Example Day', updatedAt: AT }],
	settings: {
		organization: '',
		repositories: [],
		hourlyRate: 0,
		currency: 'USD',
		collectiveSlug: ''
	},
	clients: [
		{ id: 'c1', updatedAt: AT, name: 'Svelte', rate: 40, currency: 'USD', openCollective: false }
	],
	entries: [
		{
			id: 'e1',
			updatedAt: AT,
			date: '2026-12-01',
			clientId: 'c1',
			start: '09:00',
			end: '10:00',
			items: [{ kind: 'task', text: 'Review' }]
		}
	]
} as unknown as WorkLogData;

test('a month too short to fill the list carries on into the one before', async ({ page }) => {
	const [entry] = LOG.entries;
	const dates = ['2026-12-01', '2026-11-30', '2026-11-27', '2026-11-26'];
	await page.clock.setFixedTime(new Date(AT));
	await page.setViewportSize({ width: 382, height: 580 });
	await page.goto('/privacy');
	await seed(page, { ...LOG, entries: dates.map((date) => ({ ...entry, id: date, date })) });
	await page.goto('/worklog?month=2026-12');
	const days = page.locator('[data-day]');
	await expect(days.nth(1)).toContainText('Mon, Nov 30');
	// The month's own total leaves them out, and its name leads to the rest of them.
	await expect(page.getByText('1 of 176 h')).toBeVisible();
	await page.getByRole('link', { name: 'November', exact: true }).click();
	await expect(page).toHaveURL(/month=2026-11/);
	await expect(days).toHaveCount(3);
});
