import { expect, test, type Locator, type Page } from '@playwright/test';
import type { WorkLogData } from '../src/lib/worklog';
import { seed } from './seed';

const AT = '2026-12-10T12:00:00';

const entry = (date: string, start: string, end: string, text: string) => ({
	id: text,
	updatedAt: AT,
	date,
	clientId: 'c1',
	start,
	end,
	items: [{ kind: 'task', text }]
});

const LOG = {
	version: 1,
	updatedAt: AT,
	hoursPerDay: 8,
	replaceHolidays: true,
	deductions: [],
	invoices: [],
	hiddenTasks: [],
	submitted: [],
	deleted: [],
	holidays: [],
	settings: {
		organization: '',
		repositories: [],
		hourlyRate: 0,
		currency: 'USD',
		collectiveSlug: ''
	},
	clients: [
		{ id: 'c1', updatedAt: AT, name: 'Svelte', rate: 40, currency: 'USD', openCollective: false }
	],
	// Nothing on the 8th and 7th, so dragging opens both between the 9th and the 6th.
	entries: [
		entry('2026-12-10', '09:00', '10:00', 'Alpha'),
		entry('2026-12-10', '11:00', '12:00', 'Beta'),
		entry('2026-12-09', '09:00', '10:00', 'Gamma'),
		entry('2026-12-06', '09:00', '10:00', 'Delta'),
		entry('2026-12-04', '09:00', '10:00', 'Epsilon'),
		entry('2026-12-03', '09:00', '10:00', 'Zeta'),
		entry('2026-12-02', '09:00', '10:00', 'Eta'),
		entry('2026-12-01', '09:00', '10:00', 'Theta')
	]
} as unknown as WorkLogData;

test.beforeEach(async ({ page }) => {
	await page.clock.setFixedTime(new Date(AT));
	// Tall enough that no drag comes near an edge, where the page scrolls itself.
	await page.setViewportSize({ width: 1280, height: 1600 });
	await page.goto('/privacy');
	await seed(page, LOG);
});

/** The button that drags an entry. */
const handleOf = (list: Page | Locator, text: string) =>
	list.locator('[data-day] > ul > li').filter({ hasText: text }).getByRole('button', {
		name: 'Drag to another day'
	});

/** The full log, opened over the page. */
async function openFullLog(page: Page) {
	await page.goto('/worklog?month=2026-12');
	await page.getByRole('link', { name: /View full work log/ }).click();
	return page.getByRole('dialog');
}

const announced = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });

/** Starts a keyboard drag, pressing space again where the page was not yet listening for it. */
async function pickUp(page: Page, handle: Locator) {
	await handle.focus();
	await expect(async () => {
		await page.keyboard.press('Space');
		await expect(page.locator('[data-dnd-placeholder]')).toHaveCount(1, { timeout: 1000 });
	}).toPass();
}

/** Presses the down arrow until the entry in hand is over a day. */
async function arrowTo(page: Page, day: Locator) {
	await expect(async () => {
		await page.keyboard.press('ArrowDown');
		await expect(day).toHaveClass(/outline-primary/, { timeout: 300 });
	}).toPass({ intervals: [0] });
}

/** Escape ends the drag and leaves the full log open, and the next one closes it. */
async function escapePutsBack(page: Page, panel: Locator) {
	await page.keyboard.press('Escape');
	await expect(announced(page, 'Put back.')).toBeAttached();
	// Long enough for the panel to have slid shut.
	await page.waitForTimeout(700);
	await expect(panel).toBeVisible();
	await page.mouse.up();
	await expect(panel.locator('[data-day="2026-12-10"]')).toContainText('Beta');
	await page.keyboard.press('Escape');
	await expect(panel).toBeHidden();
}

test('a keyboard drag names the days, and Escape ends it without closing the full log', async ({
	page
}) => {
	const panel = await openFullLog(page);
	await panel.getByRole('checkbox', { name: 'Select every entry on Thu, Dec 10' }).click();
	await pickUp(page, handleOf(panel, 'Beta'));
	await expect(announced(page, 'Picked up 2 entries.')).toBeAttached();
	await arrowTo(page, panel.locator('[data-day="2026-12-09"]'));
	await expect(announced(page, 'Over Wed, Dec 9.')).toBeAttached();
	await escapePutsBack(page, panel);
});

test('focus stays on an entry moved or put back with the keyboard', async ({ page }) => {
	await page.goto('/worklog?month=2026-12');
	const ninth = page.locator('[data-day="2026-12-09"]');
	await pickUp(page, handleOf(page, 'Beta'));
	await arrowTo(page, ninth);
	await page.keyboard.press('Space');
	await expect(ninth).toContainText('Beta');
	await expect(handleOf(page, 'Beta')).toBeFocused();

	await pickUp(page, handleOf(page, 'Beta'));
	await arrowTo(page, page.locator('[data-day="2026-12-06"]'));
	await page.keyboard.press('Escape');
	await expect(announced(page, 'Put back.')).toBeAttached();
	// Until the entry is back in the list it still has the focus it had in hand.
	await expect(page.locator('[data-dnd-placeholder]')).toHaveCount(0);
	await expect(handleOf(page, 'Beta')).toBeFocused();
});

test('each arrow takes an entry one day on, with its name in view on a short screen', async ({
	page
}) => {
	// An open iPhone Duo on its side.
	await page.setViewportSize({ width: 951, height: 585 });
	await page.goto('/worklog?month=2026-12');
	await pickUp(page, handleOf(page, 'Alpha'));
	const days = ['Wed, Dec 9', 'Tue, Dec 8', 'Mon, Dec 7', 'Sun, Dec 6', 'Sat, Dec 5', 'Fri, Dec 4'];
	const inHand = page.getByRole('listitem').filter({ hasText: 'Alpha' }).last();
	for (const day of days) {
		await page.keyboard.press('ArrowDown');
		await expect(announced(page, `Over ${day}.`)).toBeAttached();
		const name = page.locator('[class*="outline-primary"] h3');
		await expect(name).toContainText(day);
		await expect(name).toBeInViewport({ ratio: 1 });
		await expect(async () => {
			const held = (await inHand.boundingBox())!;
			const { y, height } = (await name.boundingBox())!;
			expect(held.y - y - height).toBeGreaterThanOrEqual(0);
			expect(held.y - y - height).toBeLessThan(20);
		}).toPass({ timeout: 2000 });
	}
	await page.keyboard.press('ArrowUp');
	await expect(announced(page, 'Over Sat, Dec 5.')).toBeAttached();
	await page.keyboard.press('Space');
	await expect(page.locator('[data-day="2026-12-05"]')).toContainText('Alpha');
	await expect(handleOf(page, 'Alpha')).toBeFocused();
});

test('the arrows keep each day in view in the drawer, past its end and under ticked entries', async ({
	page
}) => {
	// A phone, whose drawer opens partway, and a month starting with two days with nothing logged.
	await page.setViewportSize({ width: 382, height: 580 });
	await seed(page, { ...LOG, entries: LOG.entries.filter(({ date }) => date > '2026-12-02') });
	const panel = await openFullLog(page);
	await panel.getByRole('checkbox', { name: 'Select every entry on Thu, Dec 10' }).click();
	await pickUp(page, handleOf(panel, 'Beta'));
	const name = panel.locator('[class*="outline-primary"] h3');
	for (let day = 9; day >= 1; day--) {
		await page.keyboard.press('ArrowDown');
		await expect(name).toContainText(`Dec ${day}`);
	}
	await expect(name).toBeInViewport({ ratio: 1 });
	const row = (await panel
		.getByRole('button', { name: 'Clear selection' })
		.locator('xpath=ancestor::*[@data-slot="card-header"]')
		.boundingBox())!;
	for (let day = 2; day <= 9; day++) {
		await page.keyboard.press('ArrowUp');
		await expect(name).toContainText(`Dec ${day}`);
		await expect
			.poll(async () => (await name.boundingBox())!.y)
			.toBeGreaterThanOrEqual(row.y + row.height);
	}
});

for (const { month, today, day, entries, link } of [
	{
		month: 'this month',
		today: AT,
		day: '2026-12-06',
		entries: LOG.entries,
		link: /View full work log/
	},
	{
		month: 'the month before',
		today: '2026-12-01T12:00:00',
		day: '2026-11-27',
		entries: [
			entry('2026-12-01', '09:00', '10:00', 'Alpha'),
			entry('2026-11-30', '09:00', '10:00', 'Gamma')
		],
		link: 'November'
	}
]) {
	test(`focus goes to the link to the rest when an entry lands under the cut in ${month}`, async ({
		page
	}) => {
		// Dragged from the morning, so it lands under the day's later entries.
		const later = Array.from({ length: 8 }, (_, index) =>
			entry(day, `${index + 12}:00`, `${index + 12}:45`, `Later ${index}`)
		);
		await page.clock.setFixedTime(new Date(today));
		await seed(page, { ...LOG, entries: [...entries, ...later] } as WorkLogData);
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto('/worklog?month=2026-12');
		const busy = page.locator(`[data-day="${day}"]`);
		await pickUp(page, handleOf(page, 'Alpha'));
		await arrowTo(page, busy);
		await page.keyboard.press('Space');
		await expect(busy).toContainText('Alpha');
		await expect(page.getByRole('link', { name: link })).toBeFocused();
	});
}

test('Escape ends a mouse drag without closing the full log', async ({ page }) => {
	const panel = await openFullLog(page);
	await handleOf(panel, 'Beta').hover();
	await page.mouse.down();
	const ninth = panel.locator('[data-day="2026-12-09"]');
	const day = (await ninth.boundingBox())!;
	await page.mouse.move(day.x + 100, day.y + day.height / 2, { steps: 8 });
	await expect(ninth).toHaveClass(/outline-primary/);
	await escapePutsBack(page, panel);
});

test('an empty day takes an entry after it has closed and opened again', async ({ page }) => {
	await page.goto('/worklog?month=2026-12');
	const handle = await handleOf(page, 'Beta').boundingBox();
	const ninth = page.locator('[data-day="2026-12-09"]');
	const empty = page
		.getByRole('listitem')
		.filter({ has: page.getByText('Mon, Dec 7') })
		.last();
	const x = handle!.x + 100;
	const moveTo = (y: number) => page.mouse.move(x, y, { steps: 8 });
	await page.mouse.move(handle!.x + 10, handle!.y + 10);
	await page.mouse.down();
	for (let pass = 0; pass < 2; pass++) {
		const day = (await ninth.boundingBox())!;
		await moveTo(day.y + day.height / 2);
		await expect(empty).not.toBeInViewport();
		await moveTo(day.y + day.height);
		await expect(empty).toBeInViewport({ ratio: 1 });
		// As long as a hand takes: dnd-kit measures the days that moved a little late.
		await page.waitForTimeout(300);
	}
	const day = (await empty.boundingBox())!;
	await moveTo(day.y + day.height / 2);
	await expect(empty).toHaveClass(/outline-dashed/);
	await page.mouse.up();
	await expect(page.locator('[data-day="2026-12-07"]')).toContainText('Beta');
});
