<script lang="ts">
	import { resolve } from '$app/paths';
	import TakeHomeTable from '#lib/components/TakeHomeTable.svelte';
	import * as Card from '#lib/components/ui/card/index.js';
	import { formatMoney } from '#lib/format.js';
	import {
		completeDeductions,
		yearTakeHome,
		type MonthlyAverage,
		type WorkLogData,
		type YearSummary
	} from '#lib/worklog.js';

	let {
		data,
		summary,
		average
	}: { data: WorkLogData; summary: YearSummary; average?: MonthlyAverage } = $props();

	const deductions = $derived(completeDeductions(data.deductions));
	const earnings = $derived(summary.earnings);
	const soFar = $derived(
		earnings && yearTakeHome({ gross: earnings.earned, months: earnings.monthsSoFar, deductions })
	);
	const projected = $derived(
		earnings && yearTakeHome({ gross: earnings.projected, months: earnings.months, deductions })
	);
</script>

{#if earnings && soFar && projected}
	<Card.Root>
		<Card.Header>
			<Card.Title>Take-home</Card.Title>
			<Card.Description class="tabular-nums">
				The year could end around {formatMoney(earnings.projected, earnings.currency)} gross.
				<!-- The month under way is left out of the average, which the column cannot say. -->
				{#if average?.pay && average.months < summary.months.length}
					A month is the average of the {average.months === 1 ? 'one' : average.months} finished.
				{/if}
			</Card.Description>
		</Card.Header>
		<!-- Fills the card when it is stretched to the height of the chart beside it. -->
		<Card.Content class="flex flex-1 flex-col">
			<TakeHomeTable
				currency={earnings.currency}
				soFar={{ gross: earnings.earned, ...soFar }}
				projected={{ gross: earnings.projected, ...projected }}
				average={average?.pay}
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
