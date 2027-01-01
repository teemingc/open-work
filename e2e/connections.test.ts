import { expect, test } from '@playwright/test';
import { DEFAULT_SETTINGS } from '../src/lib/settings';
import { emptyWorkLog } from '../src/lib/worklog';
import { remoteResult } from './remote';

test('GitHub settings that arrive from Google Drive show in the form, and the next save keeps them', async ({
	page
}) => {
	const changed = '2026-12-01T00:00:00.000Z';
	const theirs = {
		...emptyWorkLog(),
		updatedAt: changed,
		settings: { ...DEFAULT_SETTINGS, githubUsername: 'someone', repositories: ['kit'] },
		settingsUpdatedAt: { githubUsername: changed, repositories: changed }
	};
	await page.route('**/_app/remote/*/getDriveStatus', (route) =>
		route.fulfill(
			remoteResult({ available: true, account: { email: 'someone@example.com', name: 'Someone' } })
		)
	);
	let arrive = () => {};
	const held = new Promise<void>((resolve) => (arrive = resolve));
	await page.route('**/_app/remote/*/pullWorkLog', async (route) => {
		await held;
		await route.fulfill(remoteResult({ json: JSON.stringify(theirs), version: '1' }));
	});
	await page.route('**/_app/remote/*/pushWorkLog', (route) =>
		route.fulfill(remoteResult({ conflict: false }))
	);

	await page.goto('/settings/connections');
	const username = page.getByLabel('Username');
	await expect(username).toHaveValue('');
	arrive();
	await expect(username).toHaveValue('someone');
	await expect(page.getByRole('button', { name: 'Remove kit' })).toBeVisible();

	// The preview server turns saves away as cross-site, so this checks what the form sends.
	const save = page.waitForRequest('**/_app/remote/*/saveSettings*');
	await page.getByLabel('Organisation').fill('sveltejs');
	await page.getByLabel('Organisation').blur();
	const sent = (await save).postData();
	expect(sent).toContain('"someone"');
	expect(sent).toContain('"kit"');
});

test('the Open Collective box says why it failed, and keeps its height', async ({ page }) => {
	// Without a connection the server answers in the page itself, so take that out to have the browser ask.
	await page.route('**/settings/connections', async (route) => {
		const response = await route.fetch();
		const body = (await response.text()).replace(/"[^"]*\/getMe\/":\{v:null\},?/, '');
		await route.fulfill({ response, body });
	});
	let answer = () => {};
	const held = new Promise<void>((resolve) => (answer = resolve));
	const message = 'Open Collective took too long to answer. Try again in a moment.';
	await page.route('**/_app/remote/*/getMe*', async (route) => {
		await held;
		await route.fulfill({ json: { type: 'error', error: { status: 504, message } } });
	});

	await page.setViewportSize({ width: 382, height: 580 });
	await page.goto('/settings/connections');
	await expect(page.getByText('Checking the Open Collective connection')).toBeAttached();
	const box = page.locator('#oc-connection');
	const height = (await box.boundingBox())?.height;
	answer();
	await expect(box.getByText(message)).toBeVisible();
	expect((await box.boundingBox())?.height).toBe(height);
});
