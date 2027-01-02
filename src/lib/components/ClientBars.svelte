<script lang="ts">
	import { clientColor } from '#lib/client-colors.js';
	import ClientName from '#lib/components/ClientName.svelte';
	import { formatHours, formatMoney } from '#lib/format.js';
	import { cn } from '#lib/utils.js';
	import type { ClientTotal } from '#lib/calendar.js';
	import type { Client } from '#lib/worklog.js';

	let {
		totals,
		clients,
		expected,
		unpaid,
		class: className,
		sheetClass
	}: {
		totals: ClientTotal[];
		clients: Client[];
		/**
		 * The hours expected over the same time. With it the sheet is the hours expected, and those
		 * not worked stay as empty squares at its end, as the track does in a list of months below.
		 */
		expected?: number;
		/** What the hours not worked would have paid, in the clients' currency. */
		unpaid?: { amount: number; currency: string };
		class?: string;
		/** Another shape for the sheet where it has the room, such as ten rows of ten. */
		sheetClass?: string;
	} = $props();

	const CELLS = 100;

	const clientIndex = $derived(new Map(clients.map((client, index) => [client.id, index])));
	const all = $derived(totals.reduce((sum, total) => sum + total.hours, 0));

	/** The hours short of those expected, which are the sheet's empty squares. */
	const short = $derived(expected === undefined ? 0 : Math.max(0, expected - all));

	/**
	 * Each client's hours, and the hours short, as squares of a hundred, one a percent. Rounded so
	 * they always come to the hundred: whole squares first, then the leftovers to the largest
	 * remainders.
	 */
	const cells = $derived.by(() => {
		const whole = all + short;
		const exact = [...totals.map((total) => total.hours), short].map((hours) =>
			whole > 0 ? (hours / whole) * CELLS : 0
		);
		const cells = exact.map(Math.floor);
		const spare = whole > 0 ? CELLS - cells.reduce((sum, count) => sum + count, 0) : 0;
		exact
			.map((value, index) => ({ index, rest: value - Math.floor(value) }))
			.sort((a, b) => b.rest - a.rest)
			.slice(0, spare)
			.forEach(({ index }) => cells[index]++);
		return cells;
	});

	const shares = $derived(
		totals.map((total, index) => ({
			...total,
			color: clientColor(total.client, clientIndex.get(total.client.id) ?? 0),
			cells: cells[index]
		}))
	);

	/** The squares left empty, when hours are short. */
	const empty = $derived(short > 0 ? cells[totals.length] : 0);

	/**
	 * The sheet's squares in order, each the colour of its client, down each column in turn, then
	 * the empty ones with no colour.
	 */
	const sheet = $derived([
		...shares.flatMap(({ color, cells }) => Array<string | undefined>(cells).fill(color)),
		...Array<string | undefined>(empty).fill(undefined)
	]);
</script>

<!--
	How the hours split between clients, as a sheet of squared ledger paper: a hundred squares, one
	a percent of the hours, filled a column at a time in each client's colour, so the split is an
	area to see rather than a figure to read. Each client's share is set large under the sheet in
	the sheet's order, with its hours and pay below. Every figure is set from the left of its group,
	so the share, the name, the hours and the pay of each client share one edge.
	The colours are the chart's key too. Given the hours expected, the hundred squares are those
	hours, and the ones not worked stay empty at the end with a figure of their own, so the sheet
	agrees with a list of months drawn against the same hours. With one client there is nothing to
	compare, so a page with one leaves the sheet out.
-->
<!-- No wider than keeps the squares square and the two ends within a glance of each other. -->
<div class={cn('flex max-w-md flex-col gap-3 tabular-nums', className)}>
	<!-- The figures below say everything the sheet shows. -->
	<!-- Fades in as the charts beside it do, so a card arrives as one thing. -->
	<div
		class={cn(
			'grid aspect-[4/1] w-full animate-in grid-flow-col grid-rows-5 gap-0.5 duration-300 fade-in',
			sheetClass
		)}
		aria-hidden="true"
	>
		{#each sheet as color, index (index)}
			<span class={['rounded-[2px]', color ? 'bg-(--client)' : 'bg-rule/15']} style:--client={color}
			></span>
		{:else}
			{#each { length: CELLS }, index (index)}
				<span class="rounded-[2px] bg-muted"></span>
			{/each}
		{/each}
	</div>

	<!--
		The groups stand in columns of one width, so each starts at a set place under the sheet: pushed
		to the sheet's two ends, the last started wherever its own figures happened to. The list keeps
		a row's height with no hours to split, so a card is as tall in an empty month.
	-->
	<ul class="grid min-h-25 grid-cols-[repeat(auto-fit,minmax(5.5rem,1fr))] gap-x-4 gap-y-4">
		{#each shares as { client, hours, amount, color, cells } (client.id)}
			<li class="flex min-w-0 flex-col">
				<span class="font-display text-3xl leading-none font-medium">
					{cells}<span class="text-lg text-muted-foreground">%</span>
				</span>
				<span class="mt-1.5 flex min-w-0 text-sm">
					<ClientName {client} {color} class="font-medium" />
				</span>
				<span class="text-sm text-muted-foreground">
					{formatHours(hours)} h
				</span>
				<span class="text-sm text-muted-foreground">
					{formatMoney(amount, client.currency)}
				</span>
			</li>
		{/each}
		{#if short > 0}
			<li class="flex min-w-0 flex-col">
				<span class="font-display text-3xl leading-none font-medium text-muted-foreground">
					{empty}<span class="text-lg">%</span>
				</span>
				<span class="mt-1.5 flex min-w-0 items-center gap-2 text-sm">
					<span class="size-2.5 shrink-0 rounded-[2px] bg-rule/15" aria-hidden="true"></span>
					<span class="font-medium whitespace-nowrap">Not worked</span>
				</span>
				<span class="text-sm text-muted-foreground">{formatHours(short)} h</span>
				{#if unpaid}
					<span class="text-sm text-muted-foreground">
						−{formatMoney(unpaid.amount, unpaid.currency)}
					</span>
				{/if}
			</li>
		{/if}
	</ul>
</div>
