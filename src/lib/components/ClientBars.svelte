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
	How the hours split between clients: one bar shared out by each client's hours, so the difference
	shows as a proportion, over a key with each client's hours, share and pay in columns to compare
	down. The key names the chart's colours too. With one client there is nothing to compare.
-->
{#if totals.length > 1}
	<div class="flex flex-col gap-3 text-sm tabular-nums">
		<!-- The key below says everything the bar shows. -->
		<div class="flex h-2 gap-0.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
			{#each shares as { client, hours, color } (client.id)}
				{#if hours > 0}
					<div class="bg-(--client)" style="flex: {hours}; --client: {color}"></div>
				{/if}
			{/each}
		</div>
		<!-- No wider than a row reads across, so on a wide card the figures stay by their names. -->
		<ul class="grid max-w-md grid-cols-[minmax(0,1fr)_auto_auto_auto] gap-x-4 gap-y-1.5">
			{#each shares as { client, hours, amount, color, percent } (client.id)}
				<li class="col-span-4 grid grid-cols-subgrid items-baseline">
					<span class="flex min-w-0 items-center gap-2">
						<span
							class="size-2 shrink-0 rounded-xs bg-(--client)"
							style="--client: {color}"
							aria-hidden="true"
						></span>
						<ClientName {client} class="font-medium" />
					</span>
					<span class="text-right">{formatHours(hours)} h</span>
					<span class="text-right text-muted-foreground">{percent}%</span>
					<span class="text-right font-medium">{formatMoney(amount, client.currency)}</span>
				</li>
			{/each}
		</ul>
	</div>
{/if}
