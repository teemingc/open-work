<script lang="ts" generics="Currency extends string, Period extends string">
	import { Minus, TrendingDown, TrendingUp } from '@lucide/svelte';
	import { prefersReducedMotion } from 'svelte/motion';
	import StampBand from './StampBand.svelte';

	let {
		currencies,
		currency,
		oncurrency,
		periods,
		period,
		onperiod,
		amount,
		from,
		change,
		direction
	}: {
		currencies: readonly Currency[];
		currency: Currency;
		oncurrency: (currency: Currency) => void;
		periods: readonly { value: Period; label: string }[];
		period: Period;
		onperiod: (period: Period) => void;
		/** Your pay at the new rate, without its currency, like "33,461". */
		amount: string;
		/** Your pay now. */
		from: string;
		/** How far apart the two are, like "+3,042 (+10%)". */
		change: string;
		/** Whether your pay went up, down or nowhere, which the arrow shows. */
		direction: number;
	} = $props();

	const Icon = $derived(direction > 0 ? TrendingUp : direction < 0 ? TrendingDown : Minus);

	/** How many rows up the bands have turned in all, which the digits turn with. */
	let turned = $state(0);
	let last = 0;
	/**
	 * Rolls the digits the way the band went, from the last. Not when the amount alone changes, as a
	 * figure that moves with every key typed cannot be read.
	 */
	function roll(node: HTMLElement) {
		const by = turned - last;
		last = turned;
		if (by === 0 || prefersReducedMotion.current) return;
		const rolling = [...node.children].reverse().map((digit, place) =>
			digit.animate(
				[{ transform: `translateY(${by > 0 ? 60 : -60}%)`, opacity: 0 }, { transform: 'none' }],
				{
					duration: 220,
					delay: place * 15,
					easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
					fill: 'backwards'
				}
			)
		);
		return () => rolling.forEach((animation) => animation.cancel());
	}
</script>

<!--
	Your pay as a line on a band stamp: "MYR 33,461 a month", with the currency and the period each
	on a band that turns. The line is ruled as a total is in accounts, once above and twice below.
	The change is at the foot, as beside the bands it read as one: "from 30,419 an hour".
-->
<div
	class="@container/stamp grid grid-cols-[auto_1fr_auto] grid-rows-[repeat(3,2.75rem)_auto] overflow-hidden rounded-lg border bg-card tabular-nums"
>
	<!-- The bands' edges, which the line covers so that it reads straight across. -->
	<div
		aria-hidden="true"
		class={[
			'col-start-2 row-span-3 row-start-1',
			currencies.length > 1 && 'border-l',
			periods.length > 1 && 'border-r'
		]}
	></div>
	<div
		aria-hidden="true"
		class="col-span-full row-start-2 border-t border-b-3 [border-bottom-style:double] border-rule bg-band"
	></div>
	<div class="col-start-1 row-span-3 row-start-1 grid grid-rows-subgrid">
		<StampBand
			label="Show your pay in"
			options={currencies.map((code) => ({ value: code, label: code }))}
			value={currency}
			onchange={(next, by) => {
				turned += by;
				oncurrency(next);
			}}
		/>
	</div>
	<!-- Whole for screen readers, which can read digits in elements of their own one at a time. -->
	<p
		class={[
			'col-start-2 row-start-2 flex items-center justify-end px-2 pb-1 font-display leading-none font-medium @3xs/stamp:px-3',
			amount.length > 9
				? 'text-xl'
				: amount.length > 7
					? 'text-xl @xs/stamp:text-3xl'
					: 'text-xl @3xs/stamp:text-3xl @2xs/stamp:text-4xl'
		]}
	>
		<span class="sr-only select-none">
			{currency}
			{amount}
			{periods.find(({ value }) => value === period)?.label}
		</span>
		<span aria-hidden="true" class="whitespace-nowrap" {@attach roll}>
			{#each amount as digit, index (amount.length - index)}<span class="inline-block">
					{digit}
				</span>{/each}
		</span>
	</p>
	<div class="col-start-3 row-span-3 row-start-1 grid grid-rows-subgrid">
		<StampBand
			label="Show your pay and take-home for"
			options={periods}
			value={period}
			onchange={(next, by) => {
				turned += by;
				onperiod(next);
			}}
		/>
	</div>
	<p class="col-span-full row-start-4 flex flex-wrap gap-x-2 border-t px-3 py-2 text-sm">
		<span
			class={[
				'inline-flex items-center gap-1 font-medium',
				direction > 0
					? 'text-status-paid'
					: direction < 0
						? 'text-destructive'
						: 'text-muted-foreground'
			]}
		>
			<Icon size={14} aria-hidden="true" />
			{direction === 0 ? 'No change' : change}
		</span>
		<span class="text-muted-foreground">from {from}</span>
	</p>
</div>
