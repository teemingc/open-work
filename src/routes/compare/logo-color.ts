/** A collective's colour on the comparison, taken from its logo where that tells it apart. */

/**
 * The colours for collectives whose logo gives none, or one too like another's, with each one's
 * hue and lightness in the light theme, the only one the app has.
 */
const FALLBACKS = [
	{ color: 'var(--compare-1)', hue: 218, lightness: 0.56 },
	{ color: 'var(--compare-2)', hue: 343, lightness: 0.65 },
	{ color: 'var(--compare-3)', hue: 156, lightness: 0.52 },
	{ color: 'var(--compare-4)', hue: 26, lightness: 0.56 },
	{ color: 'var(--compare-5)', hue: 222, lightness: 0.3 }
];

/** Hues closer than this read as the same colour on a line or a bar, unless one is drawn darker. */
const TOO_CLOSE = 30;

/** How much darker, from 0 to 1, one logo must be than another for the two to be shaded apart. */
const CLEARLY_DARKER = 0.1;

/** The lightness a logo's colour is kept within, as `--compare-l-min` and `--compare-l-max` are set. */
const LIGHTNESS = { min: 0.4, max: 0.66 };

/** How many slices the colour wheel is cut into to find the hue a logo has most of. */
const HUE_BINS = 18;

/** The hue of a colour from 0 to 360, and how far apart its strongest and weakest channels are. */
function hueOf({ r, g, b }: { r: number; g: number; b: number }): { hue: number; chroma: number } {
	const max = Math.max(r, g, b);
	const chroma = max - Math.min(r, g, b);
	if (chroma === 0) return { hue: 0, chroma };
	const sixth =
		max === r
			? ((g - b) / chroma + 6) % 6
			: max === g
				? (b - r) / chroma + 2
				: (r - g) / chroma + 4;
	return { hue: sixth * 60, chroma };
}

/** One shade of a hue: how many pixels have it, and their channels added up. */
interface Shade {
	count: number;
	r: number;
	g: number;
	b: number;
}

/**
 * The colour a logo has most of, as "#rrggbb", from its pixels as red, green, blue and alpha bytes.
 * Black, white and grey are no colour to tell a collective by, nor is what shows through, so they
 * are left out; a logo with little else, like Astro's white mark on black, gives `null`. Vivid
 * pixels count for more than dull ones, so a bright mark on a tinted ground wins.
 *
 * It is the most common shade of the hue there is most of, not all its shades blended: ESLint's
 * logo is an indigo with a paler one inside it, and the blend of the two is in neither.
 */
export function dominantColor(pixels: Uint8Array | Uint8ClampedArray): string | null {
	const bins = Array.from({ length: HUE_BINS }, () => ({
		weight: 0,
		shades: new Map<number, Shade>()
	}));
	let opaque = 0;
	let coloured = 0;
	for (let i = 0; i + 3 < pixels.length; i += 4) {
		if (pixels[i + 3] < 128) continue;
		opaque++;
		const r = pixels[i];
		const g = pixels[i + 1];
		const b = pixels[i + 2];
		const { hue, chroma } = hueOf({ r, g, b });
		const lightness = (Math.max(r, g, b) + Math.min(r, g, b)) / 510;
		if (chroma < 48 || lightness < 0.12 || lightness > 0.92) continue;
		coloured++;
		const bin = bins[Math.floor(hue / (360 / HUE_BINS)) % HUE_BINS];
		bin.weight += chroma;
		// Shades a few steps apart are one shade drawn with soft edges.
		const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
		let shade = bin.shades.get(key);
		if (!shade) bin.shades.set(key, (shade = { count: 0, r: 0, g: 0, b: 0 }));
		shade.count++;
		shade.r += r;
		shade.g += g;
		shade.b += b;
	}
	// A speck of colour on a grey logo is not its colour.
	if (opaque === 0 || coloured / opaque < 0.04) return null;
	const top = bins.reduce((best, bin) => (bin.weight > best.weight ? bin : best));
	const shade = [...top.shades.values()].reduce((best, shade) =>
		shade.count > best.count ? shade : best
	);
	const hex = (sum: number) =>
		Math.round(sum / shade.count)
			.toString(16)
			.padStart(2, '0');
	return `#${hex(shade.r)}${hex(shade.g)}${hex(shade.b)}`;
}

/**
 * How light a logo is as a whole, from 0 for black to 1 for white, counting what its colour leaves
 * out: Vite's violet sits on black and ESLint's indigo on white. What shows through counts as the
 * white card it is shown on.
 */
export function logoTone(pixels: Uint8Array | Uint8ClampedArray): number {
	let total = 0;
	let count = 0;
	for (let i = 0; i + 3 < pixels.length; i += 4) {
		const alpha = pixels[i + 3] / 255;
		const lightness =
			(Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) +
				Math.min(pixels[i], pixels[i + 1], pixels[i + 2])) /
			510;
		total += lightness * alpha + (1 - alpha);
		count++;
	}
	return count ? total / count : 1;
}

/** What a logo gives to colour its collective by. */
export interface LogoTint {
	/** The colour it has most of, as "#rrggbb", or null when it has none to speak of. */
	color: string | null;
	/** How light it is as a whole, from 0 to 1. */
	tone: number;
}

/** A colour's hue, and its lightness as drawn: OKLCH's, kept within what reads on the card. */
function describe(hex: string): { hue: number; lightness: number } {
	const value = parseInt(hex.slice(1), 16);
	const rgb = { r: value >> 16, g: (value >> 8) & 255, b: value & 255 };
	const linear = (channel: number) => {
		const c = channel / 255;
		return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	};
	const [r, g, b] = [linear(rgb.r), linear(rgb.g), linear(rgb.b)];
	const lightness =
		0.2104542553 * Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b) +
		0.793617785 * Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b) -
		0.0040720468 * Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
	return {
		hue: hueOf(rgb).hue,
		lightness: Math.min(LIGHTNESS.max, Math.max(LIGHTNESS.min, lightness))
	};
}

const apart = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

interface Used {
	hue: number;
	lightness: number;
}

/**
 * A colour for each collective, in the order given: its logo's, kept light or dark enough to read
 * on the card by `--compare-l-min` and `--compare-l-max`.
 *
 * Two logos of one hue are shaded apart by how dark each logo is as a whole, the darker logo drawn
 * as dark as a colour goes and the lighter as light: Vite's violet on black is drawn darker than
 * ESLint's indigo on white, though the indigo alone is the darker of the two. A logo with no
 * colour, a third of one hue, or two as dark as each other take the first spare colour of a hue
 * not in use, or failing that the spare furthest in lightness from the colours of its hue.
 */
export function pickColors(logos: LogoTint[]): string[] {
	const used: Used[] = [];
	/** The logos drawn in their own colour, by their place, for a later one of the same hue to find. */
	const drawn = new Map<number, Used & { shaded: boolean }>();
	const picked: (string | undefined)[] = [];
	const fromLogo = (
		hex: string,
		lightness = 'clamp(var(--compare-l-min), l, var(--compare-l-max))'
	) => `oklch(from ${hex} ${lightness} c h)`;

	logos.forEach(({ color: hex, tone }, index) => {
		if (!hex) return;
		const own = describe(hex);
		const alike = [...drawn].filter(([, other]) => apart(own.hue, other.hue) < TOO_CLOSE);
		if (alike.length === 0) {
			const color = { ...own, shaded: false };
			drawn.set(index, color);
			used.push(color);
			picked[index] = fromLogo(hex);
			return;
		}
		const [[otherIndex, other]] = alike;
		const otherLogo = logos[otherIndex];
		if (alike.length > 1 || other.shaded || Math.abs(tone - otherLogo.tone) < CLEARLY_DARKER)
			return;
		const darker = tone < otherLogo.tone;
		const shade = (dark: boolean) => (dark ? 'var(--compare-l-min)' : 'var(--compare-l-max)');
		other.lightness = darker ? LIGHTNESS.max : LIGHTNESS.min;
		other.shaded = true;
		picked[otherIndex] = fromLogo(otherLogo.color!, shade(!darker));
		const color = { hue: own.hue, lightness: darker ? LIGHTNESS.min : LIGHTNESS.max, shaded: true };
		drawn.set(index, color);
		used.push(color);
		picked[index] = fromLogo(hex, shade(darker));
	});

	const spare = [...FALLBACKS];
	return logos.map((_, index) => {
		const color = picked[index];
		if (color) return color;
		// A spare of a hue nobody has, or else the one drawn furthest in lightness from its likes.
		const unlike = spare.findIndex((color) =>
			used.every((other) => apart(color.hue, other.hue) >= TOO_CLOSE)
		);
		const gap = (color: Used) =>
			Math.min(
				...used
					.filter((other) => apart(color.hue, other.hue) < TOO_CLOSE)
					.map((other) => Math.abs(color.lightness - other.lightness))
			);
		const at =
			unlike >= 0
				? unlike
				: spare.reduce((best, color, i) => (gap(color) > gap(spare[best]) ? i : best), 0);
		const [fallback] = spare.splice(at, 1);
		used.push(fallback);
		return fallback.color;
	});
}
