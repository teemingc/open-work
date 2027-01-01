import { expect, test } from '@playwright/test';
import { emptyWorkLog } from '../src/lib/worklog';
import { remoteResult } from './remote';
import { seed } from './seed';

test('another Google account does not replace changes the last one never got until you say so', async ({
	page
}) => {
	let pushes = 0;
	await page.route('**/_app/remote/*/getDriveStatus', (route) =>
		route.fulfill(
			remoteResult({ available: true, account: { email: 'new@example.com', name: 'New' } })
		)
	);
	await page.route('**/_app/remote/*/pullWorkLog', (route) => route.fulfill(remoteResult(null)));
	await page.route('**/_app/remote/*/pushWorkLog', (route) => {
		pushes++;
		return route.fulfill(remoteResult({ conflict: false }));
	});
	await page.goto('/privacy');
	await page.evaluate(() => localStorage.setItem('open-work:drive-account', 'old@example.com'));
	await seed(page, {
		...emptyWorkLog(),
		clients: [{ id: 'zenos', name: 'Zenos', rate: 40, currency: 'USD', openCollective: false }],
		entries: [{ id: 'one', date: '2026-10-15', clientId: 'zenos', items: [] }]
	});

	await page.goto('/worklog?month=2026-10');
	await page.getByRole('link', { name: 'Choose what to keep' }).click();
	await expect(page.getByText(/never saved to old@example.com/)).toBeVisible();
	expect(pushes).toBe(0);
	const download = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Download a backup' }).click();
	expect((await download).suggestedFilename()).toMatch(/^open-work-backup-/);

	await page.getByRole('button', { name: "Use this account's work log" }).click();
	await expect(page.getByText(/^Saved/)).toBeVisible();
	expect(pushes).toBe(1);
	await page.goto('/settings/data');
	await expect(page.getByText('0 entries, 0 clients')).toBeVisible();
});
