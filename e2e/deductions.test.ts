import { expect, test } from '@playwright/test';
import type { WorkLogData } from '../src/lib/worklog';
import { seed } from './seed';

const AT = '2027-01-01T12:00:00';

const LOG = {
	version: 1,
	updatedAt: AT,
	hoursPerDay: 8,
	replaceHolidays: true,
	invoices: [],
	hiddenTasks: [],
	deleted: [],
	holidays: [],
	clients: [],
	entries: [],
	deductions: [
		{
			id: 'tax',
			updatedAt: AT,
			name: 'Income tax 2026',
			kind: 'bands',
			yearly: true,
			base: 'gross',
			order: 0,
			bands: [{ upTo: 5000, rate: 0 }, { rate: 19 }]
		},
		{ id: 'epf', updatedAt: AT, name: 'EPF', kind: 'percent', rate: 11, base: 'gross', order: 1 }
	]
} as unknown as WorkLogData;

test('a band whose top is not above the one before says so', async ({ page }) => {
	await page.goto('/privacy');
	const [tax] = LOG.deductions;
	const bands = [{ upTo: 70_000, rate: 11 }, { upTo: 100_000, rate: 18 }, { rate: 24 }];
	await seed(page, { ...LOG, deductions: [{ ...tax, bands }] });
	await page.goto('/settings/hours');

	// A digit short of 100,000.
	const top = page.getByLabel('From 70,000 up to');
	await top.fill('10000');
	await top.blur();
	await expect(page.getByRole('alert')).toHaveText('Enter more than 70,000.');
	await expect(top).toHaveAttribute('aria-invalid', 'true');

	await top.fill('');
	await top.blur();
	await expect(page.getByRole('alert')).toHaveText('Only the last band can be empty.');

	await top.fill('100000');
	await top.blur();
	await expect(page.getByRole('alert')).toHaveCount(0);
});

test('changing a deduction for a new year keeps the old one and copies its bands', async ({
	page
}) => {
	await page.clock.setFixedTime(new Date(AT));
	await page.goto('/privacy');
	await seed(page, LOG);
	await page.goto('/settings/hours');

	const cards = page.locator('li').filter({ has: page.getByLabel('Name') });
	await cards.first().getByRole('button', { name: 'Add another year’s bands' }).click();
	await page.getByRole('menuitem', { name: '2027' }).click();

	await expect(cards).toHaveCount(3);
	const [old, copy, epf] = [cards.nth(0), cards.nth(1), cards.nth(2)];
	await expect(old.getByText('2026 and earlier')).toBeVisible();
	// Another copy for 2027 would be taxed on top of the first.
	await expect(old.getByRole('button', { name: 'Add another year’s bands' })).toHaveCount(0);
	await expect(copy).toBeFocused();
	await expect(copy.getByLabel('Name')).toHaveValue('Income tax 2027');
	await expect(copy.getByText('2027 and later')).toBeVisible();
	await expect(copy.getByLabel('From 0 up to')).toHaveValue('5000');
	await expect(epf.getByLabel('Name')).toHaveValue('EPF');

	await copy.getByLabel('Rate (%)').nth(1).fill('18');
	await copy.getByLabel('Rate (%)').nth(1).blur();
	await expect(old.getByLabel('Rate (%)').nth(1)).toHaveValue('19');

	// Without the copy, the old one goes on, or 2027 would have no income tax.
	await copy.getByRole('button', { name: 'Remove Income tax 2027' }).click();
	await expect(cards).toHaveCount(2);
	await expect(old.getByText('2026 and earlier')).toHaveCount(0);
	await expect(old.getByRole('button', { name: 'Add another year’s bands' })).toBeVisible();
});
