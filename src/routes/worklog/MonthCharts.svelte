<script lang="ts">
	import { chartPadding, TICK_LENGTH, X_TICK_OCCLUSION, Y_TICK_LABEL } from '#lib/chart-padding.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import type { ChartConfig } from '#lib/components/ui/chart/chart-utils.js';
	import LazyChart from '#lib/components/LazyChart.svelte';
	import { formatHours, parseIsoDate } from '#lib/format.js';
	import type { Client, MonthSummary } from '#lib/worklog.js';
	import { scaleBand, scaleTime } from 'd3-scale';
	import { clientColor } from '#lib/client-colors.js';
	import ClientBars from '#lib/components/ClientBars.svelte';

	let {
		chart,
		summary,
		clients,
		today,
		note
	}: {
		/** Which of the month's two charts: its pace, or its hours each day. */
		chart: 'pace' | 'daily';
		summary: MonthSummary;
		clients: Client[];
		today: string;
		/** Under the pace chart's title: what the rest of the month asks of each day. */
		note?: string;
	} = $props();

	/** How tall the chart's legend is, so the plot leaves it room. */
	let paceLegend = $state(20);

	const dayMonth = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short' });
	const weekdayDayMonth = new Intl.DateTimeFormat('en', {
		weekday: 'short',
		day: 'numeric',
		month: 'short'
	});

	const paceConfig = {
		expected: { label: 'Expected', color: 'var(--color-chart-other)' },
		logged: { label: 'Logged', color: 'var(--color-chart-balance)' }
	} satisfies ChartConfig;

	const expectedLine = $derived(
		summary.days.map((day) => ({ date: parseIsoDate(day.date), hours: day.cumulativeExpected }))
	);
	// Stops at today: the days ahead have nothing logged yet.
	const loggedLine = $derived(
		summary.days
			.filter((day) => day.date <= today)
			.map((day) => ({ date: parseIsoDate(day.date), hours: day.cumulativeLogged }))
	);

	/** Only clients with time this month get a series. */
	const shownClients = $derived(
		clients
			.map((client, index) => ({ client, color: clientColor(client, index) }))
			.filter(({ client }) => summary.clients.some((total) => total.client.id === client.id))
	);
	const dailyConfig = $derived(
		Object.fromEntries(
			shownClients.map(({ client, color }) => [client.id, { label: client.name, color }])
		) satisfies ChartConfig
	);
	const daily = $derived(
		summary.days.map((day) => ({
			date: day.date,
			...Object.fromEntries(
				shownClients.map(({ client }) => [client.id, day.byClient[client.id] ?? 0])
			)
		}))
	);
	const dayLabel = (date: string) => String(parseIsoDate(date).getDate());
</script>

{#snippet hoursRow({ value, name }: { value: unknown; name: string })}
	<div class="flex w-full justify-between gap-4">
		<span class="text-muted-foreground">{name}</span>
		<span class="font-medium tabular-nums">{formatHours(Number(value))} h</span>
	</div>
{/snippet}

{#if chart === 'pace'}
	<Card.Root>
		<Card.Header>
			<Card.Title>Pace</Card.Title>
			{#if note}<Card.Description>{note}</Card.Description>{/if}
		</Card.Header>
		<Card.Content class="px-2 pt-4 sm:px-6 sm:pt-6">
			<LazyChart class="h-64">
				{#snippet children({ LineChart, Chart, Legend, legendMotion })}
					<Chart.Container config={paceConfig} class="aspect-auto h-64 w-full">
						<LineChart
							padding={chartPadding({ left: 44, legend: paceLegend })}
							x="date"
							y="hours"
							xScale={scaleTime()}
							yDomain={[0, null]}
							yNice
							series={[
								{
									key: 'expected',
									label: paceConfig.expected.label,
									color: paceConfig.expected.color,
									data: expectedLine,
									props: { 'stroke-dasharray': '5 4' }
								},
								{
									key: 'logged',
									label: paceConfig.logged.label,
									color: paceConfig.logged.color,
									data: loggedLine,
									props: { strokeWidth: 2 }
								}
							]}
							props={{
								spline: { motion: legendMotion },
								xAxis: {
									tickLength: TICK_LENGTH,
									tickOcclusion: X_TICK_OCCLUSION,
									format: (d: Date) => dayMonth.format(d),
									ticks: 5
								},
								yAxis: {
									tickLength: TICK_LENGTH,
									tickLabelProps: Y_TICK_LABEL,
									format: (v: number) => `${v} h`
								}
							}}
						>
							{#snippet tooltip()}
								<Chart.Tooltip
									labelFormatter={(d: Date) => weekdayDayMonth.format(d)}
									formatter={hoursRow}
								/>
							{/snippet}
							{#snippet legend({ context })}
								<Legend {context} bind:height={paceLegend} />
							{/snippet}
						</LineChart>
					</Chart.Container>
				{/snippet}
			</LazyChart>
		</Card.Content>
	</Card.Root>
{:else}
	<Card.Root class="@container/card">
		<Card.Header>
			<Card.Title>Hours each day</Card.Title>
			<Card.Description>
				By client. Currently aiming for {formatHours(
					summary.expected / Math.max(1, summary.workingDays)
				)} h a working day.
			</Card.Description>
		</Card.Header>
		<Card.Content class="px-2 pt-4 sm:px-6 sm:pt-6">
			<LazyChart class="h-64">
				{#snippet children({ BarChart, Chart, legendMotion })}
					<Chart.Container config={dailyConfig} class="aspect-auto h-64 w-full">
						<BarChart
							padding={chartPadding({ left: 44 })}
							data={daily}
							x="date"
							xScale={scaleBand().padding(0.2)}
							seriesLayout="stack"
							series={shownClients.map(({ client, color }) => ({
								key: client.id,
								label: client.name,
								color
							}))}
							props={{
								bars: { radius: 2, strokeWidth: 0, motion: legendMotion },
								xAxis: {
									tickLength: TICK_LENGTH,
									tickOcclusion: X_TICK_OCCLUSION,
									// The 1st and every fifth day, as the axis's only ticks, so on a narrow chart its
									// overlap check thins these rather than every day.
									ticks: daily
										.map((row) => row.date)
										.filter((date) => {
											const day = parseIsoDate(date).getDate();
											return day === 1 || day % 5 === 0;
										}),
									format: dayLabel
								},
								yAxis: {
									tickLength: TICK_LENGTH,
									tickLabelProps: Y_TICK_LABEL,
									format: (v: number) => `${v} h`
								}
							}}
						>
							{#snippet tooltip()}
								<Chart.Tooltip
									labelFormatter={(date: string) => weekdayDayMonth.format(parseIsoDate(date))}
									formatter={hoursRow}
								/>
							{/snippet}
						</BarChart>
					</Chart.Container>
				{/snippet}
			</LazyChart>
			<!-- Each client's share stands as the chart's key, so the chart draws none of its own. -->
			<div class="mt-6 px-2 sm:px-0">
				<ClientBars totals={summary.clients} {clients} />
			</div>
		</Card.Content>
	</Card.Root>
{/if}
