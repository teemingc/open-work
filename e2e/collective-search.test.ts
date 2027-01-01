import { expect, test } from '@playwright/test';

test('typing on never leaves the last search’s results to pick', async ({ page }) => {
	// A failed search stands in for one with results, as the tests ask Open Collective for nothing.
	await page.route(/searchCollectives/, (route) => route.abort());
	await page.goto('/collective');
	const field = page.getByRole('combobox').first();
	await field.fill('webpack');
	const last = page.getByRole('alert');
	await expect(last).toBeVisible();
	await field.fill('svelte');
	await expect(last).toBeHidden({ timeout: 200 });
	await expect(last).toBeVisible();
});
