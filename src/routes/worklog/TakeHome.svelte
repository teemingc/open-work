<script lang="ts">
	import { resolve } from '$app/paths';
	import TakeHomeTable from '#lib/components/TakeHomeTable.svelte';
	import * as Card from '#lib/components/ui/card/index.js';
	import { formatMoney } from '#lib/format.js';
	import {
		completeDeductions,
		monthProjection,
		takeHome,
		type MonthSummary,
		type WorkLogData
	} from '#lib/worklog.js';

	let { data, summary, today }: { data: WorkLogData; summary: MonthSummary; today: string } =
		$props();

	const projection = $derived(monthProjection({ data, summary, today }));
	const deductions = $derived(completeDeductions(data.deductions));
	const soFar = $derived(projection && takeHome({ gross: projection.earned, deductions }));
	const projected = $derived(projection && takeHome({ gross: projection.average, deductions }));
	/** A month that is over has only what it earned: nothing is left to project. */
	const over = $derived((summary.days.at(-1)?.date ?? today) < today);
	const money = (amount: number) => formatMoney(amount, projection?.currency ?? 'USD');
</script>

{#if projection && soFar && projected}
	<Card.Root>
		<Card.Header>
			<Card.Title>Take-home</Card.Title>
			{#if !over}
				<Card.Description class="tabular-nums">
					The month could end between {money(projection.low)} and {money(projection.high)} gross.
				</Card.Description>
			{/if}
		</Card.Header>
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
	</Card.Root>
{/if}
