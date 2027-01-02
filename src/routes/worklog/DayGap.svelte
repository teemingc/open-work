<script lang="ts">
	import type { DaySummary } from '#lib/calendar.js';
	import { formatHours } from '#lib/format.js';
	import DayDrop from './DayDrop.svelte';
	import DayName from './DayName.svelte';

	let {
		band,
		empty,
		over,
		target,
		hidden = false
	}: {
		/** The id of the band's own drop zone. */
		band: string;
		/** The days with nothing logged that go here. */
		empty: DaySummary[];
		/** The drop zone the entry is over. */
		over?: string;
		/** The day it would land on. */
		target?: string;
		/** Under where the list is cut. */
		hidden?: boolean;
	} = $props();

	const open = $derived(over === band || empty.some((day) => day.date === over));
</script>

<!-- The line between two shown days while dragging, which opens the days with nothing logged there. -->
<DayDrop date={band} disabled={false} priority={3} pointer>
	{#snippet children(bandZone)}
		<li class={['relative', hidden && 'invisible']}>
			<!--
				A band over the line between two days, reaching into the rows on either side. Dragging
				onto it opens the days with nothing logged that go there, and it grows with them.
			-->
			<div {@attach bandZone.attach} class="absolute inset-x-0 -top-5 -bottom-5"></div>
			<div
				class={[
					'grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none',
					open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
				]}
			>
				<ol class="overflow-hidden">
					{#each empty as day (day.date)}
						<!-- Off while closed: dnd-kit loses track of a day hidden and shown again in the same place, and could not drop on it. -->
						<DayDrop date={day.date} disabled={!open} priority={4} pointer>
							{#snippet children(dayZone)}
								<li
									{@attach dayZone.attach}
									class={[
										'flex items-baseline justify-between gap-3 border-b bg-muted/50 py-2.5 pr-14 pl-16 text-sm transition-colors @max-[20rem]/entries:pr-4',
										(dayZone.isDropTarget || target === day.date) &&
											'bg-primary/10 outline-2 -outline-offset-2 outline-primary outline-dashed'
									]}
								>
									<h3><DayName date={day.date} /></h3>
									<span class="whitespace-nowrap tabular-nums">
										<span class="font-semibold">0</span>{#if day.expected}<span
												class="text-muted-foreground"
											>
												{` / ${formatHours(day.expected)}`}
											</span>{/if}
										h
									</span>
								</li>
							{/snippet}
						</DayDrop>
					{/each}
				</ol>
			</div>
		</li>
	{/snippet}
</DayDrop>
