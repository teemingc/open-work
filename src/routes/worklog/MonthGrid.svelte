<script lang="ts">
	import { Star } from '@lucide/svelte';
	import LazyChart from '#lib/components/LazyChart.svelte';
	import * as Card from '#lib/components/ui/card/index.js';
	import { formatHours, parseIsoDate } from '#lib/format.js';
	import { dayStatus, heatShade, onTarget } from '#lib/heat.js';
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

	/** The ink on a coloured square, and the ink of today's date on a disc of that ink. */
	const ON_HEAT = { ink: 'fill-(--heat-ink)', onInk: 'fill-background dark:fill-foreground' };
	/** The widest a square gets, so a card the page's whole width does not draw a month a screen tall. */
	const WIDEST = 56;

	/**
	 * The most weeks a month touches, and how many squares tall the grid is in every month. A month of
	 * fewer weeks shares that height between them, so none leaves a row empty and what is under the
	 * card does not move when the month changes.
	 */
	const MOST_WEEKS = 6;
	/** The room between two squares, as between those of the clients' sheet. */
	const GAP = 2;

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
				status: dayStatus({ hours, hoursPerDay, kind: day.kind, name: day.name })
			};
		})
	);

	const start = $derived(days[0].date);
	/** The day after the month's last: the grid draws the days before its end. */
	const end = $derived(new Date(start.getFullYear(), start.getMonth() + 1, 1));
	/** A row for each week the month touches, from the Sunday on or before its first day. */
	const weeks = $derived(Math.ceil((days.length + start.getDay()) / 7));

	/**
	 * The same days as rows of weeks, Sunday to Saturday, for the totals beside the drawing and the
	 * table a screen reader is given in place of both. A week's days outside the month are gaps.
	 * Every cell is keyed by the calendar day it stands for, a gap included, and every row by its
	 * Sunday, so going to another month replaces the rows rather than rewriting them in place.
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
			const counted = cells.flatMap(({ day }) => (day && day.hours !== null ? [day.hours] : []));
			return {
				key: cells[0].key,
				cells,
				/** The hours of the week's days in this month, or nothing with none counted yet. */
				total: counted.length > 0 ? counted.reduce((sum, hours) => sum + hours, 0) : undefined
			};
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

	/** How wide the card gives the squares, beside the weeks' totals. */
	let width = $state(0);
	const cell = $derived(Math.min(WIDEST, Math.floor(width / 7)));
	const height = $derived(cell * MOST_WEEKS);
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
	by the day's hours against its target, with each week's total at its
	row's end and, quieter, each weekday's average at its column's foot. It shows what the bars cannot:
	how the weeks compare, and which day of the week runs long or short.
-->
<Card.Root>
	<Card.Header>
		<Card.Title>Hours each week</Card.Title>
		<Card.Description>Weekday averages below.</Card.Description>
	</Card.Header>
	<Card.Content class="px-2 pt-4 sm:px-6 sm:pt-6">
		<div
			bind:clientWidth={width}
			class="mr-(--totals) [--totals:2.5rem]"
			style:--cell="{cell}px"
			style:--squares="{cell * 7}px"
			style:--grid="{height}px"
		>
			{#if cell > 0}
				<!--
					The totals stand in the margin the squares' width is measured without. Centred in a card
					wider than its squares may grow, so it does not hang at one edge.
				-->
				<div class="-mr-(--totals)">
					<div class="mx-auto flex w-[calc(var(--squares)+var(--totals))] flex-col gap-1">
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
										<th scope="col">Week total</th>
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
											<td>{week.total === undefined ? '' : `${formatHours(week.total)} h`}</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
						<div class="flex flex-col gap-1" aria-hidden="true">
							<!--
								Text here and in the squares is capped by their width: at a larger text size on a
								phone, 10.5 ran into the next day's hours and over its own date.
							-->
							<div
								class="grid w-(--squares) grid-cols-7 text-center text-[min(0.75rem,var(--cell)*0.34)] leading-4 text-muted-foreground"
							>
								{#each WEEKDAYS as day (day.long)}
									<span>{day.short}</span>
								{/each}
							</div>
							<div class="flex items-start">
								<LazyChart class="h-(--grid) w-(--squares) shrink-0">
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
													{const day = $derived(
														context.tooltip.data as (typeof days)[number] | null
													)}
													<Layer>
														<!--
												Each square is drawn here, not by Month, for the date in its corner, the hours and the
												hatching over a day off.
											-->
														<Pattern
															size={6}
															lines={{
																rotate: 45,
																color: 'var(--muted-foreground)',
																opacity: 0.45
															}}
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
																			{@const week = square.y / cellSize}
																			{@const top = Math.round((week * height) / weeks)}
																			{@const box = {
																				x: square.x + GAP / 2,
																				y: top + GAP / 2,
																				width: cellSize - GAP,
																				height:
																					Math.round(((week + 1) * height) / weeks) - top - GAP,
																				rx: 3
																			}}
																			<!--
																	Each fill has the ink that reads on it. The date of a day still to come is
																	muted; a day off keeps the dark ink, which its hatching needs.
																-->
																			{@const { ink, onInk } =
																				hours === null
																					? {
																							ink: off
																								? 'fill-foreground'
																								: 'fill-muted-foreground',
																							onInk: 'fill-background'
																						}
																					: ON_HEAT}
																			<Rect
																				{...box}
																				fill={hours === null
																					? 'var(--muted)'
																					: heatShade({ hours, hoursPerDay, workday })}
																				class="touch-pan-y stroke-transparent stroke-2"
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
																				<Rect {...box} fill={pattern} class="pointer-events-none" />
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
																			{#if hours !== null && onTarget( { hours, hoursPerDay, workday } )}
																				<!-- The day's award for meeting its target, across from its date. -->
																				<Star
																					x={square.x + 4}
																					y={top + 4}
																					size={cellSize >= 52 ? 12 : 10}
																					class="pointer-events-none fill-(--heat-star) stroke-(--heat-star)"
																				/>
																			{/if}
																			{#if isToday}
																				<!--
																			Today's date stands in a disc of the square's ink, and takes the colour that
																			reads on that.
																			The figures' heights are given because the chart centres text as if it were 16px,
																			which set this date 2px low in its disc.
																		-->
																				<Circle
																					cx={square.x + cellSize - 11}
																					cy={top + 11}
																					r={8}
																					class="pointer-events-none {ink}"
																				/>
																				<Text
																					x={square.x + cellSize - 11}
																					y={top + 11}
																					value={square.date.getDate()}
																					textAnchor="middle"
																					verticalAnchor="middle"
																					capHeight="7.1px"
																					class="pointer-events-none text-[min(0.625rem,var(--cell)*0.28)]! font-semibold tabular-nums {onInk}"
																				/>
																			{:else}
																				<Text
																					x={square.x + cellSize - 4}
																					y={top + 4}
																					value={square.date.getDate()}
																					textAnchor="end"
																					verticalAnchor="start"
																					class="pointer-events-none text-[min(0.625rem,var(--cell)*0.28)]! tabular-nums {ink}"
																				/>
																			{/if}
																			{#if hours !== null}
																				<Text
																					x={square.x + cellSize / 2}
																					y={top +
																						(box.height + GAP) * (cellSize >= 52 ? 0.58 : 0.67)}
																					value={formatHours(hours)}
																					textAnchor="middle"
																					verticalAnchor="middle"
																					capHeight={cellSize >= 52 ? '11.36px' : '9.94px'}
																					class="pointer-events-none tabular-nums {ink} {hours
																						? 'font-semibold'
																						: ''} {cellSize >= 52
																						? 'text-[min(1rem,var(--cell)*0.39)]!'
																						: 'text-[min(0.875rem,var(--cell)*0.39)]!'}"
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
								<div class="flex h-(--grid) flex-1 flex-col text-sm font-medium tabular-nums">
									{#each table as week (week.key)}
										<div class="flex flex-1 items-center pl-2">
											{#if week.total !== undefined}{formatHours(week.total)}{/if}
										</div>
									{/each}
								</div>
							</div>
						</div>
						<dl
							class="mt-1 grid w-(--squares) grid-cols-7 text-center text-[min(0.75rem,var(--cell)*0.34)] leading-4"
						>
							{#each WEEKDAYS as day, index (day.long)}
								{@const average = averages[index]}
								<div>
									<dt class="sr-only">{day.long} average</dt>
									<dd class="text-muted-foreground tabular-nums">
										{#if average === undefined}
											<span class="sr-only">No days counted</span>
										{:else}
											{formatHours(Math.round(average * 10) / 10)}<span class="sr-only"> h</span>
										{/if}
									</dd>
								</div>
							{/each}
						</dl>
					</div>
				</div>
			{/if}
		</div>
	</Card.Content>
</Card.Root>
