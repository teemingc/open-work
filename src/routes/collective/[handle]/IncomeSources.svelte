<script lang="ts">
	import { TooltipLink } from '#lib/tooltip-link.svelte.js';
	import { chartPadding, TICK_LENGTH, X_TICK_OCCLUSION, Y_TICK_LABEL } from '#lib/chart-padding.js';
	import { Badge, badgeVariants } from '#lib/components/ui/badge/index.js';
	import { cn } from '#lib/utils.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import type { ChartConfig } from '#lib/components/ui/chart/chart-utils.js';
	import { scaleBand, scalePoint } from 'd3-scale';
	import { Asterisk, ExternalLink, Users } from '@lucide/svelte';
	import {
		bandTickLabel,
		bandTicks,
		compactFormat,
		monthLabel,
		moneyFormat,
		periodPhrase
	} from '#lib/chart-format.js';
	import { backerStatus, transactionsUrl, type Backer, type SizeTier } from '#lib/financials.js';
	import BackerWaffle from './BackerWaffle.svelte';
	import LogoMark from './LogoMark.svelte';
	import { stackMarks } from './mark-stack.js';
	import MoneyRow from '#lib/components/MoneyRow.svelte';
	import { getGivingNow, type IncomeSources } from '#lib/collective-stats.remote.js';

	let {
		income,
		received,
		slug,
		currency,
		months,
		partialKey,
		range,
		backersOnly = false
	}: {
		/**
		 * Passed in rather than awaited here: values derived after a top-level `await` stop caching
		 * once it resolves, and the chart, drawn later as it scrolls into view, would lock up the page.
		 */
		income: IncomeSources;
		/** All that came in over these months, contributions or not. */
		received: number;
		/** The collective. */
		slug: string;
		currency: string;
		months: string[];
		partialKey?: string;
		range: '1y' | '2y' | 'all';
		/** Only who gives, for a fund, which passes on one or two big gifts rather than living on them. */
		backersOnly?: boolean;
	} = $props();

	/** How tall the chart's legend is, so the plot leaves it room. */
	let legendHeight = $state(20);

	const CONTRIBUTION_KINDS = ['CONTRIBUTION', 'ADDED_FUNDS', 'BALANCE_TRANSFER'];
	/** Gave the most, then less, then least: fading shades of the income colour. */
	/** The others' size tiers as recurring and one-off giving, recurring first, each with its totals. */
	function givingGroups(tiers: SizeTier[]) {
		return [true, false]
			.map((recurring) => {
				const group = tiers.filter((tier) => tier.recurring === recurring);
				return {
					recurring,
					tiers: group,
					count: group.reduce((sum, tier) => sum + tier.count, 0),
					amount: group.reduce((sum, tier) => sum + tier.amount, 0)
				};
			})
			.filter((group) => group.tiers.length);
	}

	/**
	 * When the contributions were fetched, which a backer's status is judged against: against today,
	 * a list fetched weeks ago would show everyone in it as stopped.
	 */
	const now = $derived(new Date(income.fetchedAt));
	const money = $derived(moneyFormat(currency));
	const compact = $derived(compactFormat(currency));
	const percent = new Intl.NumberFormat('en-US', { style: 'percent' });
	const monthYear = new Intl.DateTimeFormat('en', {
		month: 'short',
		year: 'numeric',
		timeZone: 'UTC'
	});

	const rows = $derived(
		months.map((month) => {
			const found = income.months.find((m) => m.month === month);
			return {
				month,
				recurring: Math.round(found?.recurring ?? 0),
				oneOff: Math.round(found?.oneOff ?? 0),
				transferred: Math.round(found?.transferred ?? 0)
			};
		})
	);
	/**
	 * Summed before rounding: rounding each month first can drift the total by up to 50¢ a month,
	 * enough for a backer's exact amount to come to more than 100% of it.
	 */
	const inRange = $derived(income.months.filter((m) => months.includes(m.month)));
	const recurring = $derived(inRange.reduce((sum, m) => sum + m.recurring, 0));
	const transferred = $derived(inRange.reduce((sum, m) => sum + m.transferred, 0));
	const total = $derived(inRange.reduce((sum, m) => sum + m.recurring + m.oneOff, 0));

	/**
	 * The top backers, with everyone else as two rows rather than one: the others who gave regularly
	 * and those who gave once or now and then, each in its place by size, so neither hides in a tooltip.
	 */
	const backers = $derived(
		income.backers[range]
			.flatMap((backer) =>
				backer.slug || !backer.tiers?.length
					? [{ ...backer, recurring: undefined as boolean | undefined }]
					: givingGroups(backer.tiers).map((group) => ({
							...backer,
							name: `${group.count} other ${group.recurring ? 'recurring' : 'one-off'} ${group.count === 1 ? 'contributor' : 'contributors'}`,
							amount: group.amount,
							tiers: group.tiers,
							recurring: group.recurring
						}))
			)
			.sort((a, b) => b.amount - a.amount)
	);
	/** A backer's share of everything contributed in the range: rounded, but never down to a misleading 0%. */
	const shareLabel = (amount: number) => {
		const share = total ? amount / total : 0;
		return amount > 0 && share < 0.01 ? '<1%' : percent.format(share);
	};
	/** The biggest single backer: not the others together, nor a platform passing on many gifts. */
	const biggest = $derived(backers.find((backer) => backer.slug && !backer.channel));
	const topShare = $derived(total && biggest ? biggest.amount / total : 0);

	const contributionsUrl = ({ month }: { month: string }) =>
		transactionsUrl({ slug, month, kinds: CONTRIBUTION_KINDS });
	const contributionsLink = new TooltipLink(contributionsUrl);
	const backersLink = new TooltipLink(contributionsUrl);

	const config = {
		recurring: { label: 'Recurring', color: 'var(--color-chart-income)' },
		oneOff: { label: 'One-off', color: 'var(--color-chart-income-muted)' }
	} satisfies ChartConfig;

	/** Recurring backers at the end of `month`: the count of the latest month up to it with any change. */
	const activeAt = (month: string) =>
		income.recurring.findLast((m) => m.month <= month)?.active ?? 0;

	/** The same month a year earlier, as YYYY-MM. */
	const yearEarlier = (month: string) => `${Number(month.slice(0, 4)) - 1}${month.slice(4)}`;

	/**
	 * Each month with the count a year earlier, left out before the first backer started, when there
	 * is nothing to compare with.
	 */
	const changes = $derived(
		months.map((month) => {
			const found = income.recurring.find((m) => m.month === month);
			const earlier = yearEarlier(month);
			return {
				month,
				started: found?.started ?? 0,
				stopped: found?.stopped ?? 0,
				startedBy: found?.startedBy ?? [],
				stoppedBy: found?.stoppedBy ?? [],
				active: activeAt(month),
				yearBefore: earlier >= income.recurring[0].month ? activeAt(earlier) : undefined
			};
		})
	);
	const compared = (d: { yearBefore?: number }) => d.yearBefore !== undefined;
	/** The top backers' logos on the line: this big, and stacked this far apart in a busy month. */
	const MARK_RADIUS = 7;
	const MARK_STEP = 2 * MARK_RADIUS + 5;
	/** From a mark's centre to the outside of the ring around it. */
	const MARK_EXTENT = MARK_RADIUS + 2.25;
	/** The top backers shown below, the ones whose starts and stops are marked on the line. */
	const topSlugs = $derived(
		new Set(backers.filter((backer) => backer.slug && !backer.channel).map((backer) => backer.slug))
	);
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
	/** The top backers who stopped giving regularly, listed or marked on the line. */
	const stoppedTop = $derived(
		[
			...new Set([
				...backers
					.filter(
						(backer) =>
							backer.slug &&
							!backer.channel &&
							backer.history &&
							backerStatus({ ...backer.history, now }) === 'Stopped'
					)
					.map((backer) => backer.slug),
				...topChanges.flatMap((change) => change.stops.map((backer) => backer.slug))
			])
		].sort()
	);
	/** Where each of them still gives regularly, asked of Open Collective once they are known. */
	const givingNow = $derived(stoppedTop.length ? getGivingNow(stoppedTop) : undefined);
	/**
	 * Whether a backer who stopped giving here stopped all their regular giving on Open Collective,
	 * or still gives elsewhere: a budget cut reads differently from leaving this collective alone.
	 * Nothing until known.
	 */
	function stoppedWhere(backer: string): 'everywhere' | 'here' | undefined {
		const elsewhere = givingNow?.current?.[backer]?.filter((other) => other !== slug);
		if (!elsewhere) return undefined;
		return elsewhere.length ? 'here' : 'everywhere';
	}
	/** What the asterisk on a Stopped badge means. */
	const STOPPED_EVERYWHERE = 'No longer contributes to anyone on Open Collective';
	/** How many who started or stopped a tooltip names, before saying how many more. */
	const NAMED_BACKERS = 4;
	const started = $derived(changes.reduce((sum, row) => sum + row.started, 0));
	const stopped = $derived(changes.reduce((sum, row) => sum + row.stopped, 0));
	const activeNow = $derived(income.recurring.at(-1)?.active ?? 0);
	/** Counts of backers, formatted for the rows that otherwise show money. */
	const whole = new Intl.NumberFormat('en-US');

	const changeConfig = {
		active: { label: 'Contributing regularly', color: 'var(--color-chart-income)' },
		yearBefore: { label: 'A year earlier', color: 'var(--color-muted-foreground)' },
		started: { label: 'Started', color: 'var(--color-chart-income)' },
		stopped: { label: 'Stopped', color: 'var(--color-chart-expenses)' }
	} satisfies ChartConfig;
	import LazyChart from '#lib/components/LazyChart.svelte';
	import YearOnYearLegend from './YearOnYearLegend.svelte';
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
				{#if stopped && topSlugs.has(backer.slug) && stoppedWhere(backer.slug) === 'everywhere'}
					<span class="shrink-0 text-muted-foreground/70">everywhere</span>
				{/if}
			</li>
		{/each}
		{#if backers.length > NAMED_BACKERS}
			<li class="text-muted-foreground">and {backers.length - NAMED_BACKERS} more</li>
		{/if}
	</ul>
{/snippet}

{#snippet row({ value, name, item }: { value: unknown; name: string; item: { color?: string } })}
	{#if typeof value === 'number'}
		<MoneyRow {value} {name} color={item.color} {money} />
	{/if}
{/snippet}

{#if total === 0}
	<Card.Root class="animate-in duration-300 fade-in">
		<Card.Header>
			<Card.Title>Contributions</Card.Title>
			<Card.Description>
				No contributions {periodPhrase(months) || 'yet'}.
				{#if received >= 1}
					{money.format(received)} arrived without being recorded as contributions.
				{/if}
			</Card.Description>
		</Card.Header>
	</Card.Root>
{:else}
	<!-- Cards may shrink below their longest name, which wraps instead of widening the page. -->
	<div
		class={[
			'grid animate-in gap-4 duration-300 fade-in *:min-w-0 md:gap-6',
			!backersOnly && '@5xl/main:grid-cols-2'
		]}
	>
		<!--
			Two charts stacked beside the backers list, at their own heights: stretched to the list's, a
			chart grew far taller than it is wide.
		-->
		{#if !backersOnly}
			<div class="flex flex-col gap-4 self-start md:gap-6">
				<Card.Root>
					<Card.Header>
						<Card.Title>Recurring and one-off contributions</Card.Title>
						<Card.Description>
							{money.format(total)} contributed {periodPhrase(months)}, {percent.format(
								total ? recurring / total : 0
							)} of it from recurring contributions.
							{#if transferred}
								{total - transferred < 0.005 ? 'All of it' : money.format(transferred)} was moved from
								other accounts' balances on Open Collective, not paid in.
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
										onTooltipClick={contributionsLink.click}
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
											tooltip: { context: { locked: contributionsLink.locked } }
										}}
									>
										{#snippet tooltip()}
											<Chart.Tooltip
												labelFormatter={(key: string) => monthLabel({ key, partialKey })}
												formatter={row}
												link={contributionsLink}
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

				{#if income.recurring.length}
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
									<Chart.Container
										config={changeConfig}
										class="aspect-auto h-56 w-full cursor-pointer"
									>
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
											onTooltipClick={backersLink.click}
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
												tooltip: { context: { locked: backersLink.locked } }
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
	in the ring's colour it was hard to read at this size. Grey when there was only room to
	count both together. A count of ten or more is squeezed to the disc's width.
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
												{const hovered = $derived(
													context.tooltip.data as (typeof changes)[number] | null
												)}
												<Chart.Tooltip
													labelFormatter={(key: string) => monthLabel({ key, partialKey })}
													link={backersLink}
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
				{/if}
			</div>
		{/if}

		<!-- At its own height too: stretched to the charts beside it, it ended in blank card. -->
		<Card.Root class="@container self-start">
			<Card.Header>
				<Card.Title>Contribution frequency</Card.Title>
				<Card.Description>
					<!-- Says the period first, as every figure below, the others' split included, covers it. -->
					What each contributor contributed {periodPhrase(months)}, and how often.
					<!-- On a collective the share panel says this, beside the shares it is about. -->
					{#if topShare && backersOnly}
						The biggest contributed {percent.format(topShare)} of the total.
					{/if}
				</Card.Description>
			</Card.Header>
			<Card.Content>
				<!--
					Two columns on a wide card, still ranked top to bottom, as in the share panel's legend:
					in one, each amount sat a card's width away from its name.
				-->
				<ol class="flex flex-col gap-5 text-sm @3xl:block @3xl:columns-2 @3xl:gap-x-12">
					{#each backers as backer (backer.slug || backer.name)}
						<!--
							A ledger entry: the logo beside the name, which may take as many lines as it needs, and
							the amount at the top right whatever the name does. Shares are left to the share panel,
							except on a fund, which has none.
						-->
						<li
							class="grid break-inside-avoid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-0.5 @3xl:not-last:mb-5"
						>
							{#if backer.slug}
								<!-- Their avatar or logo, as in "Expenses by recipient", or a blank disc without one. The link's `before` reaches back over it and 24px below the name, over the details, so the logo opens the same page and the whole is at least 44px tall to tap. Not above the name: at the top of the second column that part is drawn at the foot of the first, over its last badge. -->
								{#if backer.imageUrl}
									<img
										src={backer.imageUrl}
										alt=""
										class="row-span-2 size-8 rounded-full border bg-card object-cover"
										loading="lazy"
									/>
								{:else}
									<span class="row-span-2 size-8 rounded-full border bg-muted"></span>
								{/if}
								<!-- eslint-disable svelte/no-navigation-without-resolve -- external site -->
								<a
									href={transactionsUrl({
										slug,
										account: backer.slug,
										kinds: CONTRIBUTION_KINDS
									})}
									target="_blank"
									rel="noreferrer"
									class="relative justify-self-start font-medium text-pretty wrap-break-word before:absolute before:top-0 before:right-0 before:-bottom-6 before:-left-11 hover:underline @xl/main:text-base"
								>
									{backer.name}<!-- Within the text and joined to its last word, so the icon never wraps alone. -->&#8288;<ExternalLink
										class="ml-1.5 inline size-3 align-baseline text-muted-foreground"
									/>
									<span class="sr-only">(opens in a new tab)</span>
								</a>
								<!-- eslint-enable svelte/no-navigation-without-resolve -->
							{:else}
								<span
									class="row-span-2 flex size-8 items-center justify-center rounded-full bg-muted text-muted-foreground"
								>
									<Users class="size-4" aria-hidden="true" />
								</span>
								<!-- Everyone outside the top backers. The page cannot leave those out, so it lists every contribution in these months. -->
								<!-- eslint-disable svelte/no-navigation-without-resolve -- external site -->
								<a
									href={transactionsUrl({
										slug,
										between: { from: months[0], to: months[months.length - 1] },
										kinds: CONTRIBUTION_KINDS
									})}
									target="_blank"
									rel="noreferrer"
									class="relative justify-self-start font-medium text-pretty text-muted-foreground before:absolute before:top-0 before:right-0 before:-bottom-6 before:-left-11 hover:text-foreground hover:underline @xl/main:text-base"
								>
									{backer.name}&#8288;<ExternalLink class="ml-1.5 inline size-3 align-baseline" />
									<span class="sr-only">(opens in a new tab)</span>
								</a>
								<!-- eslint-enable svelte/no-navigation-without-resolve -->
							{/if}
							<span class="flex items-baseline gap-2 tabular-nums">
								<!-- A fund has no share panel, so each entry says its own share. -->
								{#if backersOnly}
									<span class="text-muted-foreground">{shareLabel(backer.amount)}</span>
								{/if}
								<span class="font-display font-medium text-(--heading) @xl/main:text-base">
									{money.format(backer.amount)}
								</span>
							</span>
							{#if backer.tiers?.length}
								<!-- How many gave how much, and for those who give regularly, what that averages a month. -->
								<div
									class="col-span-2 col-start-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm text-muted-foreground @3xl/main:text-xs"
								>
									<span>
										{backer.tiers
											.map(
												(tier) =>
													`${tier.count} ${
														tier.max === null
															? `contributed ${money.format(tier.min)}+`
															: tier.min === 0
																? `contributed under ${money.format(tier.max)}`
																: `contributed ${money.format(tier.min)}–${money.format(tier.max - 1)}`
													}`
											)
											.join(', ')}
									</span>
									{#if backer.recurring}
										<span class="basis-full">
											<Badge variant="secondary">
												{money.format(backer.amount / months.length)} a month on average
											</Badge>
										</span>
									{/if}
								</div>
							{/if}
							{#if backer.history}
								{const status = $derived(backerStatus({ ...backer.history, now }))}
								{const per = $derived(
									backer.history.frequency === 'MONTHLY'
										? 'month'
										: backer.history.frequency === 'YEARLY'
											? 'year'
											: undefined
								)}
								{const first = $derived(backer.history.first.slice(0, 7))}
								{const active = $derived(months.filter((month) => month >= first).length)}
								<div
									class="col-span-2 col-start-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm text-muted-foreground @3xl/main:text-xs"
								>
									<!-- Shortens to "Oct 2026" or "Mar – May 2026" when the ends share a month or year. -->
									<span>
										{monthYear.formatRange(
											new Date(backer.history.first),
											new Date(backer.history.last)
										)},
									</span>
									<span>
										{backer.history.contributions}
										{backer.history.contributions === 1 ? 'contribution' : 'contributions'}
									</span>
									<!--
									A platform passes on many people's money in batches that Open Collective records as
									one-off, whatever each person chose, so it gets an average per month instead of a
									frequency, counted from its first contribution in these months.
								-->
									<!-- Always on its own line under the dates and the count it describes, so the badges start in one column instead of wherever that text stops. -->
									<span
										class={[
											'flex basis-full flex-wrap items-center gap-x-2 gap-y-1',
											// A platform with no month to average over has no badge, and an empty line would still take its gap.
											backer.channel && !active && 'hidden'
										]}
									>
										{#if backer.channel}
											{#if active}
												<Badge variant="secondary">
													{money.format(backer.amount / active)} a month on average
												</Badge>
											{/if}
										{:else if status === 'Stopped'}
											<!--
													An asterisk when it stopped all its regular giving on Open Collective, not only
													here, which hovering with a mouse or a tap on a phone explains. A plain "Stopped"
													already means here.
												-->
											{#if stoppedWhere(backer.slug) === 'everywhere'}
												<Popover.Root>
													<Popover.Trigger
														openOnHover
														openDelay={200}
														class={cn(badgeVariants({ variant: 'outline' }), 'hover:bg-muted')}
													>
														Stopped<Asterisk class="-ml-0.5 size-2.5!" aria-hidden="true" />
														<span class="sr-only">: {STOPPED_EVERYWHERE}</span>
													</Popover.Trigger>
													<Popover.Content class="w-64 p-3 text-sm" align="start">
														{STOPPED_EVERYWHERE}
													</Popover.Content>
												</Popover.Root>
											{:else}
												<Badge variant="outline">Stopped</Badge>
											{/if}
											{#if per}
												<span class="whitespace-nowrap">
													was {money.format(backer.history.lastAmount)} a {per}
												</span>
											{/if}
										{:else if per}
											<Badge variant="secondary">
												{money.format(backer.history.lastAmount)} a {per}
											</Badge>
										{:else}
											<Badge variant="secondary">
												{backer.history.lastTransfer ? 'Balance transfer' : status}
											</Badge>
										{/if}
									</span>
								</div>
							{/if}
						</li>
					{/each}
				</ol>
			</Card.Content>
		</Card.Root>

		<!-- What share each backer, platform and everyone else gives. A fund's few backers are clear without it. -->
		{#if !backersOnly}
			<BackerWaffle
				backers={income.backers[range]}
				{money}
				period={periodPhrase(months)}
				{topShare}
			/>
		{/if}
	</div>
{/if}
