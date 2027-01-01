import { expect, test, type Page } from '@playwright/test';
import { emptyWorkLog, type WorkLogData } from '../src/lib/worklog';
import { seed } from './seed';

const zenos = { id: 'zenos', name: 'Zenos', rate: 40, currency: 'USD', openCollective: false };

async function open({ page, path, log }: { page: Page; path: string; log: Partial<WorkLogData> }) {
	await page.goto('/privacy');
	await seed(page, { ...emptyWorkLog(), clients: [zenos], ...log });
	await page.goto(path);
}

test('an emptied rate or hours a day goes back to what it was', async ({ page }) => {
	await open({ page, path: '/settings/clients', log: {} });
	const rate = page.getByLabel('Per hour', { exact: true }).first();
	await rate.fill('');
	await rate.blur();
	await expect(rate).toHaveValue('40');

	await page.goto('/settings/hours');
	const hours = page.getByLabel('Hours per working day');
	await expect(hours).toHaveValue('8');
	await hours.fill('');
	await hours.blur();
	await expect(hours).toHaveValue('8');
	await page.reload();
	await expect(hours).toHaveValue('8');
});

test('a holiday’s date can be typed, and is saved once you leave it', async ({ page }) => {
	const year = new Date().getFullYear();
	await open({
		page,
		path: '/settings/time-off',
		log: {
			holidays: [
				{ date: `${year}-03-02`, name: 'First' },
				{ date: `${year}-05-04`, name: 'Second' }
			]
		}
	});
	const dates = page.getByRole('listitem').getByLabel('Date');
	const names = page.getByRole('listitem').getByLabel('Name');
	await expect(dates).toHaveCount(2);
	await dates.first().click({ position: { x: 20, y: 15 } });
	await page.keyboard.type(`0605${year}`);
	await expect(names.first()).toHaveValue('First');
	await names.first().focus();

	// It moves after the other, and the field gone to keeps focus.
	await expect(names.last()).toHaveValue('First');
	await expect(dates.last()).toHaveValue(`${year}-06-05`);
	await expect(names.last()).toBeFocused();

	await dates.last().fill(`${year}-05-04`);
	await dates.last().blur();
	await expect(page.getByRole('alert')).toContainText('is already Second');
	await expect(dates.last()).toHaveValue(`${year}-06-05`);
	await expect(dates).toHaveCount(2);
});
