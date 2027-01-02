<script lang="ts">
	import { resolve } from '$app/paths';
	import { compactFormat, moneyFormat, runwayLength } from '#lib/chart-format.js';
	import { chartPadding, TICK_LENGTH, X_TICK_OCCLUSION, Y_TICK_LABEL } from '#lib/chart-padding.js';
	import { getCachedIncomeSources, getCollectiveStats } from '#lib/collective-stats.remote.js';
	import LazyChart from '#lib/components/LazyChart.svelte';
	import RetryableError from '#lib/components/RetryableError.svelte';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import type { ChartConfig } from '#lib/components/ui/chart/chart-utils.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { unpaidTotals, withRecurringIncome } from '#lib/financials.js';
	import { isFund } from '#lib/grants.js';
	import { ChevronRight } from '@lucide/svelte';
	import { scaleUtc } from 'd3-scale';
	import { raiseRunway } from './raise';
	import RaiseFigure from './RaiseFigure.svelte';

	let {
		name,
		slug,
		currency,
		monthly,
		from
	}: {
		/** The client, as you call it. */
		name: string;
		/** The client's collective. */
		slug: string;
		/** The currency the client pays in. */
		currency: string;
		/** What the raise adds to the collective's spending each month. */
		monthly: number;
		/** The day the new rate would start, or nothing while the field is empty. */
		from: string;
	} = $props();

	const stats = $derived(getCollectiveStats(slug));
	/** Only when the server already has them: the collective's page reads its averages the same way. */
	const income = $derived(getCachedIncomeSources(slug));
	const data = $derived(stats.current);

	const money = $derived(moneyFormat(data?.currency ?? currency));
	const compact = $derived(compactFormat(data?.currency ?? currency));
	const monthYear = new Intl.DateTimeFormat('en', {
		month: 'short',
		year: 'numeric',
		timeZone: 'UTC'
	});

	/** What the collective has to spend: its balance less the expenses it has yet to pay. */
	const spendable = $derived(
		data ? (data.months.at(-1)?.balance ?? 0) - unpaidTotals(data.unpaid).committed : 0
	);

	/** Why the collective has no runway to compare, if it has none. */
	const unknown = $derived.by(() => {
		if (!data) return undefined;
		if (data.currency !== currency) {
			return `${data.name} holds ${data.currency} and this rate is in ${currency}, so the two cannot be compared.`;
		}
		if (data.months.every((month) => month.partial)) {
			return `${data.name} is too new to forecast.`;
		}
		// Without this, a collective that owes more than it holds read "Funded until: No end date".
		if (spendable <= 0) {
			return `${data.name} has nothing left to spend once the expenses it owes are paid, so it has no runway to compare.`;
		}
		if (isFund(data)) {
			return `${data.name} passes its money on to others, so its spending says little about its runway.`;
		}
		return undefined;
	});

	const now = $derived(new Date(data?.fetchedAt ?? 0));
	/** When the new rate starts, or now for one that would already have. */
	const starts = $derived(new Date(Math.max(now.getTime(), Date.parse(from) || 0)));
	const runway = $derived.by(() => {
		if (!data || unknown) return undefined;
		const contributions = income.current?.months;
		return raiseRunway({
			months: contributions
				? withRecurringIncome({ months: data.months, contributions })
				: data.months,
			now,
			start: spendable,
			monthly,
			from: starts
		});
	});

	const percent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 0 });
	const signed = (amount: number) =>
		`${amount < 0 ? '−' : amount > 0 ? '+' : ''}${money.format(Math.abs(amount))}`;
	const fundedUntil = (date: Date | null) => (date ? monthYear.format(date) : 'No end date');

	/** The raise in whole units, as it is shown: under half of one is no change, not a red "+$0". */
	const whole = $derived(Math.round(monthly));
	/** The raise as a share of what the collective spends a month now, like "+$677 (+10%)". */
	const spentChange = $derived.by(() => {
		const spent = runway?.now.avgExpenses ?? 0;
		if (!whole || spent <= 0) return signed(monthly);
		return `${signed(monthly)} (${monthly < 0 ? '−' : '+'}${percent.format(Math.abs(monthly) / spent)})`;
	});

	/**
	 * What the raise does to how long the collective is funded. It speaks of the runway, as the
	 * collective's own page does, rather than of money running out: the people who keep it going are
	 * who the raise is asked of.
	 */
	const runwayChange = $derived.by(() => {
		if (!runway) return { text: '', direction: 0 };
		const { now: before, then, sooner } = runway;
		if (sooner !== undefined) {
			return {
				text: `${runwayLength(Math.abs(sooner))} ${sooner > 0 ? 'shorter' : 'longer'}`,
				direction: -Math.sign(sooner)
			};
		}
		if (!before.zeroDate && then.zeroDate) {
			return { text: 'Spending overtakes income', direction: -1 };
		}
		if (before.zeroDate && !then.zeroDate) return { text: 'Income covers spending', direction: 1 };
		return { text: '', direction: 0 };
	});

	const YEAR_MS = 365.25 * 24 * 60 * 60 * 1000;
	/** The chart runs to when the money lasts longest, kept between one year and five. */
	const chartEnd = $derived.by(() => {
		const last = Math.max(
			runway?.now.zeroDate?.getTime() ?? 0,
			runway?.then.zeroDate?.getTime() ?? 0
		);
		const from = now.getTime();
		return new Date(
			Math.min(from + 5 * YEAR_MS, Math.max(from + YEAR_MS, last || from + 2 * YEAR_MS))
		);
	});
	type Point = { date: Date; balance: number };
	const line = (points: Point[]) => points.filter((point) => point.date <= chartEnd);
	const nowLine = $derived(line(runway?.now.points ?? []));
	const thenLine = $derived(line(runway?.then.points ?? []));
	/** The balance a line passes through on a date between two of its points, and none after its last. */
	function balanceOn(points: Point[], date: Date): number | undefined {
		const after = points.findIndex((point) => point.date >= date);
		if (after < 0) return undefined;
		const next = points[after];
		const before = points[after - 1];
		if (!before || next.date.getTime() === date.getTime()) return Math.round(next.balance);
		const share =
			(date.getTime() - before.date.getTime()) / (next.date.getTime() - before.date.getTime());
		return Math.round(before.balance + (next.balance - before.balance) * share);
	}
	/**
	 * Both lines on every date either has a point, so a date's tooltip reads each line's own
	 * balance. With a list of points each, it read one line's balance for both.
	 */
	const lines = $derived(
		[...new Set([...nowLine, ...thenLine].map((point) => point.date.getTime()))]
			.sort((a, b) => a - b)
			.map((time) => {
				const date = new Date(time);
				return { date, now: balanceOn(nowLine, date), then: balanceOn(thenLine, date) };
			})
	);
	const top = $derived(Math.max(0, ...lines.map((row) => Math.max(row.now ?? 0, row.then ?? 0))));

	/** Where a line reaches nothing, when that is on the chart. */
	const endOf = (date: Date | null | undefined) => (date && date <= chartEnd ? date : undefined);
	const nowEnd = $derived(endOf(runway?.now.zeroDate));
	const thenEnd = $derived(endOf(runway?.then.zeroDate));
	/** The months between the two ends, lost to a raise or won by a cut. */
	const gap = $derived.by(() => {
		if (!runway?.sooner || !runway.now.zeroDate || !runway.then.zeroDate) return undefined;
		const [first, last] = [runway.now.zeroDate, runway.then.zeroDate].sort((a, b) => +a - +b);
		if (first >= chartEnd) return undefined;
		return { x: [first, last < chartEnd ? last : chartEnd], lost: runway.sooner > 0 };
	});
	/** The new rate's start, with its label on the side that has the room. */
	const startMark = $derived.by(() => {
		if (starts <= now || starts >= chartEnd) return undefined;
		const early = +starts - +now < (+chartEnd - +now) / 2;
		return { at: starts, placement: early ? ('top-right' as const) : ('top-left' as const) };
	});

	const config = {
		now: { label: 'Rate now', color: 'var(--color-chart-balance)' },
		then: { label: 'New rate', color: 'var(--color-chart-expenses)' }
	} satisfies ChartConfig;

	let legendHeight = $state(20);
</script>

{#snippet balanceRow({
	value,
	name,
	item
}: {
	value: unknown;
	name: string;
	item: { color?: string };
})}
	<div class="flex w-full items-center gap-2">
		<span class="size-2.5 shrink-0 rounded-[2px]" style:background={item.color}></span>
		<span class="flex-1 text-muted-foreground">{name}</span>
		<span class="font-medium tabular-nums">{money.format(Number(value))}</span>
	</div>
{/snippet}

<!--
	Two parts of the raise panel's grid where it is wide: the figures beside your pay, and the chart
	across the panel under both, as tall as the room left. Stacked where it is not.
-->
<div class="flex flex-col gap-3 @xl/panel:contents">
	<section
		class="space-y-3 @xl/panel:col-start-2 @xl/panel:row-start-2"
		aria-labelledby="{slug}-raise-runway"
	>
		<div
			class="flex min-h-7 flex-wrap items-center justify-between gap-x-3 gap-y-1 pointer-coarse:min-h-10"
		>
			<!-- The heading is the way to the collective's page, with a 40px hit area. -->
			<h3 id="{slug}-raise-runway" class="font-medium">
				<a
					href={resolve('/collective/[handle]', { handle: slug })}
					class="relative inline-flex items-center gap-0.5 rounded-sm underline-offset-4 outline-none after:absolute after:-inset-2 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
				>
					{name}'s runway <ChevronRight size={14} aria-hidden="true" />
				</a>
			</h3>
			<!-- What the figures are counted from, as the collective's page counts them. -->
			{#if runway}
				<Badge variant="outline" class="font-normal text-muted-foreground tabular-nums">
					{runway.now.basis === 1 ? 'Last month' : `${runway.now.basis}-month average`}
				</Badge>
			{/if}
		</div>
		{#if stats.error}
			<div class="text-sm" role="alert">
				<RetryableError error={stats.error} onretry={() => stats.refresh()} />
			</div>
		{:else if !data}
			<div role="status">
				<span class="sr-only">Loading the collective</span>
				<!-- As tall as the figures, or the section grows as they arrive. -->
				<Skeleton class="h-53.5" />
			</div>
		{:else if unknown}
			<p class="text-sm text-muted-foreground">{unknown}</p>
		{:else if runway}
			<dl class="grid gap-px overflow-hidden rounded-lg border bg-border">
				<RaiseFigure
					lead
					good="up"
					label="Funded until"
					value={fundedUntil(runway.then.zeroDate)}
					change={runwayChange.text}
					direction={runwayChange.direction}
					from={runway.now.zeroDate ? fundedUntil(runway.now.zeroDate) : 'no end date'}
				/>
				<!-- With the income it is set against, as a net figure would repeat the same change. -->
				<RaiseFigure
					good="down"
					label="Spent a month"
					value={money.format(runway.now.avgExpenses + monthly)}
					change={spentChange}
					direction={whole}
					from={money.format(runway.now.avgExpenses)}
					note="{money.format(runway.now.avgIncome)} a month coming in"
				/>
			</dl>
		{/if}
	</section>
	{#if runway || (!data && !stats.error)}
		<div class="flex min-h-0 flex-col gap-3 @xl/panel:col-span-2 @xl/panel:row-start-3">
			{#if !data}
				<!-- Holds the chart's place, or the deductions under it drop as it arrives. -->
				<Skeleton class="max-h-[28rem] min-h-40 flex-1" />
			{:else if nowLine.length > 1}
				<LazyChart class="max-h-[28rem] min-h-40 flex-1">
					{#snippet children({
						AnnotationLine,
						AnnotationPoint,
						AnnotationRange,
						LineChart,
						Chart,
						Legend
					})}
						<Chart.Container {config} class="aspect-auto h-full min-h-40 w-full">
							<LineChart
								padding={chartPadding({ legend: legendHeight })}
								data={lines}
								x="date"
								y={['now', 'then']}
								xScale={scaleUtc()}
								xDomain={[now, chartEnd]}
								yDomain={[0, top]}
								yNice
								series={[
									{
										key: 'now',
										label: config.now.label,
										color: config.now.color,
										value: 'now',
										props: { strokeWidth: 2 }
									},
									{
										key: 'then',
										label: config.then.label,
										color: config.then.color,
										value: 'then',
										props: { strokeWidth: 2, 'stroke-dasharray': '5 4' }
									}
								]}
								props={{
									xAxis: {
										tickLength: TICK_LENGTH,
										tickOcclusion: X_TICK_OCCLUSION,
										format: (d: Date) => monthYear.format(d),
										ticks: 4
									},
									yAxis: {
										tickLength: TICK_LENGTH,
										tickLabelProps: Y_TICK_LABEL,
										format: (v: number) => compact.format(v),
										ticks: 4
									}
								}}
							>
								<!-- Each marker shows only with the lines it marks, as the legend hides and fades them. -->
								{#snippet belowMarks({ context })}
									{#if gap && context.series.isVisible('now') && context.series.isVisible('then')}
										<AnnotationRange
											x={gap.x}
											class={gap.lost ? 'fill-destructive/10' : 'fill-status-paid/10'}
										/>
									{/if}
									{#if startMark && context.series.isVisible('then')}
										<!-- Its label stands over the plot, clear of the lines, which start at the top. -->
										<AnnotationLine
											x={startMark.at}
											label="New rate"
											labelPlacement={startMark.placement}
											props={{
												line: { class: 'stroke-muted-foreground! [stroke-dasharray:2_3]' },
												label: {
													verticalAnchor: 'end',
													class: 'fill-muted-foreground text-xs'
												}
											}}
										/>
									{/if}
								{/snippet}
								{#snippet aboveMarks({ context })}
									{#if nowEnd && context.series.isVisible('now')}
										<AnnotationPoint
											x={nowEnd}
											y={0}
											r={4}
											props={{
												circle: {
													opacity: context.series.isHighlighted('now', true) ? 1 : 0.1,
													class: 'fill-background stroke-(--color-chart-balance) stroke-2'
												}
											}}
										/>
									{/if}
									{#if thenEnd && context.series.isVisible('then')}
										<AnnotationPoint
											x={thenEnd}
											y={0}
											r={4}
											props={{
												circle: {
													opacity: context.series.isHighlighted('then', true) ? 1 : 0.1,
													class: 'fill-background stroke-(--color-chart-expenses) stroke-2'
												}
											}}
										/>
									{/if}
									{#if gap && context.series.isVisible('now') && context.series.isVisible('then')}
										<!-- At the top right, which lines that run out leave empty. -->
										<AnnotationRange
											x={gap.x}
											label={runwayChange.text}
											labelPlacement="top-right"
											labelXOffset={4}
											labelYOffset={6}
											props={{
												label: {
													class: `text-xs font-medium ${gap.lost ? 'fill-destructive' : 'fill-status-paid'}`
												}
											}}
										/>
									{/if}
								{/snippet}
								{#snippet tooltip()}
									<Chart.Tooltip
										labelFormatter={(d: Date) => monthYear.format(d)}
										formatter={balanceRow}
									/>
								{/snippet}
								{#snippet legend({ context })}
									<Legend {context} bind:height={legendHeight} />
								{/snippet}
							</LineChart>
						</Chart.Container>
					{/snippet}
				</LazyChart>
			{/if}
		</div>
	{/if}
</div>
