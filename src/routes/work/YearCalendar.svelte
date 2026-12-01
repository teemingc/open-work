<script lang="ts">
	import LazyChart from '#lib/components/LazyChart.svelte';
	import * as Card from '#lib/components/ui/card/index.js';
	import { formatHours, parseIsoDate } from '#lib/format.js';
	import type { YearSummary } from '#lib/worklog.js';
	import { scaleThreshold } from 'd3-scale';

	let {
		summary,
		hoursPerDay,
		today
	}: { summary: YearSummary; hoursPerDay: number; today: string } = $props();

	const longDate = new Intl.DateTimeFormat('en', {
		weekday: 'short',
		day: 'numeric',
		month: 'short'
	});

	/** Room over the squares for the months' names. */
	const LABELS = 20;
	/** Narrower than this, a year in one row makes squares too small to tell apart or to touch. */
	const ONE_ROW = 560;

	/**
	 * Every day of the months counted with its hours. A working day gone by with nothing logged is
	 * a zero, drawn as an empty square, and a day that expected none, or is still to come, has no
	 * figure and is drawn greyed, so a gap in the work is told from a weekend.
	 */
	const days = $derived(
		summary.months
			.flatMap((month) => month.days)
			.map((day) => ({
				date: parseIsoDate(day.date),
				hours: day.logged > 0 ? day.logged : day.kind === 'work' && day.date <= today ? 0 : null,
				name: day.name,
				ahead: day.date > today
			}))
	);

	/** How wide the card gives the calendar. */
	let width = $state(0);

	/** The year in one row of weeks, or in two halves on a narrow card. */
	const rows = $derived.by(() => {
		const months = summary.months;
		const halves =
			width < ONE_ROW && months.length > 6
				? [
						months.slice(0, Math.ceil(months.length / 2)),
						months.slice(Math.ceil(months.length / 2))
					]
				: [months];
		return halves.map((half) => {
			const start = parseIsoDate(half[0].days[0].date);
			const end = parseIsoDate(half[half.length - 1].days.at(-1)!.date);
			const count = half.reduce((sum, month) => sum + month.days.length, 0);
			// A column for each week from the Sunday on or before the first day.
			return { key: half[0].month, start, end, weeks: Math.ceil((count + start.getDay()) / 7) };
		});
	});

	/** The side of a square: the widest that fits the longest row, so every row's squares match. */
	const cell = $derived(Math.floor(width / Math.max(...rows.map((row) => row.weeks))));

	/**
	 * An empty square for a working day with nothing logged, then four strengths of the page's
	 * primary colour: under half a day, under a whole one, a whole one, and a quarter over it.
	 */
	const steps = $derived([0.01, hoursPerDay / 2, hoursPerDay, hoursPerDay * 1.25]);
	const SHADES = [
		'var(--card)',
		...[25, 50, 75, 100].map(
			(share) => `color-mix(in oklab, var(--primary) ${share}%, transparent)`
		)
	];
</script>

<!--
	The year as a calendar, a square for each day and a column for each week, darker the more hours
	the day has. It shows what the months' bars cannot: which weeks ran long, where the gaps were,
	and whether weekends were worked. Each row is exactly as tall as its seven squares, so nothing is
	left empty under it.
-->
<Card.Root>
	<Card.Header>
		<Card.Title>Days worked</Card.Title>
		<Card.Description>
			Darker for more hours, up to {formatHours(hoursPerDay * 1.25)} h. An empty square is a working day
			with nothing logged, and grey is a day off or still to come.
		</Card.Description>
	</Card.Header>
	<Card.Content class="px-2 pt-4 sm:px-6 sm:pt-6">
		<div
			class="flex flex-col gap-3"
			bind:clientWidth={width}
			style:--row="{LABELS + cell * 7 + 1}px"
		>
			{#if cell > 0}
				{#each rows as row (row.key)}
					<LazyChart class="h-(--row)">
						{#snippet children({ Chart, Layer, LayerChart, Calendar, TooltipRoot })}
							<Chart.Container config={{}} class="aspect-auto h-(--row) w-full">
								<LayerChart
									data={days}
									x="date"
									c="hours"
									cScale={scaleThreshold<number, string>().unknown('var(--muted)')}
									cDomain={steps}
									cRange={SHADES}
									padding={{ top: LABELS }}
								>
									{#snippet children({ context })}
										{const day = $derived(context.tooltip.data as (typeof days)[number] | null)}
										<Layer>
											<Calendar start={row.start} end={row.end} cellSize={cell} tooltip monthPath />
										</Layer>
										<TooltipRoot variant="none">
											{#if day}
												<div
													class="grid gap-1 rounded-lg border border-border/50 bg-background px-2.5 py-1.5 text-xs shadow-xl"
												>
													<span class="font-medium">{longDate.format(day.date)}</span>
													<span class="text-muted-foreground tabular-nums">
														{#if day.hours}
															{formatHours(day.hours)} h
														{:else if day.ahead}
															Still to come
														{:else}
															{day.name ?? (day.hours === 0 ? 'Nothing logged' : 'Day off')}
														{/if}
													</span>
												</div>
											{/if}
										</TooltipRoot>
									{/snippet}
								</LayerChart>
							</Chart.Container>
						{/snippet}
					</LazyChart>
				{/each}
			{/if}
		</div>
	</Card.Content>
</Card.Root>
