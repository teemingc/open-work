import { expect, test } from '@playwright/test';
import type { WorkLogData } from '../src/lib/worklog';
import { seed } from './seed';

const AT = '2026-12-17T12:00:00';

const LOG = {
	version: 1,
	updatedAt: AT,
	hoursPerDay: 8,
	replaceHolidays: true,
	deductions: [],
	invoices: [],
	hiddenTasks: [],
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
			date: '2026-12-17',
			clientId: 'c1',
			start: '09:00',
			end: '10:00',
			items: [{ kind: 'task', text: 'Review' }]
		}
	]
} as unknown as WorkLogData;

test('a working day with nothing logged puts the form on that day, from the card and the full log', async ({
	page
}) => {
	await page.clock.setFixedTime(new Date(AT));
	await page.setViewportSize({ width: 382, height: 580 });
	await page.goto('/privacy');
	await seed(page, LOG);
	await page.goto('/worklog?month=2026-12');

	const date = page.locator('#main').getByLabel('Date');
	const unlogged = { name: /^Log time on/ };
	await page.locator('#main').getByRole('button', unlogged).first().click();
	await expect(date).toHaveValue('2026-12-16');
	await expect(date).toBeInViewport();

	await page.getByRole('link', { name: 'View full work log' }).click();
	const log = page.getByRole('dialog');
	// Working days before today: not today, a weekend or the holiday on the 8th.
	await expect(log.getByRole('button', unlogged)).toHaveText(
		[16, 15, 14, 11, 10, 9, 7, 4, 3, 2, 1].map((day) => new RegExp(`Dec ${day}\\b`))
	);
	await log.getByRole('button', { name: /^Log time on.*Dec 15/ }).click();
	await expect(log).toBeHidden();
	await expect(date).toHaveValue('2026-12-15');
	await expect(date).toBeInViewport();
});
