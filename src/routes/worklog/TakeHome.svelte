<script lang="ts">
	import { resolve } from '$app/paths';
	import TakeHomeTable from '#lib/components/TakeHomeTable.svelte';
	import * as Card from '#lib/components/ui/card/index.js';
	import { formatHours, formatMoney } from '#lib/format.js';
	import { monthProjection } from '#lib/pace.js';
	import { deductionsIn, takeHome } from '#lib/take-home.js';
	import { yearOf, type MonthSummary } from '#lib/calendar.js';
	import type { WorkLogData } from '#lib/worklog.js';

	let { data, summary, today }: { data: WorkLogData; summary: MonthSummary; today: string } =
		$props();

	const projection = $derived(monthProjection({ data, summary, today }));
	const deductions = $derived(
		deductionsIn({ deductions: data.deductions, year: yearOf(summary.month) })
	);
	const soFar = $derived(projection && takeHome({ gross: projection.earned, deductions }));
	const projected = $derived(projection && takeHome({ gross: projection.average, deductions }));
	/** A month that is over has only what it earned: nothing is left to project. */
	const over = $derived((summary.days.at(-1)?.date ?? today) < today);
	const money = (amount: number) => formatMoney(amount, projection?.currency ?? 'USD');
</script>

<!--
	Every month has the card, and two lines under its title: a month that is over says what an hour
	of it came to, where one under way says where it could end. With neither, the card was 40px
	shorter in a month gone by, and whatever was under it moved when the month changed.
-->
<Card.Root>
	<Card.Header>
		<Card.Title>Take-home</Card.Title>
		<Card.Description class="min-h-[2lh] tabular-nums">
			{#if !projection}
				<!-- Earnings there is no one sum of: in several currencies, or one with no rate to yours. -->
				{#if Object.values(summary.amounts).some((amount) => amount > 0)}
					The month's earnings need an
					<a
						href={resolve('/settings/clients#exchange-to')}
						class="underline hover:text-foreground"
					>
						exchange rate
					</a>
					to add up.
				{:else}
					Nothing earned this month.
				{/if}
			{:else if !over}
				The month could end between {money(projection.low)} and {money(projection.high)} gross.
			{:else if summary.logged > 0}
				{money(projection.earned / summary.logged)} an hour on average, over
				{formatHours(summary.logged)} h.
			{:else}
				Nothing earned this month.
			{/if}
		</Card.Description>
	</Card.Header>
	{#if projection && soFar && projected}
		<!-- Fills the card when it is stretched to the height of the chart beside it. -->
		<Card.Content class="flex flex-1 flex-col">
			<TakeHomeTable
				currency={projection.currency}
				soFar={{ gross: projection.earned, ...soFar }}
				projected={over ? undefined : { gross: projection.average, ...projected }}
			/>
			{#if deductions.length === 0}
				<a
					href={resolve('/settings/hours')}
					class="mt-3 inline-block text-sm text-muted-foreground underline hover:text-foreground"
				>
					Add deductions like income tax
				</a>
			{/if}
		</Card.Content>
	{/if}
</Card.Root>
