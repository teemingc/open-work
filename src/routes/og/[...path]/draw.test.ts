import { createRequire } from 'node:module';
import { expect, it } from 'vitest';
import { h } from './draw';

// Loaded by Node itself, as Vitest takes satori's font reader, which is CommonJS, for a module.
const { satori }: typeof import('@cf-wasm/satori/node') = createRequire(import.meta.url)(
	'@cf-wasm/satori/node'
);

it('keeps padding inside the size of a card, so its text stays clear of the chart', async () => {
	const text = h('div', { style: { width: '100%', height: '100%', backgroundColor: 'red' } });
	const card = h(
		'div',
		{ style: { display: 'flex', width: '100%', height: '100%', padding: '10px 20px 50px' } },
		[text]
	);
	const svg = await satori(card, { width: 200, height: 100, fonts: [] });
	expect(svg).toMatch(/x="20" y="10" width="160" height="40"/);
});
