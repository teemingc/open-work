<script lang="ts">
	import { Star } from '@lucide/svelte';
	import LazyChart from '#lib/components/LazyChart.svelte';
	import * as Card from '#lib/components/ui/card/index.js';
	import { formatHours, parseIsoDate } from '#lib/format.js';
	import { dayStatus, HEAT, heatShade, onTarget } from '#lib/heat.js';
	import { dayHabits, type YearSummary } from '#lib/worklog.js';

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
	 * did most to make the pace: behind, the empty days or the short ones, whichever left more hours
	 * unworked, and ahead the long days, the weekend days worked or the holidays worked.
	 */
	const cause = $derived.by(() => {
		const { empty, short, long, weekend, holiday, lightest } = habits;
		if (lightest) {
			return `${WEEKDAYS[lightest.weekday]} are the lightest day, ${formatHours(lightest.average)} h on average.`;
		}
		if (empty.hours + short.hours + long.hours + weekend.hours + holiday.hours === 0) {
			return 'Every working day has exactly its hours.';
		}
		if (summary.pace < 0) {
			return empty.hours >= short.hours
				? `${count(empty.days, 'working day')} ${empty.days === 1 ? 'has' : 'have'} nothing logged.`
				: `${count(short.days, 'working day')} fell short of ${short.days === 1 ? 'its' : 'their'} hours.`;
		}
		if (long.hours >= Math.max(weekend.hours, holiday.hours)) {
			return `${count(long.days, 'working day')} ran over ${long.days === 1 ? 'its' : 'their'} hours.`;
		}
		return weekend.hours >= holiday.hours
			? `${count(weekend.days, 'weekend day')} ${weekend.days === 1 ? 'was' : 'were'} worked.`
			: `${count(holiday.days, 'public holiday')} ${holiday.days === 1 ? 'was' : 'were'} worked.`;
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
	 * a zero, the furthest a day gets under its target, and a day that expected none, or is still to
	 * come, has no figure and is drawn greyed, so a gap in the work is told from a weekend.
	 */
	const days = $derived(
		summary.months
			.flatMap((month) => month.days)
			.map((day) => {
				const hours =
					day.logged > 0 ? day.logged : day.kind === 'work' && day.date <= today ? 0 : null;
				return {
					date: parseIsoDate(day.date),
					hours,
					kind: day.kind,
					status: dayStatus({ hours, hoursPerDay, kind: day.kind, name: day.name })
				};
			})
	);

	/**
	 * A finger has no hover, so a touch shows a day's tooltip and leaves it up until the next touch
	 * lands somewhere else. The last touch on a square is kept to tell it from one anywhere else, with
	 * what hides the tooltip it brought up.
	 */
	let touched: { event: PointerEvent; hide: () => void } | undefined;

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

	/** A star any smaller than this is a blot, so squares too small for it go without. */
	const STAR = 8;
	const star = $derived(Math.floor(cell * 0.6));
</script>

<svelte:document
	onpointerdown={(event) => {
		if (touched && touched.event !== event) {
			touched.hide();
			touched = undefined;
		}
	}}
/>

<!--
	The year as a calendar, a square for each day and a column for each week, in the work log's
	colours for the day's hours against its target, with a star on each day that met it. It shows what the months' bars cannot: which weeks ran long, where the gaps were,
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
						{#snippet children({ Chart, Layer, LayerChart, Calendar, Rect, TooltipRoot })}
							<Chart.Container config={{}} class="aspect-auto h-(--row) w-full">
								<LayerChart data={days} x="date" padding={{ top: LABELS }}>
									{#snippet children({ context })}
										{const day = $derived(context.tooltip.data as (typeof days)[number] | null)}
										<Layer>
											<!-- Each square is drawn here, not by Calendar, for the work log's fill. -->
											<Calendar start={row.start} end={row.end} cellSize={cell} monthPath>
												{#snippet children({ cells, cellSize })}
													{#each cells as square (square.data.date.getTime())}
														{@const { hours, kind } = square.data as (typeof days)[number]}
														<Rect
															x={square.x}
															y={square.y}
															width={cellSize[0]}
															height={cellSize[1]}
															fill={hours == null
																? 'var(--muted)'
																: heatShade({ hours, hoursPerDay, kind })}
															class="touch-pan-y stroke-border"
															onpointerdown={(event: PointerEvent) => {
																if (event.pointerType === 'mouse') return;
																// A touch is held by the square it lands on. Let go, the squares it is
																// dragged across each get it in turn.
																const held = event.currentTarget as Element;
																if (held.hasPointerCapture(event.pointerId)) {
																	held.releasePointerCapture(event.pointerId);
																}
																touched = { event, hide: () => context.tooltip.hide() };
																context.tooltip.show(event, square.data);
															}}
															onpointermove={(event: PointerEvent) =>
																context.tooltip.show(event, square.data)}
															onpointerleave={(event: PointerEvent) => {
																// Lifting a finger leaves the square too, and would take the tooltip
																// away as soon as a tap brought it up.
																if (event.pointerType === 'mouse') context.tooltip.hide();
															}}
															onpointercancel={() => context.tooltip.hide()}
														/>
														{#if star >= STAR && hours != null && onTarget( { hours, hoursPerDay, kind } )}
															<Star
																x={square.x + (cellSize[0] - star) / 2}
																y={square.y + (cellSize[1] - star) / 2}
																size={star}
																class="pointer-events-none fill-(--heat-star) stroke-(--heat-star)"
															/>
														{/if}
													{/each}
												{/snippet}
											</Calendar>
										</Layer>
										<TooltipRoot variant="none">
											{#if day}
												<div
													class="grid gap-1 rounded-lg border border-border/50 bg-background px-2.5 py-1.5 text-xs shadow-xl"
												>
													<span class="font-medium">{longDate.format(day.date)}</span>
													<span class="text-muted-foreground tabular-nums">
														{day.status}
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
		<!--
			One key, from the green of a day on its target to the red of one far from it. A touch or the
			pointer on a square says what its day was.
		-->
		<p class="mt-4 flex items-center gap-1.5 text-xs text-muted-foreground">
			On target
			<span
				class="h-3 w-24 border"
				style:background="linear-gradient(to right in oklch, {[HEAT.target, ...HEAT.miss].join(
					', '
				)})"
				aria-hidden="true"
			></span>
			Far from it
		</p>
	</Card.Content>
</Card.Root>
