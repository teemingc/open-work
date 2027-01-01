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
