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
