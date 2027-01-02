<script lang="ts">
	import { TooltipLink } from '#lib/tooltip-link.svelte.js';
	import { chartPadding, TICK_LENGTH, X_TICK_OCCLUSION, Y_TICK_LABEL } from '#lib/chart-padding.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import type { ChartConfig } from '#lib/components/ui/chart/chart-utils.js';
	import LazyChart from '#lib/components/LazyChart.svelte';
	import MoneyRow from '#lib/components/MoneyRow.svelte';
	import { scalePoint } from 'd3-scale';
	import { bandTickLabel, bandTicks, monthLabel, periodPhrase } from '#lib/chart-format.js';
	import { contributionsUrl, type Backer, type RecurringChange } from '#lib/financials.js';
	import LogoMark from './LogoMark.svelte';
	import { stackMarks } from './mark-stack.js';
	import YearOnYearLegend from './YearOnYearLegend.svelte';

	let {
		recurring,
		topSlugs,
		stoppedEverywhere,
		slug,
		months,
		partialKey
	}: {
		/** Every month anyone started or stopped in, oldest first, and at least one. */
		recurring: RecurringChange[];
		/** The top backers, the ones whose starts and stops are marked on the line. */
		topSlugs: Set<string>;
		/** Whether a top backer who stopped giving here no longer gives to anyone on Open Collective. */
		stoppedEverywhere: (backer: string) => boolean;
		/** The collective. */
		slug: string;
		months: string[];
		partialKey?: string;
	} = $props();

	const link = new TooltipLink(({ month }: { month: string }) => contributionsUrl({ slug, month }));

	/** Recurring backers at the end of `month`: the count of the latest month up to it with any change. */
	const activeAt = (month: string) => recurring.findLast((m) => m.month <= month)?.active ?? 0;

	/** The same month a year earlier, as YYYY-MM. */
	const yearEarlier = (month: string) => `${Number(month.slice(0, 4)) - 1}${month.slice(4)}`;

	/**
	 * Each month with the count a year earlier, left out before the first backer started, when there
	 * is nothing to compare with.
	 */
	const changes = $derived(
		months.map((month) => {
			const found = recurring.find((m) => m.month === month);
			const earlier = yearEarlier(month);
			return {
				month,
				started: found?.started ?? 0,
				stopped: found?.stopped ?? 0,
				startedBy: found?.startedBy ?? [],
				stoppedBy: found?.stoppedBy ?? [],
				active: activeAt(month),
				yearBefore: earlier >= recurring[0].month ? activeAt(earlier) : undefined
			};
		})
	);
	const compared = (d: { yearBefore?: number }) => d.yearBefore !== undefined;
	/** The top backers' logos on the line: this big, and stacked this far apart in a busy month. */
	const MARK_RADIUS = 7;
	const MARK_STEP = 2 * MARK_RADIUS + 5;
	/** From a mark's centre to the outside of the ring around it. */
	const MARK_EXTENT = MARK_RADIUS + 2.25;
	/**
	 * The months a top backer started or stopped giving regularly in, with the count that month to
	 * place their logos by, and how many others did the same that month, so the logos are not read
	 * as everyone who did. Where each logo goes is worked out as the chart is drawn, from the room
	 * around the point.
	 */
	const topChanges = $derived(
		changes
			.map((change) => {
				const starts = change.startedBy.filter((backer) => topSlugs.has(backer.slug));
				const stops = change.stoppedBy.filter((backer) => topSlugs.has(backer.slug));
				return {
					month: change.month,
					active: change.active,
					starts,
					stops,
					otherStarts: change.startedBy.length - starts.length,
					otherStops: change.stoppedBy.length - stops.length
				};
			})
			.filter((change) => change.starts.length || change.stops.length)
	);
	/** Only whole backers on the axis, as a count of one would otherwise tick at 0.2, 0.4 and so on. */
	const wholeTicks = (scale: { ticks?: () => number[] }) =>
		scale.ticks?.().filter(Number.isInteger);
	/** How many who started or stopped a tooltip names, before saying how many more. */
	const NAMED_BACKERS = 4;
	const started = $derived(changes.reduce((sum, row) => sum + row.started, 0));
	const stopped = $derived(changes.reduce((sum, row) => sum + row.stopped, 0));
	const activeNow = $derived(recurring.at(-1)?.active ?? 0);
	/** Counts of backers, formatted for the rows that otherwise show money. */
	const whole = new Intl.NumberFormat('en-US');

	const changeConfig = {
		active: { label: 'Contributing regularly', color: 'var(--color-chart-income)' },
		yearBefore: { label: 'A year earlier', color: 'var(--color-muted-foreground)' },
		started: { label: 'Started', color: 'var(--color-chart-income)' },
		stopped: { label: 'Stopped', color: 'var(--color-chart-expenses)' }
	} satisfies ChartConfig;
</script>

<!--
	Who started or stopped: each with their logo, a few by name, then how many more. A top backer who
	stopped all their regular giving, not only here, says "everywhere".
-->
{#snippet backerList(backers: Backer[], stopped = false)}
	<ul class="grid max-w-56 gap-1 pl-4.5">
		{#each backers.slice(0, NAMED_BACKERS) as backer, index (index)}
			<li class="flex min-w-0 items-center gap-1.5">
				{#if backer.imageUrl}
					<img
						src={backer.imageUrl}
						alt=""
						class="size-4 shrink-0 rounded-full border bg-card object-cover"
					/>
				{:else}
					<span class="size-4 shrink-0 rounded-full border bg-muted"></span>
				{/if}
				<span class="min-w-0 wrap-break-word text-muted-foreground">{backer.name}</span>
				{#if stopped && topSlugs.has(backer.slug) && stoppedEverywhere(backer.slug)}
					<span class="shrink-0 text-muted-foreground/70">everywhere</span>
				{/if}
			</li>
		{/each}
		{#if backers.length > NAMED_BACKERS}
			<li class="text-muted-foreground">and {backers.length - NAMED_BACKERS} more</li>
		{/if}
	</ul>
{/snippet}

<Card.Root>
	<Card.Header>
		<Card.Title>Recurring contributors</Card.Title>
		<Card.Description>
			{activeNow}
			{activeNow === 1 ? 'contributes' : 'contribute'} regularly now.
			{#if started || stopped}
				{started} started and {stopped} stopped {periodPhrase(months)}.
			{:else}
				None started or stopped {periodPhrase(months)}.
			{/if}
		</Card.Description>
	</Card.Header>
	<Card.Content class="flex flex-col gap-3 px-2 pt-4 sm:px-6 sm:pt-6">
		<LazyChart class="h-56">
			{#snippet children({ Area, AreaChart, Chart, Threshold })}
				<Chart.Container config={changeConfig} class="aspect-auto h-56 w-full cursor-pointer">
					<!--
						Every start and stop is in the tooltip; the line is what they add up to. Only the top
						backers' are marked on it, by their logos: starts above the line, stops below. Each
						month's point sits where the bars above centre theirs.
					-->
					<AreaChart
						padding={chartPadding({ top: Math.ceil(MARK_STEP + MARK_EXTENT) })}
						data={changes}
						x="month"
						xScale={scalePoint().padding(0.6)}
						y={['active', 'yearBefore']}
						yNice
						onTooltipClick={link.click}
						series={[
							{
								key: 'active',
								label: changeConfig.active.label,
								color: changeConfig.active.color
							}
						]}
						props={{
							xAxis: {
								tickLength: TICK_LENGTH,
								tickOcclusion: X_TICK_OCCLUSION,
								ticks: bandTicks(months),
								format: bandTickLabel
							},
							grid: { yTicks: wholeTicks },
							yAxis: {
								tickLength: TICK_LENGTH,
								tickLabelProps: Y_TICK_LABEL,
								ticks: wholeTicks,
								format: (v: number) => whole.format(v)
							},
							tooltip: { context: { locked: link.locked } }
						}}
					>
						{#snippet marks()}
							<!-- Shaded between the count and the year before, like the balance chart. -->
							<Threshold defined={compared}>
								{#snippet above({ defined })}
									<Area
										y0="active"
										y1="yearBefore"
										{defined}
										fill="color-mix(in oklab, var(--color-status-paid) 22%, transparent)"
									/>
								{/snippet}
								{#snippet below({ defined })}
									<Area
										y0="active"
										y1="yearBefore"
										{defined}
										fill="color-mix(in oklab, var(--color-destructive) 22%, transparent)"
									/>
								{/snippet}
							</Threshold>
							<Area
								y0="yearBefore"
								y1="yearBefore"
								defined={compared}
								fill="none"
								line={{ class: 'stroke-muted-foreground', 'stroke-dasharray': '2 3' }}
							/>
							<Area seriesKey="active" fill="none" line={{ strokeWidth: 2 }} />
						{/snippet}
						{#snippet aboveMarks({ context })}
							{#each topChanges as change (change.month)}
								{const x = $derived(context.xScale(change.month) ?? 0)}
								{const y = $derived(context.yScale(change.active) ?? 0)}
								<!-- Up into the padding over the plot, which fits one mark over the highest point, and down no further than the baseline. -->
								{const stack = $derived(
									stackMarks({
										starts: change.starts,
										stops: change.stops,
										otherStarts: change.otherStarts,
										otherStops: change.otherStops,
										above: y + context.padding.top,
										below: context.height - y,
										step: MARK_STEP,
										radius: MARK_EXTENT
									})
								)}
								{#each stack as mark ('item' in mark ? `${mark.kind}:${mark.item.slug}` : `count:${mark.kind}`)}
									{#if 'item' in mark}
										<g class="pointer-events-none">
											<LogoMark
												{x}
												y={y + mark.offset}
												r={MARK_RADIUS}
												name={mark.item.name}
												imageUrl={mark.item.imageUrl}
												recurring={false}
											/>
											<circle
												cx={x}
												cy={y + mark.offset}
												r={MARK_RADIUS + 1.5}
												class="fill-none {mark.kind === 'started'
													? 'stroke-chart-income'
													: 'stroke-chart-expenses'}"
												stroke-width="1.5"
											/>
										</g>
									{:else}
										<!--
											How many more started or stopped, with no logo of their own or no room for it: a
											disc and ring the size of a logo's, in the colour of what they did, around the
											number, so it reads as that many more logos. The number keeps the text colour:
											in the ring's colour it was hard to read at this size. Grey when there was only room
											to count both together. A count of ten or more is squeezed to the disc's width.
										-->
										{const label = $derived(`+${mark.more}`)}
										{const ring = $derived(
											mark.kind === 'started'
												? 'stroke-chart-income'
												: mark.kind === 'stopped'
													? 'stroke-chart-expenses'
													: 'stroke-muted-foreground'
										)}
										<g class="pointer-events-none">
											<circle
												cx={x}
												cy={y + mark.offset}
												r={MARK_RADIUS + 1.5}
												class={['fill-card', ring]}
												stroke-width="1.5"
											/>
											<text
												{x}
												y={y + mark.offset}
												text-anchor="middle"
												dominant-baseline="central"
												font-size="0.75rem"
												textLength={label.length > 2 ? 2 * MARK_RADIUS : undefined}
												lengthAdjust="spacingAndGlyphs"
												class="fill-foreground font-medium"
											>
												{label}
											</text>
										</g>
									{/if}
								{/each}
							{/each}
						{/snippet}
						{#snippet tooltip({ context })}
							{const hovered = $derived(context.tooltip.data as (typeof changes)[number] | null)}
							<Chart.Tooltip
								labelFormatter={(key: string) => monthLabel({ key, partialKey })}
								{link}
							>
								{#snippet formatter()}
									{#if hovered}
										<div class="flex w-full flex-col gap-1.5">
											<MoneyRow
												value={hovered.active}
												name={changeConfig.active.label}
												color={changeConfig.active.color}
												money={whole}
											/>
											{#if hovered.yearBefore !== undefined}
												<MoneyRow
													value={hovered.yearBefore}
													name={changeConfig.yearBefore.label}
													color={changeConfig.yearBefore.color}
													money={whole}
												/>
											{/if}
											<MoneyRow
												value={hovered.started}
												name={changeConfig.started.label}
												color={changeConfig.started.color}
												money={whole}
											/>
											{#if hovered.startedBy.length}
												{@render backerList(hovered.startedBy)}
											{/if}
											<MoneyRow
												value={hovered.stopped}
												name={changeConfig.stopped.label}
												color={changeConfig.stopped.color}
												money={whole}
											/>
											{#if hovered.stoppedBy.length}
												{@render backerList(hovered.stoppedBy, true)}
											{/if}
										</div>
									{/if}
								{/snippet}
							</Chart.Tooltip>
						{/snippet}
					</AreaChart>
				</Chart.Container>
			{/snippet}
		</LazyChart>
		<YearOnYearLegend />
	</Card.Content>
</Card.Root>
