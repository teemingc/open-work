import { expect, test, type Page } from '@playwright/test';
import type { WorkLogData } from '../src/lib/worklog';

const AT = '2026-12-10T12:00:00';

const entry = ({
	date,
	clientId,
	start,
	end,
	text
}: {
	date: string;
	clientId: string;
	start: string;
	end: string;
	text: string;
}) => ({
	id: `${date}-${start}`,
	updatedAt: AT,
	date,
	clientId,
	start,
	end,
	items: [{ kind: 'task' as const, text }]
});

/**
 * A log whose months differ in everything that once set a card's height: December is under way
 * with long days for two clients and two holidays, November is over with one client, October and
 * September are empty, August touches six weeks, and February 2026 touches four and has no
 * holiday. No holiday's name is long enough to wrap, which still makes the pace card a line taller.
 */
const LOG = {
	version: 1,
	updatedAt: AT,
	hoursPerDay: 8,
	replaceHolidays: true,
	deductions: [],
	invoices: [],
	hiddenTasks: [],
	deleted: [],
	settings: {
		organization: '',
		repositories: [],
		hourlyRate: 0,
		currency: 'USD',
		collectiveSlug: ''
	},
	clients: [
		{ id: 'c1', updatedAt: AT, name: 'Svelte', rate: 40, currency: 'USD', openCollective: false },
		{ id: 'c2', updatedAt: AT, name: 'Zenos', rate: 50, currency: 'USD', openCollective: false }
	],
	holidays: [
		{ date: '2026-11-10', name: 'Example Heritage Day', updatedAt: AT },
		{ date: '2026-11-13', name: 'Example State Day', updatedAt: AT },
		{ date: '2026-12-11', name: 'Example Founders Day', updatedAt: AT },
		{ date: '2026-12-25', name: 'Christmas Day', updatedAt: AT }
	],
	entries: [
		entry({ date: '2026-12-02', clientId: 'c1', start: '16:00', end: '18:00', text: 'Review' }),
		entry({ date: '2026-12-02', clientId: 'c2', start: '13:00', end: '15:30', text: 'Planning' }),
		entry({ date: '2026-12-02', clientId: 'c1', start: '09:00', end: '12:00', text: 'Triage' }),
		entry({ date: '2026-12-01', clientId: 'c2', start: '19:00', end: '21:00', text: 'Review' }),
		entry({ date: '2026-12-01', clientId: 'c1', start: '09:30', end: '17:00', text: 'Meeting' }),
		entry({ date: '2026-11-03', clientId: 'c1', start: '09:30', end: '17:00', text: 'Meeting' }),
		entry({ date: '2026-08-04', clientId: 'c2', start: '09:00', end: '10:00', text: 'Call' }),
		entry({ date: '2026-02-03', clientId: 'c1', start: '09:00', end: '17:00', text: 'Docs' })
	]
} as unknown as WorkLogData;

/** Puts the log in IndexedDB, where the page that opens next reads it from. */
function seed(page: Page, log = LOG) {
	return page.evaluate(async (log) => {
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			const request = indexedDB.open('open-work', 1);
			request.onupgradeneeded = () => request.result.createObjectStore('worklog');
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
		await new Promise<void>((resolve, reject) => {
			const transaction = db.transaction('worklog', 'readwrite');
			transaction.objectStore('worklog').put(log, 'log');
			transaction.oncomplete = () => resolve();
			transaction.onerror = () => reject(transaction.error);
		});
		db.close();
	}, log);
}

/** How far down the page each of its cards starts and how tall it is, by its title. */
function cards(page: Page) {
	return page.evaluate(() => {
		const main = document.querySelector('#main')!.getBoundingClientRect().top;
		return Object.fromEntries(
			[...document.querySelectorAll('#main [data-slot="card"]')].map((card) => {
				const title = card.querySelector('[data-slot="card-title"]')?.textContent?.trim();
				const { top, height } = card.getBoundingClientRect();
				return [title ?? 'Month', [Math.round(top - main), Math.round(height)]];
			})
		);
	});
}

/** The month before, as "YYYY-MM". */
function before(month: string) {
	const [year, index] = month.split('-').map(Number);
	return index === 1 ? `${year - 1}-12` : `${year}-${String(index - 1).padStart(2, '0')}`;
}

// The iPhone Duo's Safari viewports, then a desktop.
const VIEWPORTS = [
	[382, 580],
	[385, 571],
	[594, 368],
	[669, 867],
	[951, 585],
	[1280, 800]
];

for (const [width, height] of VIEWPORTS) {
	test(`the work log's cards stay where they are from month to month at ${width} × ${height}`, async ({
		page
	}) => {
		await page.clock.setFixedTime(new Date(AT));
		await page.setViewportSize({ width, height });
		await page.goto('/privacy');
		await seed(page);
		await page.goto('/worklog?month=2026-12');
		await expect(page.getByRole('heading', { name: 'Hours each week' })).toBeVisible();

		const december = await cards(page);
		expect(Object.keys(december)).toEqual([
			'Month',
			'Log time',
			'Days logged',
			'Pace',
			'Take-home',
			'Hours each day',
			'Hours each week'
		]);

		// Down the page, where a shorter month once pulled the window back up. A window too short for
		// the month control to float has it in the title's row, and is scrolled back there to reach it.
		const previous = page.getByRole('link', { name: 'Previous month' });
		await page.getByRole('heading', { name: 'Hours each week' }).scrollIntoViewIfNeeded();
		await previous.scrollIntoViewIfNeeded();
		const scrolled = await page.evaluate(() => scrollY);

		// Back through November, the empty months and August to February.
		for (const month of [
			'2026-11',
			'2026-10',
			'2026-09',
			'2026-08',
			'2026-07',
			'2026-06',
			'2026-05',
			'2026-04',
			'2026-03',
			'2026-02'
		]) {
			await previous.click();
			await expect(page).toHaveURL(new RegExp(`month=${month}$`));
			// The address changes before the page is drawn again, and the link then leads a month on.
			await expect(previous).toHaveAttribute('href', new RegExp(`month=${before(month)}$`));
			expect(await cards(page), month).toEqual(december);
			expect(await page.evaluate(() => scrollY), month).toBe(scrolled);
		}
	});
}

for (const [width, height] of VIEWPORTS) {
	test(`a long day under a short one runs to the card's edge at ${width} × ${height}`, async ({
		page
	}) => {
		// One entry today and nine yesterday: left out for not fitting whole, yesterday left most of
		// the card empty under today, as if nothing had been logged before it.
		const hours = Array.from({ length: 9 }, (_, hour) => String(hour + 9).padStart(2, '0'));
		const log = {
			...LOG,
			holidays: [],
			entries: [
				entry({ date: '2026-12-10', clientId: 'c1', start: '17:00', end: '18:00', text: 'Review' }),
				...hours.map((hour) =>
					entry({
						date: '2026-12-09',
						clientId: 'c1',
						start: `${hour}:00`,
						end: `${hour}:45`,
						text: `Task at ${hour}`
					})
				)
			]
		} as WorkLogData;
		await page.clock.setFixedTime(new Date(AT));
		await page.setViewportSize({ width, height });
		await page.goto('/privacy');
		await seed(page, log);
		await page.goto('/worklog?month=2026-12');

		const yesterday = page.locator('[data-day="2026-12-09"]');
		await expect(yesterday).toBeVisible();
		await expect(page.getByRole('link', { name: 'View full work log' })).toBeVisible();
		// The list runs to the card's edge and fades there, and the link counts the entries cut by it.
		const { room, fade, rows } = await yesterday.evaluate((day) => {
			const list = day.parentElement!;
			const top = list.getBoundingClientRect().top;
			return {
				room: list.clientHeight,
				fade: list.style.maskImage,
				rows: [...day.querySelectorAll(':scope > ul > li')].map((row) => ({
					start: row.getBoundingClientRect().top - top,
					end: row.getBoundingClientRect().bottom - top
				}))
			};
		});
		const cut = rows.filter((row) => row.end > room + 0.5);
		expect(cut.length).toBeGreaterThan(0);
		expect(cut.length).toBeLessThan(rows.length);
		expect(cut[0].start).toBeLessThanOrEqual(room + 1);
		expect(fade).toContain('linear-gradient');
		await expect(page.getByRole('link', { name: 'View full work log' })).toContainText(
			`${cut.length} more entr`
		);
	});
}
