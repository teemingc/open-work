<script lang="ts">
	import LazyChart from '#lib/components/LazyChart.svelte';
	import * as Card from '#lib/components/ui/card/index.js';
	import { formatHours, parseIsoDate } from '#lib/format.js';
	import { dayHabits, type YearSummary } from '#lib/worklog.js';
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

	/** A run of days this long has gone through a weekend without a day off. */
	const LONG_RUN = 7;

	const shortDate = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short' });
	const WEEKDAYS = [
		'Sundays',
		'Mondays',
		'Tuesdays',
		'Wednesdays',
		'Thursdays',
		'Fridays',
		'Saturdays'
	];

	const habits = $derived(dayHabits({ summary, today }));

	const count = (amount: number, one: string) => `${amount} ${one}${amount === 1 ? '' : 's'}`;

	/**
	 * The weekday that runs lightest, or when the weekdays tell nothing apart, the one thing that
	 * did most to make the pace: behind, the empty days or the short ones,
	 * whichever left more hours unworked, and ahead the long days or the days off worked.
	 */
	const cause = $derived.by(() => {
		const { empty, short, long, off, lightest } = habits;
		if (lightest) {
			return `${WEEKDAYS[lightest.weekday]} are the lightest day, ${formatHours(lightest.average)} h on average.`;
		}
		if (empty.hours + short.hours + long.hours + off.hours === 0) {
			return 'Every working day has exactly its hours.';
		}
		if (summary.pace < 0) {
			return empty.hours >= short.hours
				? `${count(empty.days, 'working day')} ${empty.days === 1 ? 'has' : 'have'} nothing logged.`
				: `${count(short.days, 'working day')} fell short of ${short.days === 1 ? 'its' : 'their'} hours.`;
		}
		return long.hours >= off.hours
			? `${count(long.days, 'working day')} ran over ${long.days === 1 ? 'its' : 'their'} hours.`
			: `${count(off.days, 'day')} off ${off.days === 1 ? 'was' : 'were'} worked.`;
	});

	/** How much rest there was: the longest run without a day off, or the weekends worked. */
	const rest = $derived.by(() => {
		const { streak, weekends } = habits;
		if (streak && streak.days >= LONG_RUN) {
			// No-break spaces, so the dates stay on one line.
			const range = shortDate
				.formatRange(parseIsoDate(streak.from), parseIsoDate(streak.to))
				.replace(/\s/g, '\u00a0');
			return `The longest run without a day off was ${streak.days} days, ${range}.`;
		}
		if (weekends.worked > 0) {
			return `Work reached into ${weekends.worked} of the ${count(weekends.total, 'weekend')}.`;
		}
		return weekends.total > 0 ? 'Every weekend was kept free.' : '';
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
			{cause}
			{rest}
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
		<!-- The key the squares need, now the description tells what the year's days add up to. -->
		<ul class="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
			<li class="flex items-center gap-1.5">
				<span class="size-3 border bg-card" aria-hidden="true"></span>
				Nothing logged
			</li>
			<li class="flex items-center gap-1.5">
				Less
				<span class="flex" aria-hidden="true">
					{#each SHADES.slice(1) as shade (shade)}
						<span class="size-3 border border-l-0 first:border-l" style:background={shade}></span>
					{/each}
				</span>
				More, to {formatHours(hoursPerDay * 1.25)} h
			</li>
			<li class="flex items-center gap-1.5">
				<span class="size-3 border bg-muted" aria-hidden="true"></span>
				Day off or still to come
			</li>
		</ul>
	</Card.Content>
</Card.Root>
