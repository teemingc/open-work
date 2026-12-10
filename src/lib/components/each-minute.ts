import { on } from 'svelte/events';
import { createSubscriber } from 'svelte/reactivity';

/** Read to be told of each new minute, and of coming back to the tab, where a timer may be late. */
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
	untilNextMinute();
	const off = on(document, 'visibilitychange', update);
	return () => {
		clearTimeout(timer);
		off();
	};
});
