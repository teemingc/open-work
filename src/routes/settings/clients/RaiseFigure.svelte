<script lang="ts">
	import { Minus, TrendingDown, TrendingUp } from '@lucide/svelte';

	let {
		label,
		value,
		change,
		direction,
		from,
		note,
		lead = false,
		wide = lead,
		good
	}: {
		label: string;
		/** The figure with the raise. */
		value: string;
		/** How far that is from the figure now, like "+$8.50 (+10%)". */
		change: string;
		/** Whether the figure went up, down or nowhere, which the arrow shows. */
		direction: number;
		/** The figure now. */
		from: string;
		/** What to read the figure against, under it. */
		note?: string;
		/** The section's main figure, on a row of its own and larger. */
		lead?: boolean;
		/** On a row of its own. */
		wide?: boolean;
		/**
		 * The direction that is good news, which is green, as the other is red: up for pay, down for
		 * what a collective spends. Without one the change has no colour.
		 */
		good?: 'up' | 'down';
	} = $props();

	const Icon = $derived(direction > 0 ? TrendingUp : direction < 0 ? TrendingDown : Minus);
</script>

<!--
	One figure in a `dl` of them, with what the raise does to it under it, the way a share price
	carries its day's change. The change is there at every rate, "No change" included, so typing a
	rate moves nothing.
-->
<div class={['min-w-0 bg-card px-3 py-2.5', wide && 'col-span-full']}>
	<dt class="text-sm text-muted-foreground">{label}</dt>
	<dd
		class={['font-display leading-tight font-medium tabular-nums', lead ? 'text-3xl' : 'text-xl']}
	>
		{value}
	</dd>
	<!-- On one line beside the main figure, and on two in a half-width cell, where one would wrap as the figures grow. -->
	<dd class={['mt-1 flex gap-x-2 text-sm tabular-nums', wide ? 'flex-wrap' : 'flex-col']}>
		<span
			class={[
				'inline-flex flex-wrap items-center gap-1 font-medium',
				direction === 0
					? 'text-muted-foreground'
					: good && (direction > 0 === (good === 'up') ? 'text-status-paid' : 'text-destructive')
			]}
		>
			<Icon size={14} aria-hidden="true" />
			{direction === 0 ? 'No change' : change}
		</span>
		<span class="text-muted-foreground">from {from}</span>
	</dd>
	{#if note}
		<dd class="text-sm text-muted-foreground tabular-nums">{note}</dd>
	{/if}
</div>
