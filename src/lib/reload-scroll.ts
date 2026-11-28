const KEY = 'reload:scroll';
/** How long after the installed app was left that opening it again counts as coming back to it. */
const RESUME_MS = 30 * 60 * 1000;
/** How long the page is given to reach its full height. */
const SETTLE_MS = 3000;
/** When a page just shown again is looked at once more, in case the browser moves it late. */
const RESUME_CHECKS = [100, 400];

interface Saved {
	href: string;
	x: number;
	y: number;
	at: number;
}

/** Whether a page has already been offered the scroll kept from before this load. */
let offered = false;

function read(storage: Storage): Saved | undefined {
	try {
		const saved = storage.getItem(KEY);
		return saved ? JSON.parse(saved) : undefined;
	} catch {
		// Storage blocked or not ours: nothing was kept.
		return undefined;
	}
}

/**
 * Keeps the scroll over a reload for a page that waits on the work log. SvelteKit puts the scroll
 * back before the log arrives from IndexedDB, while the shorter skeleton is showing, so the page
 * can't reach it. The scroll is kept as the page is hidden as well as when it unloads, because iOS
 * drops a home-screen app left in the background without unloading it, and loads it again on the
 * way back: as a reload, or from the start, which only localStorage outlives. Call from `onMount`,
 * then `restore` once the page is drawn. Only the page that was loaded gets its scroll back, and
 * only once, so later visits in the same tab start at the top. A page hidden and shown again
 * without a load in between is also put back where it was.
 */
export function keepReloadScroll(): { restore(): void; stop(): void } {
	const installed = matchMedia('(display-mode: standalone)').matches;
	const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
	let saved: Saved | undefined;
	if (!offered && navigation) {
		const reloaded = navigation.type === 'navigate' ? undefined : read(sessionStorage);
		const resumed = installed ? read(localStorage) : undefined;
		saved = reloaded ?? (resumed && Date.now() - resumed.at < RESUME_MS ? resumed : undefined);
		if (saved?.href !== location.href || saved.href !== navigation.name) saved = undefined;
	}
	offered = true;

	function save() {
		const value = JSON.stringify({
			href: location.href,
			x: scrollX,
			y: scrollY,
			at: Date.now()
		} satisfies Saved);
		try {
			sessionStorage.setItem(KEY, value);
			if (installed) localStorage.setItem(KEY, value);
		} catch {
			// Storage blocked or full: the page opens at the top.
		}
	}
	let settled = () => {};

	/**
	 * Puts the scroll back, then again at each of `again`: as the page grows, when it has just
	 * loaded, or a few moments later, when it has just been shown. Never because the page scrolled,
	 * which would fight a finger, and not at all once you touch, wheel or type. Charts and the
	 * rest of a long list are drawn after the page, and Safari does not hold the scroll in place
	 * as the page grows.
	 */
	function hold({ x, y }: { x: number; y: number }, again: 'growth' | number[]) {
		settled();
		const put = () => {
			if (scrollX !== x || scrollY !== y) scrollTo(x, y);
		};
		put();
		const observer = again === 'growth' ? new ResizeObserver(put) : undefined;
		observer?.observe(document.body);
		const timers = (again === 'growth' ? [] : again).map((ms) => setTimeout(put, ms));
		const end = setTimeout(() => settled(), SETTLE_MS);
		// Caught on their way down to the page, so nothing on it can keep one from being heard.
		const taken = ['touchstart', 'touchmove', 'wheel', 'keydown', 'pointerdown'] as const;
		const options = { capture: true, passive: true };
		settled = () => {
			observer?.disconnect();
			for (const timer of [...timers, end]) clearTimeout(timer);
			for (const type of taken) removeEventListener(type, settled, options);
			settled = () => {};
		};
		for (const type of taken) addEventListener(type, settled, options);
	}

	/** Where the page was when it was hidden, while it stays loaded. */
	let hidden: { x: number; y: number } | undefined;

	// An iPhone brings the installed app back from another app without loading it again, but with
	// the page some 100 to 200px higher, so it is put back where it was left.
	function onVisibility() {
		if (document.visibilityState === 'hidden') {
			settled();
			hidden = { x: scrollX, y: scrollY };
			save();
		} else if (hidden) {
			hold(hidden, RESUME_CHECKS);
		}
	}
	addEventListener('pagehide', save);
	document.addEventListener('visibilitychange', onVisibility);

	return {
		restore() {
			if (!saved) return;
			hold(saved, 'growth');
			saved = undefined;
		},
		stop() {
			settled();
			removeEventListener('pagehide', save);
			document.removeEventListener('visibilitychange', onVisibility);
		}
	};
}
