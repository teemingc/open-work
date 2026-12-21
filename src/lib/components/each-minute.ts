import { on } from 'svelte/events';
import { createSubscriber } from 'svelte/reactivity';

/**
 * Read to be told of each new minute while the page is in view, and of coming back to it. No timer
 * runs while the page is hidden, so a tab left in the background does not wake the device.
 */
export const eachMinute = createSubscriber((update) => {
	let timer: ReturnType<typeof setTimeout>;
	function untilNextMinute() {
		timer = setTimeout(
			() => {
				update();
				untilNextMinute();
			},
			60_000 - (Date.now() % 60_000)
		);
	}
	if (!document.hidden) untilNextMinute();
	const off = on(document, 'visibilitychange', () => {
		clearTimeout(timer);
		if (document.hidden) return;
		update();
		untilNextMinute();
	});
	return () => {
		clearTimeout(timer);
		off();
	};
});
