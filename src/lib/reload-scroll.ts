const KEY = 'reload:scroll';

/** Whether a page has already been offered the scroll kept from before this load. */
let offered = false;

/** Where the page was when it was hidden. */
let hidden: { x: number; y: number } | undefined;

/*
 * Keeps the scroll of a page that waits on the work log. SvelteKit puts the scroll back on a
 * reload before the log arrives from IndexedDB, while the shorter skeleton is showing, so the
 * page can't reach it. Such a page calls `restoreReloadScroll` from `onMount`, once it is drawn,
 * and listens with `<svelte:window onpagehide={saveScroll} />` and
 * `<svelte:document onvisibilitychange={keepHiddenScroll} />`.
 */

/** Notes where the page is, for the reload that may follow. */
export function saveScroll() {
	sessionStorage.setItem(KEY, JSON.stringify({ href: location.href, x: scrollX, y: scrollY }));
}

/**
 * Puts a page hidden and shown again back where it was, as an iPhone brings the installed app
 * back from another app some 100 to 200px higher.
 */
export function keepHiddenScroll() {
	if (document.visibilityState === 'hidden') {
		hidden = { x: scrollX, y: scrollY };
		saveScroll();
	} else if (hidden) {
		scrollTo(hidden.x, hidden.y);
	}
}

/**
 * Puts the page back where it was before a reload. Only the page that was loaded gets its scroll
 * back, and only once, so later visits in the same tab start at the top.
 */
export function restoreReloadScroll() {
	const saved = offered ? null : sessionStorage.getItem(KEY);
	offered = true;
	// A page that arrives later was not hidden where the last one was.
	hidden = undefined;
	const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
	if (!saved || !navigation || navigation.type === 'navigate') return;
	const { href, x, y } = JSON.parse(saved);
	if (href === location.href && href === navigation.name) scrollTo(x, y);
}
