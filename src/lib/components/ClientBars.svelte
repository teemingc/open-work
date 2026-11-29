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
	shows as a proportion, over each client's hours, share and pay. Their names and colours are the
	chart's key too. With one client there is nothing to compare.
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
		<!--
			A block for each client, side by side under the bar, with the same figure on the same line
			in each: hours beside hours and pay beside pay, so each pair is compared straight across.
		-->
		<ul class="grid grid-cols-[repeat(auto-fit,minmax(8rem,1fr))] gap-x-6 gap-y-4">
			{#each shares as { client, hours, amount, color, percent } (client.id)}
				<li class="flex min-w-0 flex-col">
					<span class="flex min-w-0 items-center gap-2 text-muted-foreground">
						<span
							class="size-2 shrink-0 rounded-xs bg-(--client)"
							style="--client: {color}"
							aria-hidden="true"
						></span>
						<ClientName {client} />
					</span>
					<span class="mt-1 flex items-baseline gap-2">
						<span class="font-display text-xl font-medium">{formatHours(hours)} h</span>
						<span class="text-muted-foreground">{percent}%</span>
					</span>
					<span>{formatMoney(amount, client.currency)}</span>
				</li>
			{/each}
		</ul>
	</div>
{/if}
