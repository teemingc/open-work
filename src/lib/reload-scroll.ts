const KEY = 'reload:scroll';

/** Whether a page has already been offered the scroll kept from before this load. */
let offered = false;

/**
 * Keeps the scroll of a page that waits on the work log. SvelteKit puts the scroll back on a
 * reload before the log arrives from IndexedDB, while the shorter skeleton is showing, so the
 * page can't reach it: call this from `onMount`, then `restore` once the page is drawn. Only the
 * page that was loaded gets its scroll back, and only once, so later visits in the same tab start
 * at the top. A page hidden and shown again is put back where it was too, once, as an iPhone
 * brings the installed app back from another app some 100 to 200px higher.
 */
export function keepReloadScroll(): { restore(): void; stop(): void } {
	const saved = offered ? null : sessionStorage.getItem(KEY);
	offered = true;
	const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];

	/** Where the page was when it was hidden. */
	let hidden: { x: number; y: number } | undefined;

	function save() {
		sessionStorage.setItem(KEY, JSON.stringify({ href: location.href, x: scrollX, y: scrollY }));
	}
	function onVisibility() {
		if (document.visibilityState === 'hidden') {
			hidden = { x: scrollX, y: scrollY };
			save();
		} else if (hidden) {
			scrollTo(hidden.x, hidden.y);
		}
	}
	addEventListener('pagehide', save);
	document.addEventListener('visibilitychange', onVisibility);

	return {
		restore() {
			if (!saved || !navigation || navigation.type === 'navigate') return;
			const { href, x, y } = JSON.parse(saved);
			if (href === location.href && href === navigation.name) scrollTo(x, y);
		},
		stop() {
			removeEventListener('pagehide', save);
			document.removeEventListener('visibilitychange', onVisibility);
		}
	};
}
