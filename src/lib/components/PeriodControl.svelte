<script lang="ts">
	import type { Snippet } from 'svelte';

	let { title, children }: { title: string; children?: Snippet } = $props();
</script>

<!--
	A page's title with the control that steps its month or year, on the work log and the Year page.

	The control floats at the foot of the window at every width, so the period can be changed from
	anywhere down the page and the control is where it was after the change, however short the period
	it changed to. On a desktop it was in the title's row, with a second one docked beside the Work
	row once the title had scrolled away: a change to a month with no entries brought the title back,
	and the control went from one side of the window to the other.

	On a window as short as a phone held sideways, at 368px of height, it stays at the end of the
	title's row, where a floating bar would take a ninth of the window, and wraps under the title
	and fills the row where the text is too large.
-->
<header class="flex flex-wrap items-center gap-x-3 gap-y-2">
	<h1 class="min-w-0 flex-[9999_1_12rem]">{title}</h1>
	{#if children}
		<div class="period-control flex grow">{@render children()}</div>
	{/if}
</header>

<style>
	@media (min-height: 30rem) {
		.period-control {
			position: fixed;
			inset-inline: 0;
			bottom: calc(1rem + env(safe-area-inset-bottom));
			z-index: 30;
			margin-inline: auto;
			width: fit-content;
			/* As wide as its longest month, so the arrows stay under the pointer from month to month. */
			min-width: 12.25rem;
			border-radius: var(--radius-md);
			/* Heavier than a raised card's, so the control reads as over the fields it passes. */
			box-shadow:
				0 10px 24px -8px rgb(12 39 100 / 0.32),
				0 2px 6px -2px rgb(12 39 100 / 0.16);
		}
		/* From where the month is written out in full. */
		@media (min-width: 40rem) {
			.period-control {
				min-width: 15.5rem;
			}
		}
		/*
			The page ends a floating control's height below its footer, so the footer's links scroll
			clear of the control: at the end of the page it lay over Privacy and GitHub.
		*/
		:global {
			/* At the screen's foot the grid of months opens upwards, so the caret points up. */
			.period-control [data-month-caret] {
				rotate: 180deg;
			}
			#main:has(.period-control) + footer {
				/* The body already keeps the home indicator's room below it. */
				padding-bottom: 4rem;
			}
		}
	}
</style>
