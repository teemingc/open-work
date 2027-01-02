<script lang="ts" generics="Currency extends string, Period extends string">
	import { Minus, TrendingDown, TrendingUp } from '@lucide/svelte';
	import { tick } from 'svelte';
	import StampBand, { roll } from './StampBand.svelte';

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

	let figure = $state<HTMLElement>();
	/** The pay a tap on a band replaced, which rolls off the line as the new one rolls on. */
	let replaced = $state<{ amount: string; by: number }>();
	/** Not when the amount alone changes, as a figure that moves with every key typed cannot be read. */
	async function turn(by: number) {
		replaced = { amount, by };
		await tick();
		roll(figure, by);
	}

	const sizeOf = (amount: string) =>
		amount.length > 9
			? 'text-xl'
			: amount.length > 7
				? 'text-xl @xs/stamp:text-3xl'
				: 'text-xl @3xs/stamp:text-3xl @2xs/stamp:text-4xl';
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
			onchange={oncurrency}
			onturn={turn}
		/>
	</div>
	<!-- Clipped inside the rules, so that the figures do not roll over them. -->
	<p
		class="col-start-2 row-start-2 flex justify-end px-2 font-display leading-none font-medium [clip-path:inset(1px_0_3px)] @3xs/stamp:px-3"
	>
		<span class="sr-only select-none">
			{currency}
			{amount}
			{periods.find(({ value }) => value === period)?.label}
		</span>
		<span
			aria-hidden="true"
			bind:this={figure}
			class={['relative flex items-center pb-1 whitespace-nowrap', sizeOf(amount)]}
		>
			{#if replaced}
				<span
					class={[
						'absolute inset-y-0 right-0 flex items-center pb-1 select-none',
						replaced.by > 0 ? '-translate-y-full' : 'translate-y-full',
						sizeOf(replaced.amount)
					]}
				>
					{replaced.amount}
				</span>
			{/if}
			{amount}
		</span>
	</p>
	<div class="col-start-3 row-span-3 row-start-1 grid grid-rows-subgrid">
		<StampBand
			label="Show your pay and take-home for"
			options={periods}
			value={period}
			onchange={onperiod}
			onturn={turn}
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
