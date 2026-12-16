// Screenshot a page as an installed iPhone Duo held upright would lay it out.
// node duo.mjs <url> <out.png> [--height <px>] [--seed <worklog.json>] [--full]
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: {
		height: { type: 'string', default: '667' },
		seed: { type: 'string' },
		full: { type: 'boolean', default: false }
	}
});
const [url, out] = positionals;
if (!url || !out) {
	console.error(
		'usage: node duo.mjs <url> <out.png> [--height <px>] [--seed <file.json>] [--full]'
	);
	process.exit(1);
}

// Claude's cloud container keeps its one Chromium here, whatever version the project pins.
const CLOUD_CHROMIUM = '/opt/pw-browsers/chromium';
const browser = await chromium.launch(
	existsSync(CLOUD_CHROMIUM) ? { executablePath: CLOUD_CHROMIUM } : {}
);
const context = await browser.newContext({
	viewport: { width: 458, height: Number(values.height) },
	deviceScaleFactor: 2,
	hasTouch: true,
	isMobile: true
});
const page = await context.newPage();

if (values.seed) {
	// The app creates its database on first load, so load once, write the log, then load again.
	const log = JSON.parse(await readFile(values.seed, 'utf8'));
	await page.goto(url, { waitUntil: 'networkidle' });
	await page.evaluate(
		(log) =>
			new Promise((resolve, reject) => {
				const open = indexedDB.open('open-work');
				open.onerror = () => reject(open.error);
				open.onsuccess = () => {
					const tx = open.result.transaction('worklog', 'readwrite');
					tx.objectStore('worklog').put(log, 'log');
					tx.oncomplete = () => resolve(undefined);
					tx.onerror = () => reject(tx.error);
				};
			}),
		log
	);
}

await page.addInitScript(() => {
	const apply = () => {
		const root = document.documentElement;
		root.style.setProperty('--page-inset-right', '0px');
		root.style.setProperty('--bar-inset-right', '83px');
		const clock = document.createElement('div');
		clock.style.cssText =
			'position:fixed;right:0;top:60px;width:83px;height:98px;z-index:2147483647;' +
			'background:rgb(255 0 0 / 0.35);outline:1px solid red;pointer-events:none';
		document.body.append(clock);
	};
	document.addEventListener('DOMContentLoaded', apply);
});
await page.goto(url, { waitUntil: 'networkidle' });
await page.screenshot({ path: out, fullPage: values.full });
await browser.close();
console.log(out);
