<script lang="ts">
	import { chartPadding, TICK_LENGTH, X_TICK_OCCLUSION, Y_TICK_LABEL } from '#lib/chart-padding.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import type { ChartConfig } from '#lib/components/ui/chart/chart-utils.js';
	import LazyChart from '#lib/components/LazyChart.svelte';
	import { formatHours, parseIsoDate } from '#lib/format.js';
	import type { MonthSummary } from '#lib/calendar.js';
	import type { Client } from '#lib/worklog.js';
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
		split = false
	}: {
		/** Which of the month's two charts: its pace, or its hours each day. */
		chart: 'pace' | 'daily';
		summary: MonthSummary;
		clients: Client[];
		today: string;
		/** Under the pace chart's title: what the rest of the month asks of each day, or how it went. */
		note?: string;
		/**
		 * Whether the days' chart has the split between clients under it: in every month or in none, so
		 * the card is as tall in a month with one client's hours.
		 */
		split?: boolean;
	} = $props();

	/**
	 * The days the pace chart is zoomed to, after a drag across it, or nothing for the whole month.
	 * Another month starts whole again.
	 */
	let zoom = $derived.by<[Date, Date] | undefined>(() => (summary.month, undefined));

	/** The month from its first day to its last, which the pace chart shows unless it is zoomed. */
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

	/**
	 * Every day of the month, so a tooltip opens on the days ahead too, a holiday among them. Those
	 * have no hours logged yet, so the logged line and the shading between the two stop at today.
	 */
	const paceDays = $derived(
		summary.days.map((day) => ({
			date: parseIsoDate(day.date),
			expected: day.cumulativeExpected,
			logged: day.date <= today ? day.cumulativeLogged : undefined
		}))
	);
	const hasLogged = (day: (typeof paceDays)[number]) => day.logged !== undefined;
	const loggedLine = $derived(paceDays.filter(hasLogged));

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
	 * bands of days off. The name is in the day's tooltip, as one as long as "Hari Jadi Yang
	 * di-Pertua Negeri Pulau Pinang" runs off the plot.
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

	/** A holiday's hatching: quieter once it has passed. */
	const hatching = ({ passed }: { passed: boolean }) => ({
		size: 5,
		lines: {
			rotate: 45,
			color: passed ? 'var(--muted-foreground)' : 'var(--primary)',
			opacity: passed ? 0.35 : 0.5
		}
	});

	/**
	 * The clients with time this month, which are the ones the chart and its split show. One with a
	 * target share and no hours was listed at 0%.
	 */
	const worked = $derived(summary.clients.filter((total) => total.hours > 0));
	const shownClients = $derived(
		clients
			.map((client, index) => ({ client, color: clientColor(client, index) }))
			.filter(({ client }) => worked.some((total) => total.client.id === client.id))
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

{#snippet holidayMark()}
	<span
		class="size-2.5 shrink-0 rounded-[2px] bg-[repeating-linear-gradient(45deg,var(--primary)_0_1px,transparent_1px_3px)] opacity-70"
		aria-hidden="true"
	></span>
{/snippet}

<!--
	Quieter than the date over it, under the legend's mark for one. A name can run to a dozen words,
	which took three lines of the tooltip, so it keeps to one.
-->
{#snippet holidayOn(day: Date | string)}
	{@const holiday = holidays.find(({ date, at }) => day === date || +day === +at)}
	{#if holiday}
		<div class="flex max-w-48 items-center gap-1.5 text-muted-foreground">
			{@render holidayMark()}
			<span class="truncate">{holiday.name}</span>
		</div>
	{/if}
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
		<Card.Content class="relative px-2 pt-4 sm:px-6 sm:pt-6">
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
							data={paceDays}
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
									data: paceDays,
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
									<Threshold defined={hasLogged}>
										{#snippet above()}
											<Area
												y0="logged"
												y1="expected"
												defined={hasLogged}
												class="fill-status-paid/15"
											/>
										{/snippet}
										{#snippet below()}
											<Area
												y0="logged"
												y1="expected"
												defined={hasLogged}
												class="fill-destructive/15"
											/>
										{/snippet}
									</Threshold>
								{/if}
								{#each holidays as { date, from, at, passed } (date)}
									<AnnotationRange x={[from, at]} pattern={hatching({ passed })} />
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
									note={holidayOn}
									formatter={hoursRow}
								/>
							{/snippet}
							{#snippet legend({ context })}
								<!-- In every month, so the two beside it stay where they are in one with no holiday. -->
								<Legend {context} bind:height={paceLegend}>
									{#snippet after()}
										<span class="flex items-center gap-1.5 px-2 py-0.5">
											{@render holidayMark()}
											Public holiday
										</span>
									{/snippet}
								</Legend>
							{/snippet}
						</LineChart>
					</Chart.Container>
				{/snippet}
			</LazyChart>
			<!-- A tooltip needs a pointer, so a screen reader has the names here. -->
			{#if holidays.length > 0}
				<ul class="sr-only" aria-label="Public holidays">
					{#each holidays as { date, at, name } (date)}
						<li>{dayMonth.format(at)}: {name}</li>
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
				By client. Currently aiming for {formatHours(dailyTarget)} h a working day.
			</Card.Description>
		</Card.Header>
		<!--
			A wide card sets the split beside the days, in the room a second row left empty on its right;
			a narrower one runs the sheet the card's whole width under them.
		-->
		<Card.Content
			class={[
				'grid gap-6 px-2 pt-4 sm:px-6 sm:pt-6',
				split &&
					'@[45rem]/card:grid-cols-[minmax(0,1fr)_18rem] @[45rem]/card:items-start @[45rem]/card:gap-8'
			]}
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
									note={holidayOn}
									formatter={hoursRow}
								/>
							{/snippet}
						</BarChart>
					</Chart.Container>
				{/snippet}
			</LazyChart>
			<!-- Each client's share stands as the chart's key, so the chart draws none of its own. -->
			{#if split}
				<!-- Beside the chart, the sheet starts level with the top of the plot. -->
				<div class="px-2 sm:px-0 @[45rem]/card:pt-4.5">
					<ClientBars totals={worked} {clients} class="max-w-none" />
				</div>
			{/if}
		</Card.Content>
	</Card.Root>
{/if}
