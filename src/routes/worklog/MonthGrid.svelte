<script lang="ts">
	import LazyChart from '#lib/components/LazyChart.svelte';
	import * as Card from '#lib/components/ui/card/index.js';
	import { formatHours, parseIsoDate } from '#lib/format.js';
	import type { MonthSummary } from '#lib/worklog.js';

	let {
		summary,
		hoursPerDay,
		today
	}: { summary: MonthSummary; hoursPerDay: number; today: string } = $props();

	const longDate = new Intl.DateTimeFormat('en', {
		weekday: 'short',
		day: 'numeric',
		month: 'short'
	});
	const weekday = new Intl.DateTimeFormat('en', { weekday: 'short' });
	const weekdayLong = new Intl.DateTimeFormat('en', { weekday: 'long' });
	const monthYear = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' });
	/** Sunday to Saturday, the order the grid's columns run in. 4 January 1970 was a Sunday. */
	const WEEKDAYS = Array.from({ length: 7 }, (_, day) => {
		const date = new Date(1970, 0, 4 + day);
		return { short: weekday.format(date), long: weekdayLong.format(date) };
	});

	/**
	 * The colours a square's fill runs through by how far the day's hours are from its target, short
	 * of it or over it alike: green on the target, yellow a third of the target off, orange two thirds
	 * off, and red with nothing logged or twice the target. They are the same in both themes, and all
	 * take the one dark ink, so no square's figure depends on a pale tint over the card behind it.
	 */
	const STOPS = ['var(--heat-1)', 'var(--heat-2)', 'var(--heat-3)', 'var(--heat-4)'];
	/** The ink on a coloured square, and the ink of today's date on a disc of that ink. */
	const ON_HEAT = { ink: 'fill-(--heat-ink)', onInk: 'fill-background dark:fill-foreground' };
	/**
	 * A day's fill: the two colours its distance from the target falls between, mixed by how far it is
	 * from one to the other, so every half hour shifts the shade and no two days share a band. A
	 * weekend or holiday has no target, so its hours run from yellow to red at a full day's target and
	 * are never green.
	 */
	function shade(hours: number, workday: boolean) {
		const ofTarget = (part: number) => (hoursPerDay > 0 ? Math.min(1, part / hoursPerDay) : 0);
		const at = workday
			? ofTarget(Math.abs(hours - hoursPerDay)) * (STOPS.length - 1)
			: 1 + ofTarget(hours) * (STOPS.length - 2);
		const from = Math.min(Math.floor(at), STOPS.length - 2);
		const share = Math.round((at - from) * 100);
		return `color-mix(in oklch, ${STOPS[from + 1]} ${share}%, ${STOPS[from]})`;
	}

	/** The widest a square gets, so a card the page's whole width does not draw a month a screen tall. */
	const WIDEST = 56;

	/**
	 * The most weeks a month touches. The grid keeps the room of them all, as a wall calendar does,
	 * so the card is as tall in a month of four or five weeks as in one of six, and what is under it
	 * does not move when the month changes.
	 */
	const MOST_WEEKS = 6;

	/**
	 * Each day with its hours and what to call it. A working day gone by with nothing logged is a
	 * zero, the furthest a day gets under its target. A day that expected none, or is still to come, has no figure and
	 * is drawn greyed with its date muted, and a day off is hatched as well, so the three are told
	 * apart by more than a tint.
	 */
	const days = $derived(
		summary.days.map((day) => {
			const hours =
				day.logged > 0 ? day.logged : day.kind === 'work' && day.date <= today ? 0 : null;
			const workday = day.kind === 'work';
			const off = !workday && day.logged === 0;
			return {
				date: parseIsoDate(day.date),
				hours,
				workday,
				off,
				isToday: day.date === today,
				status: hours
					? !workday
						? `${formatHours(hours)} h on ${day.kind === 'weekend' ? 'a weekend' : (day.name ?? 'a holiday')}`
						: hours === hoursPerDay
							? `${formatHours(hours)} h, on target`
							: `${formatHours(hours)} h, ${formatHours(Math.abs(hours - hoursPerDay))} h ${hours > hoursPerDay ? 'over' : 'under'} the target`
					: off
						? (day.name ?? 'Day off')
						: hours === 0
							? 'Nothing logged'
							: 'Still to come'
			};
		})
	);

	const start = $derived(days[0].date);
	/** The day after the month's last: the grid draws the days before its end. */
	const end = $derived(new Date(start.getFullYear(), start.getMonth() + 1, 1));
	/** A row for each week the month touches, from the Sunday on or before its first day. */
	const weeks = $derived(Math.ceil((days.length + start.getDay()) / 7));

	/**
	 * The same days as rows of weeks, Sunday to Saturday, for the table a screen reader is given in
	 * place of the drawing. A week's days outside the month are gaps. Every cell is keyed by the
	 * calendar day it stands for, a gap included, and every row by its Sunday, so going to another
	 * month replaces the rows rather than rewriting them in place.
	 */
	const table = $derived(
		Array.from({ length: weeks }, (_, week) => {
			const cells = WEEKDAYS.map((_, weekday) => {
				const offset = week * 7 + weekday - start.getDay();
				return {
					key: new Date(start.getFullYear(), start.getMonth(), 1 + offset).getTime(),
					day: offset < 0 ? undefined : days[offset]
				};
			});
			return { key: cells[0].key, cells };
		})
	);

	/**
	 * What each day of the week has averaged so far, over the days counted: those worked, and the
	 * working days gone by with nothing logged. A day of the week with none counted has no figure.
	 */
	const averages = $derived(
		WEEKDAYS.map((_, index) => {
			const counted = days.filter((day) => day.date.getDay() === index && day.hours !== null);
			if (counted.length === 0) return undefined;
			return counted.reduce((sum, day) => sum + (day.hours ?? 0), 0) / counted.length;
		})
	);

	/**
	 * A finger has no hover, so a touch shows a day's tooltip and leaves it up until the next touch
	 * lands somewhere else. The last touch on a square is kept to tell it from one anywhere else, with
	 * what hides the tooltip it brought up.
	 */
	let touched: { event: PointerEvent; hide: () => void } | undefined;

	/** How wide the card gives the grid. */
	let width = $state(0);
	const cell = $derived(Math.min(WIDEST, Math.floor(width / 7)));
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
	The month as a wall calendar, a column for each day of the week and a row for each week, coloured
	by the day's hours against its target, with each column's average at its foot like a ledger's totals. It
	shows what the bars cannot: which day of the week runs long or short.
-->
<Card.Root>
	<Card.Header>
		<Card.Title>By weekday</Card.Title>
		<Card.Description>
			Each day's hours against the {formatHours(hoursPerDay)} h target: green on it, shading through yellow
			and orange the further from it, short or over, to red with nothing logged. Hours on a weekend or
			holiday are never green: yellow for a little, red for a full day. A day off is hatched, and a day
			still to come is grey. Under each column, what that weekday has averaged so far.
		</Card.Description>
	</Card.Header>
	<Card.Content class="px-2 pt-4 sm:px-6 sm:pt-6">
		<div bind:clientWidth={width} style:--cell="{cell}px" style:--grid="{cell * MOST_WEEKS + 1}px">
			{#if cell > 0}
				<!-- Centred in a card wider than its squares may grow, so it does not hang at one edge. -->
				<div class="mx-auto flex w-[calc(var(--cell)*7)] flex-col gap-1">
					<!--
						What a screen reader is given in place of the drawing, whose loose numbers say neither
						which is a date nor what day of the week it fell on. The box around the table is what hides
						it: a table grows to its cells whatever width it is given, and widened the page.
					-->
					<div class="sr-only">
						<table>
							<caption>Hours each day of {monthYear.format(start)}, by day of the week</caption>
							<thead>
								<tr>
									{#each WEEKDAYS as day (day.long)}
										<th scope="col">{day.long}</th>
									{/each}
								</tr>
							</thead>
							<tbody>
								{#each table as week (week.key)}
									<tr>
										{#each week.cells as { key, day } (key)}
											<td>
												{#if day}{day.date.getDate()}{day.isToday ? ' (today)' : ''}: {day.status}{/if}
											</td>
										{/each}
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
					<div class="flex flex-col gap-1" aria-hidden="true">
						<!-- Each name ends over its column's dates, which stand in the squares' top right corners. -->
						<div class="grid grid-cols-7 text-right text-xs text-muted-foreground">
							{#each WEEKDAYS as day (day.long)}
								<span class="pr-1">{day.short}</span>
							{/each}
						</div>
						<LazyChart class="h-(--grid)">
							{#snippet children({
								Chart,
								Circle,
								Layer,
								LayerChart,
								Month,
								Pattern,
								Rect,
								Text,
								TooltipRoot
							})}
								<Chart.Container config={{}} class="aspect-auto h-(--grid) w-full">
									<LayerChart
										data={days}
										x="date"
										padding={{ top: 0, right: 0, bottom: 0, left: 0 }}
									>
										{#snippet children({ context })}
											{const day = $derived(context.tooltip.data as (typeof days)[number] | null)}
											<Layer>
												<!--
												Each square is drawn here, not by Month, for the date in its corner, the hours and the
												hatching over a day off.
											-->
												<Pattern
													size={6}
													lines={{ rotate: 45, color: 'var(--muted-foreground)', opacity: 0.45 }}
												>
													{#snippet children({ pattern })}
														<Month
															{start}
															{end}
															cellSize={cell}
															monthsPerRow={1}
															monthLabel={false}
														>
															{#snippet children({ cells, cellSize })}
																{#each cells as square (square.date.getTime())}
																	{@const { hours, workday, off, isToday } =
																		square.data as (typeof days)[number]}
																	<!--
																	Each fill has the ink that reads on it. The date of a day still to come is
																	muted; a day off keeps the dark ink, which its hatching needs.
																-->
																	{@const { ink, onInk } =
																		hours === null
																			? {
																					ink: off ? 'fill-foreground' : 'fill-muted-foreground',
																					onInk: 'fill-background'
																				}
																			: ON_HEAT}
																	<Rect
																		x={square.x}
																		y={square.y}
																		width={cellSize}
																		height={cellSize}
																		fill={hours === null ? 'var(--muted)' : shade(hours, workday)}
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
																	{#if off}
																		<Rect
																			x={square.x}
																			y={square.y}
																			width={cellSize}
																			height={cellSize}
																			fill={pattern}
																			class="pointer-events-none stroke-border"
																		/>
																	{/if}
																	<!--
																		The date is small in the square's corner, as a wall calendar prints it, and the
																		hours are the large figure in its middle, so the two are not read for each other.
																		The date is fainter beside a figure, and at full strength where it stands alone, on a
																		day off or one still to come. The sizes are marked important because the chart's container sets all its text
																		to the small size.
																		A working day with nothing logged shows its zero, which its column's average counts,
																		in a lighter weight so a month of them does not outweigh the days worked.
																	-->
																	{#if isToday}
																		<!--
																			Today's date stands in a disc of the square's ink, and takes the colour that
																			reads on that.
																			The figures' heights are given because the chart centres text as if it were 16px,
																			which set this date 2px low in its disc.
																		-->
																		<Circle
																			cx={square.x + cellSize - 11}
																			cy={square.y + 11}
																			r={8}
																			class="pointer-events-none {ink}"
																		/>
																		<Text
																			x={square.x + cellSize - 11}
																			y={square.y + 11}
																			value={square.date.getDate()}
																			textAnchor="middle"
																			verticalAnchor="middle"
																			capHeight="7.1px"
																			class="pointer-events-none text-[0.625rem]! font-semibold tabular-nums {onInk}"
																		/>
																	{:else}
																		<Text
																			x={square.x + cellSize - 4}
																			y={square.y + 4}
																			value={square.date.getDate()}
																			textAnchor="end"
																			verticalAnchor="start"
																			class="pointer-events-none text-[0.625rem]! tabular-nums {ink}"
																		/>
																	{/if}
																	{#if hours !== null}
																		<Text
																			x={square.x + cellSize / 2}
																			y={square.y + cellSize * 0.56}
																			value={formatHours(hours)}
																			textAnchor="middle"
																			verticalAnchor="middle"
																			capHeight={cellSize >= 52 ? '11.36px' : '9.94px'}
																			class="pointer-events-none tabular-nums {ink} {hours
																				? 'font-semibold'
																				: ''} {cellSize >= 52 ? 'text-base!' : 'text-sm!'}"
																		/>
																	{/if}
																{/each}
															{/snippet}
														</Month>
													{/snippet}
												</Pattern>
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
					</div>
					<!-- The columns' feet, under a double rule as a ledger's totals are. -->
					<dl
						class="mt-1 grid grid-cols-7 border-t-[3px] border-double border-rule pt-1.5 text-center text-xs"
					>
						{#each WEEKDAYS as day, index (day.long)}
							{@const average = averages[index]}
							<div>
								<dt class="sr-only">{day.long} average</dt>
								<dd class="font-medium tabular-nums">
									{#if average === undefined}
										<span class="sr-only">No days counted</span>
									{:else}
										{formatHours(Math.round(average * 10) / 10)} h
									{/if}
								</dd>
							</div>
						{/each}
					</dl>
				</div>
			{/if}
		</div>
	</Card.Content>
</Card.Root>
