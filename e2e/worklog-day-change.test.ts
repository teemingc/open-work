import { expect, test, type Page } from '@playwright/test';
import type { WorkLogData } from '../src/lib/worklog';
import { seed } from './seed';

const AT = '2026-12-10T12:00:00';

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
	holidays: [],
	entries: [
		{
			id: 'e1',
			updatedAt: AT,
			date: '2026-12-09',
			clientId: 'c1',
			start: '09:00',
			end: '17:00',
			items: [{ kind: 'task', text: 'Review' }]
		}
	]
} as unknown as WorkLogData;

/** Opens a page of the log half a minute before midnight. */
async function openBeforeMidnight(page: Page, { date, path }: { date: string; path: string }) {
	await page.clock.install({ time: new Date(`${date}T23:59:30`) });
	await page.goto('/privacy');
	await seed(page, LOG);
	await page.goto(path);
}

/** Opens the work log half a minute before midnight on 10 December. */
async function openWorkLog(page: Page) {
	await openBeforeMidnight(page, { date: '2026-12-10', path: '/worklog' });
	await expect(page.locator('#main')).toContainText('10 (today)');
}

/** Hides or shows the page as switching tabs does. */
function setHidden(page: Page, hidden: boolean) {
	return page.evaluate((hidden) => {
		Object.defineProperty(document, 'hidden', { get: () => hidden, configurable: true });
		document.dispatchEvent(new Event('visibilitychange'));
	}, hidden);
}

test('a work log left open past midnight moves on to the new day', async ({ page }) => {
	await openWorkLog(page);
	await page.clock.runFor('01:00');
	await expect(page.locator('#main')).toContainText('11 (today)');
});

test('a hidden work log runs no timer and has the new day when it is shown again', async ({
	page
}) => {
	await openWorkLog(page);
	await setHidden(page, true);
	await page.clock.runFor('02:00');
	await expect(page.locator('#main')).toContainText('10 (today)');
	await setHidden(page, false);
	await expect(page.locator('#main')).toContainText('11 (today)');
});

test('a year left open past New Year stays on that year, now as one that is over', async ({
	page
}) => {
	await openBeforeMidnight(page, { date: '2026-12-31', path: '/year' });
	const control = page.getByRole('navigation', { name: 'Year' });
	const nextYear = control.getByRole('link', { name: 'Next year' });
	await expect(control).toContainText('2026');
	await expect(nextYear).toHaveCount(0);
	await page.clock.runFor('01:00');
	await expect(nextYear).toBeVisible();
	await expect(control).toContainText('2026');
});

test('a work log left open past the end of a month stays on that month, now as one that is over', async ({
	page
}) => {
	await openBeforeMidnight(page, { date: '2026-11-30', path: '/worklog' });
	await expect(page.locator('#main')).toContainText('30 (today)');
	await page.clock.runFor('01:00');
	await expect(page.locator('#main')).not.toContainText('(today)');
	await expect(page.locator('#main')).toContainText('November 2026');
});
