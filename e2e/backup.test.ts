import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { DEFAULT_SETTINGS } from '../src/lib/settings';
import { emptyWorkLog } from '../src/lib/worklog';
import { seed } from './seed';

test('a backup leaves the GitHub token out, and restoring one keeps yours', async ({ page }) => {
	await page.goto('/privacy');
	const settings = { ...DEFAULT_SETTINGS, githubToken: 'fake-token', githubUsername: 'octocat' };
	await seed(page, { ...emptyWorkLog(), settings });
	await page.goto('/settings/data');
	const download = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Download backup' }).click();
	const path = await (await download).path();
	const backup = await readFile(path, 'utf8');
	expect(backup).toContain('octocat');
	expect(backup).not.toContain('fake-token');

	await page.locator('input[type="file"]').setInputFiles({
		name: 'backup.json',
		mimeType: 'application/json',
		buffer: Buffer.from(backup)
	});
	await page.getByRole('dialog').getByRole('button', { name: 'Restore' }).click();
	await expect(page.getByText('Restored the work log and your settings.')).toBeVisible();
	await page.goto('/settings/connections');
	await expect(page.getByLabel(/token/i).first()).toHaveValue('fake-token');
});
