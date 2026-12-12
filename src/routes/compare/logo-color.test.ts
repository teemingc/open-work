import { describe, expect, it } from 'vitest';
import { dominantColor, logoTone, pickColors } from './logo-color';

/** Pixels of each colour, `count` of them, as red, green, blue and alpha bytes. */
function pixels(...runs: [rgba: [number, number, number, number], count: number][]): Uint8Array {
	return new Uint8Array(runs.flatMap(([rgba, count]) => Array(count).fill(rgba).flat()));
}

describe('dominantColor', () => {
	it('takes the colour a logo has most of, not its white, black or clear parts', () => {
		const logo = pixels(
			[[255, 62, 0, 255], 40],
			[[255, 255, 255, 255], 60],
			[[0, 0, 0, 255], 60],
			[[0, 200, 0, 0], 100]
		);
		expect(dominantColor(logo)).toBe('#ff3e00');
	});

	it('prefers a vivid mark to more of a dull ground', () => {
		const logo = pixels([[110, 90, 80, 255], 60], [[60, 40, 230, 255], 40]);
		expect(dominantColor(logo)).toBe('#3c28e6');
	});

	it('takes the most common shade of that colour rather than a blend of its shades', () => {
		const logo = pixels([[75, 50, 195, 255], 60], [[128, 128, 242, 255], 30]);
		expect(dominantColor(logo)).toBe('#4b32c3');
	});

	it('has no colour for a black and white logo, or one with a speck of colour', () => {
		expect(dominantColor(pixels([[0, 0, 0, 255], 50], [[255, 255, 255, 255], 50]))).toBeNull();
		expect(dominantColor(pixels([[20, 20, 20, 255], 99], [[255, 0, 0, 255], 1]))).toBeNull();
		expect(dominantColor(new Uint8Array())).toBeNull();
	});
});

describe('logoTone', () => {
	it('is how light the whole logo is, with what shows through as white', () => {
		expect(logoTone(pixels([[0, 0, 0, 255], 3], [[255, 255, 255, 255], 1]))).toBe(0.25);
		expect(logoTone(pixels([[0, 0, 0, 0], 4]))).toBe(1);
	});
});

describe('pickColors', () => {
	const clamped = 'clamp(var(--compare-l-min), l, var(--compare-l-max))';
	const fromLogo = (hex: string, lightness = clamped) => `oklch(from ${hex} ${lightness} c h)`;
	const logo = (color: string | null, tone = 0.5) => ({ color, tone });
	const none = logo(null);

	it("uses each logo's colour when they are unlike each other", () => {
		expect(pickColors([logo('#ff3e00'), logo('#4b32c3')])).toEqual([
			fromLogo('#ff3e00'),
			fromLogo('#4b32c3')
		]);
	});

	it('shades two logos of one hue by how dark each logo is, not its colour', () => {
		// Vite's violet is the lighter colour but sits on black; ESLint's indigo sits on white.
		expect(pickColors([logo('#9855fd', 0.15), logo('#4b32c3', 0.8)])).toEqual([
			fromLogo('#9855fd', 'var(--compare-l-min)'),
			fromLogo('#4b32c3', 'var(--compare-l-max)')
		]);
	});

	it('gives a logo with no colour the spare furthest in lightness when every spare hue is in use', () => {
		// Svelte, SolidJS, Astro, Nuxt and Nest: Astro took a green beside Nuxt's rather than the navy.
		const colors = pickColors([
			logo('#ff3e00', 0.7),
			logo('#4f88c6'),
			none,
			logo('#00dc82'),
			logo('#e0234e', 0.9)
		]);
		expect(colors[2]).toBe('var(--compare-5)');
	});

	it('gives a spare colour to a logo with none, to one as dark as another of its hue, and to a third of a hue', () => {
		expect(pickColors([logo('#4b32c3'), logo('#6a3df0'), none])).toEqual([
			fromLogo('#4b32c3'),
			'var(--compare-1)',
			'var(--compare-2)'
		]);
		expect(pickColors([logo('#9855fd', 0.15), logo('#4b32c3', 0.8), logo('#6a3df0', 0.5)])[2]).toBe(
			'var(--compare-1)'
		);
	});

	it('skips a spare colour that is too like a logo', () => {
		// Orange is too like the amber spare, so the navy is taken before it.
		expect(pickColors([logo('#ff3e00'), none, none, none, none])).toEqual([
			fromLogo('#ff3e00'),
			'var(--compare-1)',
			'var(--compare-2)',
			'var(--compare-3)',
			'var(--compare-5)'
		]);
	});
});
