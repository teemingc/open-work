<script lang="ts">
	import { clientColor } from '#lib/client-colors.js';
	import ClientName from '#lib/components/ClientName.svelte';
	import { formatHours, formatMoney } from '#lib/format.js';
	import type { Client, ClientTotal } from '#lib/worklog.js';

	let { totals, clients }: { totals: ClientTotal[]; clients: Client[] } = $props();

	const clientIndex = $derived(new Map(clients.map((client, index) => [client.id, index])));
	const all = $derived(totals.reduce((sum, total) => sum + total.hours, 0));
	const shares = $derived(
		totals.map((total) => ({
			...total,
			color: clientColor(total.client, clientIndex.get(total.client.id) ?? 0),
			percent: all > 0 ? Math.round((total.hours / all) * 100) : 0
		}))
	);
</script>

<!--
	How the hours split between clients: a row for each, its figures written over its own bar and
	starting where the bar does. Every bar is measured against all the hours, so their lengths
	compare, and their colours are the chart's key. With one client there is nothing to compare.
-->
{#if totals.length > 1}
	<ul class="flex flex-col gap-3 text-sm tabular-nums">
		{#each shares as { client, hours, amount, color, percent } (client.id)}
			<li class="flex flex-col gap-1.5">
				<span class="flex flex-wrap items-baseline gap-x-3">
					<ClientName {client} class="font-medium" />
					<span>{formatHours(hours)} h</span>
					<span class="text-muted-foreground">{percent}%</span>
					<span>{formatMoney(amount, client.currency)}</span>
				</span>
				<!-- The figures above say everything the bar shows. -->
				<span class="block h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
					<span
						class="block h-full rounded-full bg-(--client)"
						style="width: {all > 0 ? (hours / all) * 100 : 0}%; --client: {color}"
					></span>
				</span>
			</li>
		{/each}
	</ul>
{/if}
