import { expect, test, type Page } from '@playwright/test';
import { remoteResult } from './remote';

/** Answers Google Drive's remote functions as if a Google account were signed in. */
async function signInToGoogle(page: Page) {
	await page.route('**/_app/remote/*/getDriveStatus', (route) =>
		route.fulfill(
			remoteResult({ available: true, account: { email: 'someone@example.com', name: 'Someone' } })
		)
	);
	await page.route('**/_app/remote/*/pullWorkLog', (route) => route.fulfill(remoteResult(null)));
	await page.route('**/_app/remote/*/pushWorkLog', (route) =>
		route.fulfill(remoteResult({ conflict: false }))
	);
}

test('deleting the Google Drive copy is offered only while signed in to Google', async ({
	page
}) => {
	await page.goto('/settings/data');
	await page.getByRole('button', { name: 'Delete all data' }).click();
	await expect(page.getByRole('dialog')).toContainText(
		'Your Google Drive copy and Open Collective expenses stay'
	);
	await expect(page.getByLabel('Also delete the copy in Google Drive')).toHaveCount(0);

	await signInToGoogle(page);
	await page.reload();
	await expect(page.getByText('and your Google Drive copy if you choose')).toBeVisible();
	await page.getByRole('button', { name: 'Delete all data' }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByLabel('Also delete the copy in Google Drive').click();
	await expect(dialog).toContainText('from this browser and Google Drive');
});

test('a failed Drive delete leaves everything as it was', async ({ page }) => {
	await signInToGoogle(page);
	let deleteDrive = false;
	await page.route('**/_app/remote/*/clearAllData', async (route) => {
		deleteDrive = route.request().postDataBuffer()?.includes('deleteDrive') ?? false;
		await route.fulfill({
			status: 502,
			json: { type: 'error', error: { message: 'Google Drive is down.' } }
		});
	});
	await page.goto('/settings/data');
	await page.getByRole('button', { name: 'Delete all data' }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByLabel('Also delete the copy in Google Drive').click();
	await dialog.getByRole('button', { name: 'Delete everything' }).click();

	await expect(dialog.getByRole('alert')).toHaveText('Google Drive is down.');
	expect(deleteDrive).toBe(true);
	await expect(page.getByText('and your Google Drive copy if you choose')).toBeVisible();
});

test('a sync under way finishes before the Drive copy is deleted, and syncing resumes if that fails', async ({
	page
}) => {
	await signInToGoogle(page);
	const requests: string[] = [];
	let finishPull = () => {};
	const pullHeld = new Promise<void>((resolve) => (finishPull = resolve));
	await page.route('**/_app/remote/*/pullWorkLog', async (route) => {
		requests.push('pull');
		if (requests.filter((r) => r === 'pull').length === 1) await pullHeld;
		await route.fulfill(remoteResult(null));
	});
	await page.route('**/_app/remote/*/clearAllData', async (route) => {
		requests.push('delete');
		await route.fulfill({
			status: 502,
			json: { type: 'error', error: { message: 'Google Drive is down.' } }
		});
	});
	await page.goto('/settings/data');
	await expect(page.getByText('and your Google Drive copy if you choose')).toBeVisible();
	await page.getByRole('button', { name: 'Delete all data' }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByLabel('Also delete the copy in Google Drive').click();
	await dialog.getByRole('button', { name: 'Delete everything' }).click();

	await expect.poll(() => requests).toEqual(['pull']);
	finishPull();
	await expect(dialog.getByRole('alert')).toHaveText('Google Drive is down.');
	await expect.poll(() => requests).toEqual(['pull', 'delete', 'pull']);
});
