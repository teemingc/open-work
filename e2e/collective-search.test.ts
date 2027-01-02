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

test('a name typed before the page’s code loads is searched for once it has', async ({ page }) => {
	let load = () => {};
	const loading = new Promise<void>((resolve) => (load = resolve));
	await page.route(/\/_app\/.*\.js/, async (route) => {
		await loading;
		await route.continue();
	});
	await page.route(/searchCollectives/, (route) => route.abort());
	await page.goto('/collective', { waitUntil: 'commit' });
	const field = page.getByRole('combobox').first();
	await field.pressSequentially('svelte');
	load();
	await expect(page.getByRole('alert')).toBeVisible();
	await expect(field).toHaveValue('svelte');
});
