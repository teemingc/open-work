<script lang="ts">
	import LazyChart from '#lib/components/LazyChart.svelte';
	import * as Card from '#lib/components/ui/card/index.js';
	import { formatHours, parseIsoDate } from '#lib/format.js';
	import { hourSteps } from '#lib/hour-shades.js';
	import type { MonthSummary } from '#lib/worklog.js';
	import { scaleThreshold } from 'd3-scale';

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
	 * The squares' fills, by the steps of the year's calendar but not its even shades: these carry
	 * text, and dark ink on half-strength navy is as hard to read as light ink. So the days short of
	 * the target stay pale under dark ink, and those at or over it are deep under light ink.
	 */
	const SHADES = [
		'var(--card)',
		...[15, 35, 75, 100].map(
			(share) => `color-mix(in oklab, var(--primary) ${share}%, transparent)`
		)
	];

	/** The widest a square gets, so a card the page's whole width does not draw a month a screen tall. */
	const WIDEST = 56;

	/**
	 * Each day with its hours and what to call it. A working day gone by with nothing logged is a
	 * zero, drawn as an empty square. A day that expected none, or is still to come, has no figure and
	 * is drawn greyed with its date muted, and a day off is hatched as well, so the three are told
	 * apart by more than a tint.
	 */
	const days = $derived(
		summary.days.map((day) => {
			const hours =
				day.logged > 0 ? day.logged : day.kind === 'work' && day.date <= today ? 0 : null;
			const off = day.kind !== 'work' && day.logged === 0;
			return {
				date: parseIsoDate(day.date),
				hours,
				off,
				isToday: day.date === today,
				status: hours
					? `${formatHours(hours)} h`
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

	/** How wide the card gives the grid. */
	let width = $state(0);
	const cell = $derived(Math.min(WIDEST, Math.floor(width / 7)));
</script>

<!--
	The month as a wall calendar, a column for each day of the week and a row for each week, darker
	the more hours the day has, with each column's average at its foot like a ledger's totals. It
	shows what the bars cannot: which day of the week runs long or short.
-->
<Card.Root>
	<Card.Header>
		<Card.Title>By weekday</Card.Title>
		<Card.Description>
			Each day's hours, darker for more. A day off is hatched, and a day still to come is grey.
			Under each column, what that weekday has averaged so far.
		</Card.Description>
	</Card.Header>
	<Card.Content class="px-2 pt-4 sm:px-6 sm:pt-6">
		<div bind:clientWidth={width} style:--cell="{cell}px" style:--grid="{cell * weeks + 1}px">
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
										c="hours"
										cScale={scaleThreshold<number, string>().unknown('var(--muted)')}
										cDomain={hourSteps(hoursPerDay)}
										cRange={SHADES}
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
																	{@const { hours, off, isToday } =
																		square.data as (typeof days)[number]}
																	<!--
																	The two darkest shades, from a whole day up, take the light ink that
																	reads on them. The date of a day still to come is muted; a day off keeps the
																dark ink, which its hatching needs.
																-->
																	{@const ink =
																		(hours ?? 0) >= hoursPerDay
																			? 'fill-primary-foreground'
																			: hours === null && !off
																				? 'fill-muted-foreground'
																				: 'fill-foreground'}
																	<Rect
																		x={square.x}
																		y={square.y}
																		width={cellSize}
																		height={cellSize}
																		fill={square.color}
																		class="stroke-border"
																		onpointermove={(event: PointerEvent) =>
																			context.tooltip.show(event, square.data)}
																		onpointerleave={() => context.tooltip.hide()}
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
																		muted and light so a month of them does not outweigh the days worked.
																	-->
																	{#if isToday}
																		<!--
																			Today's date stands in a disc of the square's ink, and takes the colour that
																			reads on that: light on the dark disc of a pale square, dark on the light disc
																			of a deep one.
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
																			class="pointer-events-none text-[0.625rem]! font-semibold tabular-nums {ink ===
																			'fill-primary-foreground'
																				? 'fill-primary'
																				: 'fill-background'}"
																		/>
																	{:else}
																		<Text
																			x={square.x + cellSize - 4}
																			y={square.y + 4}
																			value={square.date.getDate()}
																			textAnchor="end"
																			verticalAnchor="start"
																			class="pointer-events-none text-[0.625rem]! tabular-nums {ink} {hours ===
																			null
																				? ''
																				: 'opacity-75'}"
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
																			class="pointer-events-none tabular-nums {hours
																				? `font-semibold ${ink}`
																				: 'fill-muted-foreground'} {cellSize >= 52
																				? 'text-base!'
																				: 'text-sm!'}"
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
