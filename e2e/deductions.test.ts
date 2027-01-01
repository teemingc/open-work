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

test('another year of a deduction is kept on the same card', async ({ page }) => {
	await page.clock.setFixedTime(new Date(AT));
	await page.goto('/privacy');
	await seed(page, LOG);
	await page.goto('/settings/hours');

	const cards = page.locator('li').filter({ has: page.getByLabel('Name') });
	const tax = cards.first();
	const year = (name: string) => tax.getByRole('radio', { name, exact: true });
	const rate = tax.getByLabel('Rate (%)').nth(1);
	await tax.getByRole('button', { name: 'Add another year’s bands' }).click();
	await page.getByRole('menuitem', { name: '2027' }).click();

	await expect(cards).toHaveCount(2);
	await expect(tax).toBeFocused();
	await expect(year('2027')).toBeChecked();
	await expect(tax.getByLabel('Name')).toHaveValue('Income tax 2027');
	await rate.fill('18');
	await rate.blur();
	await year('2026').click();
	await expect(rate).toHaveValue('19');
	// Another copy for 2027 would be taxed on top of the first.
	await expect(tax.getByRole('button', { name: 'Add another year’s bands' })).toHaveCount(0);

	// A new name and a new place are for every year, so the years stay together.
	await tax.getByLabel('Name').fill('Tax 2026');
	await tax.getByLabel('Name').blur();
	await tax.getByRole('button', { name: 'Take Tax 2026 later' }).click();
	const moved = cards.nth(1);
	await expect(cards).toHaveCount(2);
	await moved.getByRole('radio', { name: '2027', exact: true }).click();
	await expect(moved.getByLabel('Name')).toHaveValue('Tax 2027');
	await expect(moved.getByLabel('Rate (%)').nth(1)).toHaveValue('18');

	// Without 2027's, 2026's goes on, or 2027 would have no income tax.
	await moved.getByRole('button', { name: 'Remove Tax 2027' }).click();
	await expect(moved.getByLabel('Name')).toHaveValue('Tax 2026');
	await expect(moved.getByRole('radio')).toHaveCount(0);
	await expect(moved.getByText('2026 and earlier')).toHaveCount(0);
});
