<script lang="ts">
	import { chartPadding, TICK_LENGTH, X_TICK_OCCLUSION, Y_TICK_LABEL } from '#lib/chart-padding.js';
	import { moneyFormat } from '#lib/chart-format.js';
	import LazyChart from '#lib/components/LazyChart.svelte';
	import MoneyRow from '#lib/components/MoneyRow.svelte';
	import * as Card from '#lib/components/ui/card/index.js';
	import type { ChartConfig } from '#lib/components/ui/chart/chart-utils.js';
	import { formatAmount, formatHours, formatMoney, parseIsoDate } from '#lib/format.js';
	import type { TimeOffCost } from '#lib/worklog.js';
	import { scaleBand } from 'd3-scale';

	let {
		cost,
		hoursPerDay,
		daysLeft
	}: {
		cost: TimeOffCost;
		hoursPerDay: number;
		/** Days of the allowance still to take, public holidays aside. */
		daysLeft: number;
	} = $props();

	/** How tall the chart's legend is, so the plot leaves it room. */
	let legendHeight = $state(20);

	const shortMonth = new Intl.DateTimeFormat('en', { month: 'short' });
	const longMonth = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' });
	const monthDate = (month: string) => parseIsoDate(`${month}-01`);
	const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
	const money = $derived(moneyFormat(cost.currency));

	const LINES = {
		empty: 'Nothing logged',
		short: 'Short days',
		long: 'Long days',
		weekend: 'Weekend days',
		holiday: 'Holidays worked'
	} satisfies Record<TimeOffCost['lines'][number]['kind'], string>;

	const config = {
		missed: { label: 'Missed hours', color: 'var(--color-chart-expenses)' },
		extra: { label: 'Extra hours', color: 'var(--color-chart-income)' }
	} satisfies ChartConfig;
	const series = (['missed', 'extra'] as const).map((key) => ({ key, ...config[key] }));

	/** One month alone has nothing to compare with. */
	const charted = $derived(cost.months.length > 1);

	/** A figure with its sign, as the rows both take away and give back. */
	const signed = (value: number, text: string) =>
		`${value > 0 ? '+' : value < 0 ? '−' : ''}${text}`;
	const signedHours = (hours: number) => signed(hours, formatHours(Math.abs(hours)));
	const signedAmount = (amount: number) =>
		signed(amount, formatAmount(Math.abs(amount), cost.currency));
</script>

{#snippet moneyRow({
	value,
	name,
	item
}: {
	value: unknown;
	name: string;
	item: { color?: string };
})}
	{#if typeof value === 'number' && value !== 0}
		<MoneyRow {value} {name} color={item.color} {money} signed />
	{/if}
{/snippet}

{#snippet row({
	name,
	days,
	hours,
	amount
}: {
	name: string;
	days: number;
	hours: number;
	amount: number;
})}
	<th scope="row" class="px-2 py-2 text-left sm:px-3">{name}</th>
	<td data-label="Days" class="px-2 py-2 text-right sm:px-3">{formatHours(days)}</td>
	<td data-label="Hours" class="px-2 py-2 text-right sm:px-3">{signedHours(hours)}</td>
	<td data-label="Take-home" class="px-2 py-2 text-right sm:px-3">{signedAmount(amount)}</td>
{/snippet}

<!--
	What time off costs someone paid by the hour: the year's hours not worked taken apart into the
	days behind them, each priced, and the months they fell in. The total is the hours the clients'
	sheet below leaves empty, so the two agree.
-->
<Card.Root class="@container/card">
	<Card.Header>
		<Card.Title>Cost of time off</Card.Title>
		<Card.Description class="tabular-nums">
			A day off costs about {formatMoney(cost.day, cost.currency)} of take-home.
		</Card.Description>
	</Card.Header>
	<Card.Content
		class={[
			'grid grid-cols-1 gap-6',
			charted && '@3xl/card:grid-cols-2 @3xl/card:items-center @3xl/card:gap-8'
		]}
	>
		{#if charted}
			<!-- Out to the card's padding for a chart on phones, as the figures beside it keep the card's own. -->
			<LazyChart class="h-64 max-sm:-mx-2">
				{#snippet children({ BarChart, Chart, Legend, legendMotion })}
					<Chart.Container {config} class="aspect-auto h-64 w-full">
						<BarChart
							padding={chartPadding({ left: 40, legend: legendHeight })}
							data={cost.months}
							x="month"
							xScale={scaleBand().padding(0.25)}
							seriesLayout="stackDiverging"
							{series}
							props={{
								bars: { radius: 2, strokeWidth: 0, motion: legendMotion },
								xAxis: {
									tickLength: TICK_LENGTH,
									tickOcclusion: X_TICK_OCCLUSION,
									format: (month: string) => shortMonth.format(monthDate(month))
								},
								yAxis: {
									tickLength: TICK_LENGTH,
									tickLabelProps: Y_TICK_LABEL,
									format: (value: number) => compact.format(value)
								}
							}}
						>
							{#snippet tooltip()}
								<Chart.Tooltip
									labelFormatter={(month: string) => longMonth.format(monthDate(month))}
									formatter={moneyRow}
								/>
							{/snippet}
							{#snippet legend({ context })}
								<Legend {context} bind:height={legendHeight} />
							{/snippet}
						</BarChart>
					</Chart.Container>
				{/snippet}
			</LazyChart>
		{/if}
		<div class="@container -mx-2 sm:-mx-3">
			<table class="ledger text-sm @max-[18rem]:ledger-stacked">
				<thead>
					<tr>
						<th scope="col" class="px-2 py-2 font-normal sm:px-3">
							<span class="sr-only">Days, in </span>{cost.currency}
						</th>
						<th scope="col" class="px-2 py-2 text-right sm:px-3">Days</th>
						<th scope="col" class="px-2 py-2 text-right sm:px-3">Hours</th>
						<th scope="col" class="px-2 py-2 text-right sm:px-3">Take-home</th>
					</tr>
				</thead>
				<tbody>
					{#each cost.lines as { kind, days, hours, amount } (kind)}
						<tr class="[&>th]:font-normal">
							{@render row({ name: LINES[kind], days, hours, amount })}
						</tr>
					{/each}
				</tbody>
				<tfoot>
					<tr class="border-t-[3px] border-double border-rule font-semibold [&>th]:font-semibold">
						{@render row({
							name: cost.total.hours > 0 ? 'Extra hours' : 'Not worked',
							days: Math.abs(cost.total.hours) / hoursPerDay,
							hours: cost.total.hours,
							amount: cost.total.amount
						})}
					</tr>
					{#if daysLeft > 0}
						<tr class="text-muted-foreground [&>th]:font-normal">
							{@render row({
								name: 'Days off left',
								days: daysLeft,
								hours: -daysLeft * hoursPerDay,
								amount: -daysLeft * cost.day
							})}
						</tr>
					{/if}
				</tfoot>
			</table>
		</div>
	</Card.Content>
</Card.Root>
