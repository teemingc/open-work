<script lang="ts">
	import { chartPadding, TICK_LENGTH, X_TICK_OCCLUSION, Y_TICK_LABEL } from '#lib/chart-padding.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import type { ChartConfig } from '#lib/components/ui/chart/chart-utils.js';
	import LazyChart from '#lib/components/LazyChart.svelte';
	import { formatHours, parseIsoDate } from '#lib/format.js';
	import type { Client, MonthSummary } from '#lib/worklog.js';
	import { scaleBand, scaleTime } from 'd3-scale';
	import { cubicInOut } from 'svelte/easing';
	import { prefersReducedMotion } from 'svelte/motion';
	import { Button } from '#lib/components/ui/button/index.js';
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

	/**
	 * The days the pace chart is zoomed to, after a drag across it, or nothing for the whole month.
	 * Another month starts whole again.
	 */
	let zoom = $derived.by<[Date, Date] | undefined>(() => (summary.month, undefined));

	/**
	 * The month from its first day to its last. The chart's own rows stop at today, for the shading
	 * between the lines, so its axes are given the whole month and the most hours either line reaches.
	 */
	const wholeMonth = $derived<[Date, Date]>([
		parseIsoDate(summary.days[0].date),
		parseIsoDate(summary.days[summary.days.length - 1].date)
	]);

	/** Eases the axis to and from a zoom, unless the reader asked for less motion. */
	const zoomMotion = $derived(
		prefersReducedMotion.current
			? undefined
			: ({ type: 'tween', duration: 250, easing: cubicInOut } as const)
	);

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
		summary.days.map((day) => ({ date: parseIsoDate(day.date), expected: day.cumulativeExpected }))
	);
	// Stops at today: the days ahead have nothing logged yet. Each day carries the hours expected
	// by then too, for the shading between the two lines.
	const loggedLine = $derived(
		summary.days
			.filter((day) => day.date <= today)
			.map((day) => ({
				date: parseIsoDate(day.date),
				logged: day.cumulativeLogged,
				expected: day.cumulativeExpected
			}))
	);

	/**
	 * The stretches with no hours expected, weekends and holidays, as bands behind the lines, so a
	 * flat run of the expected line has its reason drawn under it. A band starts at the working day
	 * before, where the line goes flat, and ends on the last day off.
	 */
	const daysOff = $derived.by(() => {
		const bands: { from: Date; to: Date }[] = [];
		summary.days.forEach((day, index, days) => {
			if (day.kind === 'work' || (index > 0 && days[index - 1].kind !== 'work')) return;
			let end = index;
			while (days[end + 1] && days[end + 1].kind !== 'work') end++;
			bands.push({
				from: parseIsoDate(days[Math.max(0, index - 1)].date),
				to: parseIsoDate(days[end].date)
			});
		});
		return bands;
	});

	/** Where the logged line ends today, and how far it is from the hours expected by then. */
	const now = $derived.by(() => {
		const day = summary.days.find((day) => day.date === today);
		if (!day) return undefined;
		const gap = day.cumulativeLogged - day.cumulativeExpected;
		return {
			at: parseIsoDate(day.date),
			hours: day.cumulativeLogged,
			label:
				gap === 0 ? 'On pace' : `${formatHours(Math.abs(gap))} h ${gap > 0 ? 'ahead' : 'behind'}`,
			// Written towards the side with room: the line ends near the right edge late in a month.
			placement:
				Number(day.date.slice(8)) > summary.days.length / 2
					? ('top-left' as const)
					: ('top-right' as const)
		};
	});

	/**
	 * The month's public holidays, a replacement day among them, as lines down the pace chart, so
	 * how far off the next one is and the gaps between them are distances to see. Each line carries
	 * only its date, on the side with more of the month to write in, and a holiday a few days after
	 * another has its date a line lower so the two do not run together. The names are listed under
	 * the chart, where one as long as "Hari Jadi Yang di-Pertua Negeri Pulau Pinang" wraps instead
	 * of running off the plot.
	 */
	const holidays = $derived.by(() => {
		let previous: { day: number; row: number } | undefined;
		return summary.days
			.filter((day) => day.kind === 'holiday')
			.map((holiday) => {
				const day = Number(holiday.date.slice(8));
				const row = previous && day - previous.day < 5 ? 1 - previous.row : 0;
				previous = { day, row };
				return {
					date: holiday.date,
					at: parseIsoDate(holiday.date),
					name: holiday.name ?? 'Holiday',
					passed: holiday.date < today,
					row,
					placement: day > summary.days.length / 2 ? ('top-left' as const) : ('top-right' as const)
				};
			});
	});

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
			<!-- Dragging across the chart zooms to those days; this is the way back. -->
			{#if zoom}
				<Card.Action>
					<Button variant="outline" size="sm" onclick={() => (zoom = undefined)}>
						Whole month
					</Button>
				</Card.Action>
			{/if}
		</Card.Header>
		<Card.Content class="px-2 pt-4 sm:px-6 sm:pt-6">
			<LazyChart class="h-64">
				{#snippet children({
					LineChart,
					AnnotationLine,
					AnnotationPoint,
					AnnotationRange,
					Area,
					Threshold,
					Chart,
					Legend,
					legendMotion
				})}
					<Chart.Container config={paceConfig} class="aspect-auto h-64 w-full">
						<LineChart
							padding={chartPadding({ left: 44, legend: paceLegend })}
							motion={zoomMotion}
							xDomain={zoom ?? wholeMonth}
							xPadding={[8, 8]}
							yPadding={[8, 0]}
							brush={{
								onBrushEnd: ({ brush }) => {
									const [from, to] = brush.x;
									if (brush.active && from instanceof Date && to instanceof Date) zoom = [from, to];
									brush.reset();
								}
							}}
							data={loggedLine}
							x="date"
							y={['logged', 'expected']}
							xScale={scaleTime()}
							yDomain={[0, Math.max(summary.expected, summary.logged)]}
							yNice
							series={[
								{
									key: 'expected',
									label: paceConfig.expected.label,
									color: paceConfig.expected.color,
									data: expectedLine,
									value: 'expected',
									props: { 'stroke-dasharray': '5 4' }
								},
								{
									key: 'logged',
									label: paceConfig.logged.label,
									color: paceConfig.logged.color,
									data: loggedLine,
									value: 'logged',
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
							{#snippet belowMarks()}
								{#each daysOff as band (band.from.getTime())}
									<AnnotationRange x={[band.from, band.to]} class="fill-muted/60" />
								{/each}
								<!-- Between the two lines: green where the hours logged lead, red where they trail. -->
								<Threshold>
									{#snippet above()}
										<Area y0="logged" y1="expected" class="fill-status-paid/15" />
									{/snippet}
									{#snippet below()}
										<Area y0="logged" y1="expected" class="fill-destructive/15" />
									{/snippet}
								</Threshold>
								{#each holidays as holiday (holiday.date)}
									<AnnotationLine
										x={holiday.at}
										label={dayMonth.format(holiday.at)}
										labelPlacement={holiday.placement}
										labelXOffset={6}
										labelYOffset={2 + holiday.row * 14}
										props={{
											// Marked important: the chart container strokes every line in the border's colour.
											line: {
												class: holiday.passed ? 'stroke-muted-foreground!' : 'stroke-primary!',
												strokeWidth: 1.5
											},
											label: {
												class: holiday.passed
													? 'fill-muted-foreground text-xs font-medium'
													: 'fill-foreground text-xs font-medium'
											}
										}}
									/>
								{/each}
							{/snippet}
							{#snippet aboveMarks()}
								{#if now}
									<AnnotationPoint
										x={now.at}
										y={now.hours}
										r={4}
										label={now.label}
										labelPlacement={now.placement}
										labelXOffset={10}
										labelYOffset={12}
										props={{
											circle: { class: 'fill-card stroke-(--color-chart-balance) stroke-2' },
											label: { class: 'fill-foreground text-xs font-medium' }
										}}
									/>
								{/if}
							{/snippet}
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
			<!-- What the dated lines in the chart are. A name takes as many lines as it needs here. -->
			{#if holidays.length > 0}
				<ul aria-label="Public holidays" class="mt-4 flex flex-col gap-1 px-2 text-sm sm:px-0">
					{#each holidays as holiday (holiday.date)}
						<li class="flex gap-3">
							<span class="w-12 shrink-0 text-muted-foreground tabular-nums">
								{dayMonth.format(holiday.at)}
							</span>
							<span class={holiday.passed ? 'text-muted-foreground' : 'font-medium'}>
								{holiday.name}
							</span>
						</li>
					{/each}
				</ul>
			{/if}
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
		<!--
			A wide card sets the split beside the days, in the room a second row left empty on its right;
			a narrower one runs the sheet the card's whole width under them.
		-->
		<Card.Content
			class="grid gap-6 px-2 pt-4 sm:px-6 sm:pt-6 @3xl/card:grid-cols-[minmax(0,1fr)_18rem] @3xl/card:items-start @3xl/card:gap-8"
		>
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
								bars: {
									radius: 2,
									strokeWidth: 0,
									motion: legendMotion
								},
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
			<div class="px-2 sm:px-0">
				<ClientBars totals={summary.clients} {clients} class="max-w-none" />
			</div>
		</Card.Content>
	</Card.Root>
{/if}
