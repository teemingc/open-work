import { cached, type Cached } from '#lib/server/cache.js';
import { dominantColor, logoTone, type LogoTint } from './logo-color';

/** A logo's address names one version of it, so its colour never changes; a month keeps the store tidy. */
const KEPT_MS = 30 * 24 * 60 * 60 * 1000;

/** Small enough to read quickly, and plenty to tell which colour there is most of. */
const SIZE = 24;

const MAX_BYTES = 512 * 1024;

const MAX_LOADERS = 50;

/** A logo that gives no colour, as light as the card it is shown on. */
const NO_TINT: LogoTint = { color: null, tone: 1 };

const loaders = new Map<string, Cached<LogoTint>>();

/**
 * Reads the logo's pixels by drawing it small, as the share image draws logos. Open Collective's
 * images do not allow a page on another site to read them, so the browser cannot do this itself.
 */
async function readTint(imageUrl: string): Promise<LogoTint> {
	const response = await fetch(imageUrl, {
		headers: { Accept: 'image/png, image/jpeg' },
		signal: AbortSignal.timeout(3000)
	});
	const type = response.headers.get('content-type')?.split(';')[0].trim();
	if (!response.ok || (type !== 'image/png' && type !== 'image/jpeg')) {
		throw new Error(`No logo at ${imageUrl}`);
	}
	// Not downloaded at all when it says it is too big, rather than read whole and dropped.
	if (Number(response.headers.get('content-length')) > MAX_BYTES) {
		await response.body?.cancel();
		return NO_TINT;
	}
	const bytes = Buffer.from(await response.arrayBuffer());
	if (bytes.length > MAX_BYTES) return NO_TINT;
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}"><image width="${SIZE}" height="${SIZE}" href="data:${type};base64,${bytes.toString('base64')}"/></svg>`;
	// Loaded here, as Node can't load the Worker build's WebAssembly when SvelteKit analyses the build.
	const { Resvg } = await import('@cf-wasm/resvg');
	const drawn = (await Resvg.async(svg)).render();
	return { color: dominantColor(drawn.pixels), tone: logoTone(drawn.pixels) };
}

/**
 * The colour the logo at `imageUrl` has most of and how light it is as a whole, or no colour when
 * it cannot be read just now, which is not kept, so it is tried again.
 */
export async function logoTint(imageUrl: string | null): Promise<LogoTint> {
	if (!imageUrl?.startsWith('https://images.opencollective.com/')) return NO_TINT;
	let loader = loaders.get(imageUrl);
	if (!loader) {
		if (loaders.size >= MAX_LOADERS) loaders.delete(loaders.keys().next().value!);
		loader = cached({
			key: `logo-tint:v1:${imageUrl}`,
			maxAgeMs: KEPT_MS,
			load: () => readTint(imageUrl)
		});
		loaders.set(imageUrl, loader);
	}
	try {
		return await loader();
	} catch {
		return NO_TINT;
	}
}
