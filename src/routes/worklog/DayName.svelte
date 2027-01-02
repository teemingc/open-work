<script lang="ts" module>
	import { parseIsoDate } from '#lib/format.js';

	const dayFormat = new Intl.DateTimeFormat('en', {
		weekday: 'short',
		day: 'numeric',
		month: 'short'
	});

	/** "Wed, Nov 18". */
	export const formatDay = (date: string) => dayFormat.format(parseIsoDate(date));

	/** A day without its month, like "Wed 18", for a list too narrow for the date beside the total. */
	function shortDay(date: string) {
		const parts = dayFormat.formatToParts(parseIsoDate(date));
		const part = (type: string) => parts.find((p) => p.type === type)?.value;
		return `${part('weekday')} ${part('day')}`;
	}
</script>

<script lang="ts">
	let { date }: { date: string } = $props();
</script>

<!--
	A day's date on one line. In a list under 15rem, where "Wed, Nov 18" does not fit beside the day's
	total, it drops the month, which the month control above the list names. Screen readers still read
	the whole date.
-->
<span class="font-medium whitespace-nowrap tabular-nums">
	<span class="@max-[15rem]/entries:sr-only">{formatDay(date)}</span>
	<span class="@min-[15rem]/entries:hidden" aria-hidden="true">{shortDay(date)}</span>
</span>
