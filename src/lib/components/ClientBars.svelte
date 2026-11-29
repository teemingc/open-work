<script lang="ts">
	import { clientColor } from '#lib/client-colors.js';
	import ClientName from '#lib/components/ClientName.svelte';
	import { formatHours, formatMoney } from '#lib/format.js';
	import type { Client, ClientTotal } from '#lib/worklog.js';

	let { totals, clients }: { totals: ClientTotal[]; clients: Client[] } = $props();

	const CELLS = 100;

	const clientIndex = $derived(new Map(clients.map((client, index) => [client.id, index])));
	const all = $derived(totals.reduce((sum, total) => sum + total.hours, 0));

	/**
	 * Each client's hours as squares of a hundred, one a percent. Rounded so they always come to
	 * the hundred: whole squares first, then the leftovers to the largest remainders.
	 */
	const shares = $derived.by(() => {
		const exact = totals.map((total) => (all > 0 ? (total.hours / all) * CELLS : 0));
		const cells = exact.map(Math.floor);
		const spare = all > 0 ? CELLS - cells.reduce((sum, count) => sum + count, 0) : 0;
		exact
			.map((value, index) => ({ index, rest: value - Math.floor(value) }))
			.sort((a, b) => b.rest - a.rest)
			.slice(0, spare)
			.forEach(({ index }) => cells[index]++);
		return totals.map((total, index) => ({
			...total,
			color: clientColor(total.client, clientIndex.get(total.client.id) ?? 0),
			cells: cells[index]
		}));
	});

	/** The sheet's squares in order, each the colour of its client, down each column in turn. */
	const sheet = $derived(shares.flatMap(({ color, cells }) => Array<string>(cells).fill(color)));

	/** With two clients, how far the one with more hours is ahead, which is the point of comparing. */
	const lead = $derived.by(() => {
		if (shares.length !== 2) return undefined;
		const [ahead, behind] = shares[0].hours >= shares[1].hours ? shares : [shares[1], shares[0]];
		if (ahead.hours === behind.hours) return undefined;
		return {
			client: ahead.client,
			hours: ahead.hours - behind.hours,
			// Pay is only taken from pay in the same currency.
			amount:
				ahead.client.currency === behind.client.currency
					? formatMoney(ahead.amount - behind.amount, ahead.client.currency)
					: undefined
		};
	});
</script>

<!--
	How the hours split between clients, as a sheet of squared ledger paper: a hundred squares, one
	a percent of the hours, filled a column at a time in each client's colour, so the split is an
	area to see rather than a figure to read. Each client's share is set large under its end of the
	sheet, the first from the left edge and the last from the right, with its hours and pay below,
	and a ruled line closes with how far ahead the larger is. The colours are the chart's key too.
	With one client there is nothing to compare.
-->
{#if totals.length > 1}
	<!-- No wider than keeps the squares square and the two ends within a glance of each other. -->
	<div class="flex max-w-md flex-col gap-3 tabular-nums">
		<!-- The figures below say everything the sheet shows. -->
		<div class="grid aspect-[4/1] w-full grid-flow-col grid-rows-5 gap-0.5" aria-hidden="true">
			{#each sheet as color, index (index)}
				<span
					class="rounded-[2px] bg-(--client) motion-safe:animate-in motion-safe:zoom-in-50 motion-safe:fade-in"
					style="--client: {color}; animation-delay: {Math.floor(index / 5) *
						18}ms; animation-fill-mode: both"
				></span>
			{:else}
				{#each { length: CELLS }, index (index)}
					<span class="rounded-[2px] bg-muted"></span>
				{/each}
			{/each}
		</div>

		<ul
			class={[
				'grid gap-x-6 gap-y-4',
				shares.length === 2 ? 'grid-cols-2' : 'grid-cols-[repeat(auto-fit,minmax(7rem,1fr))]'
			]}
		>
			{#each shares as { client, hours, amount, color, cells }, index (client.id)}
				<!-- Of two, the second stands under its own end of the sheet, set from the right. -->
				{const mirrored = $derived(shares.length === 2 && index === 1)}
				<li class={['flex min-w-0 flex-col', mirrored && 'items-end text-right']}>
					<span class="font-display text-3xl leading-none font-medium">
						{cells}<span class="text-lg text-muted-foreground">%</span>
					</span>
					<span
						class={[
							'mt-1.5 flex min-w-0 items-center gap-2 text-sm',
							mirrored && 'flex-row-reverse'
						]}
					>
						<span
							class="size-2.5 shrink-0 rounded-[2px] bg-(--client)"
							style="--client: {color}"
							aria-hidden="true"
						></span>
						<ClientName {client} class="font-medium" />
					</span>
					<span class="text-sm text-muted-foreground">
						{formatHours(hours)} h
					</span>
					<span class="text-sm text-muted-foreground">
						{formatMoney(amount, client.currency)}
					</span>
				</li>
			{/each}
		</ul>

		{#if lead}
			<p class="border-t-[3px] border-double border-rule pt-2 text-sm">
				<span class="font-medium">{lead.client.name}</span>
				<span class="text-muted-foreground">ahead by</span>
				<span class="font-medium">{formatHours(lead.hours)} h</span>
				{#if lead.amount}
					<span class="text-muted-foreground">and</span>
					<span class="font-medium">{lead.amount}</span>
				{/if}
			</p>
		{/if}
	</div>
{/if}
