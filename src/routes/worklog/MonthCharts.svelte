<script lang="ts">
	import { chartPadding, TICK_LENGTH, X_TICK_OCCLUSION, Y_TICK_LABEL } from '#lib/chart-padding.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import type { ChartConfig } from '#lib/components/ui/chart/chart-utils.js';
	import LazyChart from '#lib/components/LazyChart.svelte';
	import { formatHours, parseIsoDate } from '#lib/format.js';
	import type { Client, ClientTotal, MonthSummary } from '#lib/worklog.js';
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
		note,
		listed = []
	}: {
		/** Which of the month's two charts: its pace, or its hours each day. */
		chart: 'pace' | 'daily';
		summary: MonthSummary;
		clients: Client[];
		today: string;
		/** Under the pace chart's title: what the rest of the month asks of each day, or how it went. */
		note?: string;
		/**
		 * The clients the days' chart lists under it in every month, whether or not the month has
		 * their hours: those still worked for, and those archived with time anywhere in the log.
		 */
		listed?: Client[];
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
	 * The stretches with no hours expected, weekends and holidays, as bands behind both charts, so a
	 * flat run of the expected line, or days without bars, have their reason drawn under them. The
	 * pace chart's band starts at the working day before, where the line goes flat; the days' chart
	 * has a column for each day, so its band covers only the days off.
	 */
	const daysOff = $derived.by(() => {
		const bands: { before: string; from: string; to: string }[] = [];
		summary.days.forEach((day, index, days) => {
			if (day.kind === 'work' || (index > 0 && days[index - 1].kind !== 'work')) return;
			let end = index;
			while (days[end + 1] && days[end + 1].kind !== 'work') end++;
			bands.push({
				before: days[Math.max(0, index - 1)].date,
				from: day.date,
				to: days[end].date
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
	 * The month's public holidays, a replacement day among them, as hatched bands on both charts, so
	 * a holiday reads apart from a weekend and how far off the next one is is a distance to see. On
	 * the pace chart a band runs from the day before, where the expected line goes flat, like the
	 * bands of days off, and the dates and names are listed under the chart, in the bands' order,
	 * where a name as long as "Hari Jadi Yang di-Pertua Negeri Pulau Pinang" wraps instead of running
	 * off the plot.
	 */
	const holidays = $derived(
		summary.days.flatMap((holiday, index, days) =>
			holiday.kind === 'holiday'
				? {
						date: holiday.date,
						from: parseIsoDate(days[Math.max(0, index - 1)].date),
						at: parseIsoDate(holiday.date),
						name: holiday.name ?? 'Holiday',
						passed: holiday.date < today
					}
				: []
		)
	);

	/**
	 * The date of the holiday whose row under the chart is pointed at or focused, so its band stands
	 * out in the chart with its date over it, the way a legend's entry picks out its series.
	 */
	let pointedHoliday = $state<string>();

	/** A holiday's hatching: quieter once it has passed, and solid while its row is pointed at. */
	const hatching = ({ passed, pointed = false }: { passed: boolean; pointed?: boolean }) => ({
		size: 5,
		lines: {
			rotate: 45,
			color: pointed || !passed ? 'var(--primary)' : 'var(--muted-foreground)',
			opacity: pointed ? 1 : passed ? 0.35 : 0.5
		}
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

	/**
	 * Each client's share of the month under the days' chart: the clients with time in it, then the
	 * others listed at none, so the key has as many figures in a month one client had no hours in,
	 * and is as tall. Left out, the card was a row of figures shorter in such a month, and had no
	 * key at all in a month only one client had hours in.
	 */
	const shares = $derived<ClientTotal[]>([
		...summary.clients,
		...listed
			.filter((client) => !summary.clients.some((total) => total.client.id === client.id))
			.map((client) => ({ client, hours: 0, amount: 0, rate: 0, mixedRates: false }))
	]);

	/** The hours a working day is aiming for, drawn across the days as the line their bars are read against. */
	const dailyTarget = $derived(summary.expected / Math.max(1, summary.workingDays));
	/** The most hours the days' axis has to reach: the longest day, or the target while every day is under it. */
	const dailyMax = $derived(Math.max(dailyTarget, ...summary.days.map((day) => day.logged)) || 1);
	/**
	 * The most hours the pace chart's axis has to reach. Both axes keep an hour of height in a month
	 * with nothing logged and nothing expected, which has its charts all the same.
	 */
	const paceMax = $derived(Math.max(summary.expected, summary.logged) || 1);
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
								// The zoom is this card's own, so Whole month can undo it. Left on, the chart
								// also keeps the dragged days itself, over the xDomain it is given, and the
								// button then changed nothing.
								zoomOnBrush: false,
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
							yDomain={[0, paceMax]}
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
								{#each daysOff as band (band.from)}
									<AnnotationRange
										x={[parseIsoDate(band.before), parseIsoDate(band.to)]}
										class="fill-muted/60"
									/>
								{/each}
								<!--
									Between the two lines: green where the hours logged lead, red where they trail.
									Not in a month still to come, which has no logged line to shade up to: the
									shading then ran to the expected line's days, which have no hours logged.
								-->
								{#if loggedLine.length > 0}
									<Threshold>
										{#snippet above()}
											<Area y0="logged" y1="expected" class="fill-status-paid/15" />
										{/snippet}
										{#snippet below()}
											<Area y0="logged" y1="expected" class="fill-destructive/15" />
										{/snippet}
									</Threshold>
								{/if}
								{#each holidays as holiday (holiday.date)}
									{@const pointed = pointedHoliday === holiday.date}
									<AnnotationRange
										x={[holiday.from, holiday.at]}
										pattern={hatching({ passed: holiday.passed, pointed })}
										label={pointed ? dayMonth.format(holiday.at) : undefined}
										labelPlacement="top"
										labelYOffset={2}
										props={{
											// Outlined in the card's colour, so the hatching does not run through the date.
											label: {
												class:
													'fill-foreground stroke-card! stroke-[5px]! text-xs font-medium [paint-order:stroke]'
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
											// Outlined in the card's colour, to read over a band's hatching and the lines.
											label: {
												class:
													'fill-foreground stroke-card! stroke-[5px]! text-xs font-medium [paint-order:stroke] [stroke-linejoin:round]'
											}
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
			<!--
				What the hatched bands in the chart are. A name takes as many lines as it needs here, and
				pointing at a row, focusing it or tapping it picks out its band. The list keeps the room of
				two rows, which is as many as most months have, and a month with none says so in it: the
				card was two rows shorter in such a month, and the cards under it moved up.
			-->
			<div class="mt-4 min-h-11 px-2 text-sm sm:px-0 pointer-coarse:min-h-21">
				{#if holidays.length === 0}
					<p
						class="text-muted-foreground pointer-coarse:flex pointer-coarse:min-h-10 pointer-coarse:items-center"
					>
						No public holidays this month.
					</p>
				{:else}
					<ul aria-label="Public holidays" class="flex flex-col gap-1">
						{#each holidays as holiday (holiday.date)}
							<li>
								<button
									type="button"
									class="flex w-full gap-3 rounded-sm text-left pointer-coarse:min-h-10 pointer-coarse:items-center"
									onpointerenter={() => (pointedHoliday = holiday.date)}
									onpointerleave={() => (pointedHoliday = undefined)}
									onfocus={() => (pointedHoliday = holiday.date)}
									onblur={() => (pointedHoliday = undefined)}
								>
									<span class="w-12 shrink-0 text-muted-foreground tabular-nums">
										{dayMonth.format(holiday.at)}
									</span>
									<span
										class={pointedHoliday === holiday.date
											? 'text-foreground'
											: holiday.passed
												? 'text-muted-foreground'
												: 'font-medium'}
									>
										{holiday.name}
									</span>
								</button>
							</li>
						{/each}
					</ul>
				{/if}
			</div>
		</Card.Content>
	</Card.Root>
{:else}
	<Card.Root class="@container/card">
		<Card.Header>
			<Card.Title>Hours each day</Card.Title>
			<Card.Description>
				By client. Currently aiming for {formatHours(dailyTarget)} h a working day.
			</Card.Description>
		</Card.Header>
		<!--
			A wide card sets the split beside the days, in the room a second row left empty on its right;
			a narrower one runs the sheet the card's whole width under them.
		-->
		<Card.Content
			class="grid gap-6 px-2 pt-4 sm:px-6 sm:pt-6 @[45rem]/card:grid-cols-[minmax(0,1fr)_18rem] @[45rem]/card:items-start @[45rem]/card:gap-8"
		>
			<LazyChart class="h-64">
				{#snippet children({ BarChart, AnnotationRange, Chart, legendMotion })}
					<Chart.Container config={dailyConfig} class="aspect-auto h-64 w-full">
						<BarChart
							padding={chartPadding({ left: 44 })}
							data={daily}
							x="date"
							xScale={scaleBand().padding(0.2)}
							seriesLayout="stack"
							yDomain={[0, dailyMax]}
							yNice
							annotations={[
								{
									type: 'line',
									y: dailyTarget,
									label: `Target ${formatHours(dailyTarget)} h`,
									labelPlacement: 'top-right',
									labelXOffset: 4,
									labelYOffset: 4,
									props: {
										line: { class: 'stroke-foreground/70!', dashArray: [4, 3] },
										// Outlined in the card's colour, so a bar that passes the line does not run through it.
										label: {
											class:
												'fill-foreground stroke-card! stroke-[5px]! text-xs font-medium [paint-order:stroke]'
										}
									}
								}
							]}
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
							{#snippet belowMarks()}
								{#each daysOff as band (band.from)}
									<AnnotationRange x={[band.from, band.to]} class="fill-muted/60" />
								{/each}
								{#each holidays as { date, passed } (date)}
									<AnnotationRange x={[date, date]} pattern={hatching({ passed })} />
								{/each}
							{/snippet}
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
				<ClientBars totals={shares} {clients} class="max-w-none" />
			</div>
		</Card.Content>
	</Card.Root>
{/if}
