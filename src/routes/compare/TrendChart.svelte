<script lang="ts">
	import { scaleUtc } from 'd3-scale';
	import { chartPadding, TICK_LENGTH, X_TICK_OCCLUSION, Y_TICK_LABEL } from '#lib/chart-padding.js';
	import { compactFormat, moneyFormat } from '#lib/chart-format.js';
	import LazyChart from '#lib/components/LazyChart.svelte';
	import MoneyRow from '#lib/components/MoneyRow.svelte';
	import type { ChartConfig } from '#lib/components/ui/chart/chart-utils.js';
	import type { Tooltip as ChartTooltip } from '#lib/components/ui/chart/index.js';
	import type { TrendPoint } from './comparison';

	interface Line {
		slug: string;
		name: string;
		color: string;
		currency: string;
		points: TrendPoint[];
	}

	let {
		lines,
		split = false
	}: {
		/** A line for each collective, with a point for each of its months. */
		lines: Line[];
		/** A chart for each collective on its own scale, so a small one is not flattened by a large one. */
		split?: boolean;
	} = $props();

	/** How tall the chart's legend is, so the plot leaves it room. */
	let legendHeight = $state(20);
	let width = $state(0);

	/** Names go at the ends of the lines where there is room beside the plot for them. */
	const LABELS_FROM = 560;
	/** Longer names are cut short at the end of a line, and the legend and tooltip give them whole. */
	const LABEL_CHARACTERS = 14;
	/** The least space between two names at the ends of lines, so close lines keep their names apart. */
	const LABEL_GAP = 15;

	const monthYear = new Intl.DateTimeFormat('en', {
		month: 'short',
		year: 'numeric',
		timeZone: 'UTC'
	});

	const currencies = $derived([...new Set(lines.map((line) => line.currency))]);
	/** The axis is in the collectives' currency, or in plain numbers when they do not share one. */
	const axis = $derived(
		currencies.length === 1
			? compactFormat(currencies[0])
			: new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
	);
	const money = $derived(new Map(lines.map((line) => [line.slug, moneyFormat(line.currency)])));

	const config = $derived(
		Object.fromEntries(
			lines.map((line) => [line.slug, { label: line.name, color: line.color }])
		) satisfies ChartConfig
	);
	const series = $derived(
		lines.map((line) => ({
			key: line.slug,
			label: line.name,
			color: line.color,
			data: line.points
		}))
	);
	const values = $derived(lines.flatMap((line) => line.points.map((point) => point.value)));

	const labelled = $derived(width >= LABELS_FROM);
	const shortName = (name: string) =>
		name.length > LABEL_CHARACTERS ? `${name.slice(0, LABEL_CHARACTERS - 1)}…` : name;
	/** Room for the longest name at 12px, about 7px a character, and its dot. */
	const labelRoom = $derived(
		labelled ? 20 + 7 * Math.max(0, ...lines.map((line) => shortName(line.name).length)) : 8
	);

	/** Each shown line's name level with its end, pushed down past the one above, lifted to fit. */
	function endLabels({
		yScale,
		height,
		shown
	}: {
		yScale: (value: number) => number;
		height: number;
		shown: (slug: string) => boolean;
	}) {
		const ends = lines
			.filter((line) => line.points.length && shown(line.slug))
			.map((line) => ({ ...line, y: yScale(line.points.at(-1)!.value) }))
			.sort((a, b) => a.y - b.y);
		for (let i = 1; i < ends.length; i++) {
			ends[i].y = Math.max(ends[i].y, ends[i - 1].y + LABEL_GAP);
		}
		const over = (ends.at(-1)?.y ?? 0) - height;
		if (over > 0) for (const end of ends) end.y -= over;
		return ends;
	}
</script>

{#snippet tooltipFor(Chart: { Tooltip: typeof ChartTooltip })}
	<Chart.Tooltip labelFormatter={(d: Date) => monthYear.format(d)} ranked>
		{#snippet formatter({ value, name, item })}
			{const format = $derived(money.get(String(item.key)))}
			{#if typeof value === 'number' && format}
				<MoneyRow {value} {name} color={item.color} money={format} signed />
			{/if}
		{/snippet}
	</Chart.Tooltip>
{/snippet}

{#if split}
	<!-- Each collective on its own scale, so the shape of a small one's line shows beside a large one's. -->
	<ul class="grid gap-x-6 gap-y-5 @xl/card:grid-cols-2">
		{#each lines as line (line.slug)}
			{const last = $derived(line.points.at(-1))}
			{const own = $derived(line.points.map((point) => point.value))}
			<li class="min-w-0">
				<div class="flex items-baseline gap-2 px-2 text-sm sm:px-0">
					<span
						class="size-2.5 shrink-0 self-center rounded-full"
						style:background={line.color}
						aria-hidden="true"
					></span>
					<span class="min-w-0 truncate font-medium">{line.name}</span>
					{#if last}
						<span class="ml-auto shrink-0 text-muted-foreground tabular-nums">
							{money.get(line.slug)?.format(last.value)}
						</span>
					{/if}
				</div>
				<LazyChart class="h-40">
					{#snippet children({ Chart, LineChart })}
						<Chart.Container
							config={{ [line.slug]: { label: line.name, color: line.color } }}
							class="aspect-auto h-40 w-full"
						>
							<LineChart
								padding={chartPadding({ top: 12 })}
								x="date"
								y="value"
								xScale={scaleUtc()}
								yDomain={[Math.min(0, ...own), Math.max(0, ...own)]}
								yNice
								series={[
									{ key: line.slug, label: line.name, color: line.color, data: line.points }
								]}
								props={{
									spline: { strokeWidth: 2 },
									highlight: { points: { class: 'pointer-events-none' } },
									xAxis: {
										tickLength: TICK_LENGTH,
										tickOcclusion: X_TICK_OCCLUSION,
										format: (d: Date) => monthYear.format(d),
										ticks: 3
									},
									yAxis: {
										tickLength: TICK_LENGTH,
										tickLabelProps: Y_TICK_LABEL,
										format: (v: number) => compactFormat(line.currency).format(v),
										ticks: 3
									}
								}}
							>
								{#snippet tooltip()}
									{@render tooltipFor(Chart)}
								{/snippet}
							</LineChart>
						</Chart.Container>
					{/snippet}
				</LazyChart>
			</li>
		{/each}
	</ul>
{:else}
	<!-- Short enough to leave room for the header on a phone held sideways. -->
	<div bind:clientWidth={width}>
		<LazyChart class="h-[min(22rem,65svh)]">
			{#snippet children({ Chart, Legend, LineChart })}
				<Chart.Container {config} class="aspect-auto h-[min(22rem,65svh)] w-full">
					<LineChart
						padding={chartPadding({ legend: legendHeight, right: labelRoom })}
						x="date"
						y="value"
						xScale={scaleUtc()}
						yDomain={[Math.min(0, ...values), Math.max(0, ...values)]}
						yNice
						{series}
						props={{
							spline: { strokeWidth: 2 },
							highlight: { points: { class: 'pointer-events-none' } },
							xAxis: {
								tickLength: TICK_LENGTH,
								tickOcclusion: X_TICK_OCCLUSION,
								format: (d: Date) => monthYear.format(d),
								ticks: 6
							},
							yAxis: {
								tickLength: TICK_LENGTH,
								tickLabelProps: Y_TICK_LABEL,
								format: (v: number) => axis.format(v)
							}
						}}
					>
						{#snippet aboveMarks({ context })}
							{#if labelled}
								<!-- Names in one column beside the plot, so no line is matched to the legend by colour. -->
								{#each endLabels( { yScale: context.yScale, height: context.height, shown: (slug) => context.series.isVisible(slug) } ) as end (end.slug)}
									<g class="pointer-events-none" aria-hidden="true">
										<circle cx={context.width + 6} cy={end.y} r="3" fill={end.color} />
										<text
											x={context.width + 13}
											y={end.y}
											dy="0.35em"
											paint-order="stroke"
											stroke-width="4"
											class="fill-foreground stroke-card! text-xs font-medium"
										>
											{shortName(end.name)}
										</text>
									</g>
								{/each}
							{/if}
						{/snippet}
						{#snippet tooltip()}
							{@render tooltipFor(Chart)}
						{/snippet}
						{#snippet legend({ context })}
							<Legend {context} bind:height={legendHeight} />
						{/snippet}
					</LineChart>
				</Chart.Container>
			{/snippet}
		</LazyChart>
	</div>
{/if}
