<script lang="ts">
	import { TooltipLink } from '#lib/tooltip-link.svelte.js';
	import { chartPadding, TICK_LENGTH, X_TICK_OCCLUSION, Y_TICK_LABEL } from '#lib/chart-padding.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import type { ChartConfig } from '#lib/components/ui/chart/chart-utils.js';
	import LazyChart from '#lib/components/LazyChart.svelte';
	import MoneyRow from '#lib/components/MoneyRow.svelte';
	import { scaleBand } from 'd3-scale';
	import {
		bandTickLabel,
		bandTicks,
		compactFormat,
		monthLabel,
		moneyFormat,
		periodPhrase
	} from '#lib/chart-format.js';
	import type { IncomeSources } from '#lib/collective-stats.remote.js';
	import { contributionsUrl } from '#lib/financials.js';

	let {
		contributed,
		total,
		slug,
		currency,
		months,
		partialKey
	}: {
		/** What was contributed in each of these months with any. */
		contributed: IncomeSources['months'];
		/** All of it, before rounding. */
		total: number;
		/** The collective. */
		slug: string;
		currency: string;
		months: string[];
		partialKey?: string;
	} = $props();

	/** How tall the chart's legend is, so the plot leaves it room. */
	let legendHeight = $state(20);

	const money = $derived(moneyFormat(currency));
	const compact = $derived(compactFormat(currency));
	const percent = new Intl.NumberFormat('en-US', { style: 'percent' });

	const rows = $derived(
		months.map((month) => {
			const found = contributed.find((m) => m.month === month);
			return {
				month,
				recurring: Math.round(found?.recurring ?? 0),
				oneOff: Math.round(found?.oneOff ?? 0)
			};
		})
	);
	const recurring = $derived(contributed.reduce((sum, m) => sum + m.recurring, 0));
	const transferred = $derived(contributed.reduce((sum, m) => sum + m.transferred, 0));

	const link = new TooltipLink(({ month }: { month: string }) => contributionsUrl({ slug, month }));

	const config = {
		recurring: { label: 'Recurring', color: 'var(--color-chart-income)' },
		oneOff: { label: 'One-off', color: 'var(--color-chart-income-muted)' }
	} satisfies ChartConfig;
</script>

{#snippet row({ value, name, item }: { value: unknown; name: string; item: { color?: string } })}
	{#if typeof value === 'number'}
		<MoneyRow {value} {name} color={item.color} {money} />
	{/if}
{/snippet}

<Card.Root>
	<Card.Header>
		<Card.Title>Recurring and one-off contributions</Card.Title>
		<Card.Description>
			{money.format(total)} contributed {periodPhrase(months)}, {percent.format(
				total ? recurring / total : 0
			)} of it from recurring contributions.
			{#if transferred}
				{total - transferred < 0.005 ? 'All of it' : money.format(transferred)} was moved from other accounts'
				balances on Open Collective, not paid in.
			{/if}
		</Card.Description>
	</Card.Header>
	<Card.Content class="px-2 pt-4 sm:px-6 sm:pt-6">
		<LazyChart class="mb-3 h-64">
			{#snippet children({ BarChart, Chart, Legend, legendMotion })}
				<Chart.Container {config} class="aspect-auto h-64 w-full cursor-pointer">
					<BarChart
						padding={chartPadding({ legend: legendHeight })}
						data={rows}
						x="month"
						xScale={scaleBand().padding(0.2)}
						seriesLayout="stack"
						onTooltipClick={link.click}
						series={[
							{
								key: 'recurring',
								label: config.recurring.label,
								color: config.recurring.color
							},
							{ key: 'oneOff', label: config.oneOff.label, color: config.oneOff.color }
						]}
						props={{
							bars: { radius: 2, strokeWidth: 0, motion: legendMotion },
							xAxis: {
								tickLength: TICK_LENGTH,
								tickOcclusion: X_TICK_OCCLUSION,
								ticks: bandTicks(months),
								format: bandTickLabel
							},
							yAxis: {
								tickLength: TICK_LENGTH,
								tickLabelProps: Y_TICK_LABEL,
								format: (v: number) => compact.format(v)
							},
							tooltip: { context: { locked: link.locked } }
						}}
					>
						{#snippet tooltip()}
							<Chart.Tooltip
								labelFormatter={(key: string) => monthLabel({ key, partialKey })}
								formatter={row}
								{link}
							/>
						{/snippet}
						{#snippet legend({ context })}
							<Legend {context} bind:height={legendHeight} />
						{/snippet}
					</BarChart>
				</Chart.Container>
			{/snippet}
		</LazyChart>
	</Card.Content>
</Card.Root>
