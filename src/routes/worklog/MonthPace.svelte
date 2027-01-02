<script lang="ts">
	import * as Card from '#lib/components/ui/card/index.js';
	import { Progress } from '#lib/components/ui/progress/index.js';
	import { formatHours, formatMoney } from '#lib/format.js';
	import { TreePalm } from '@lucide/svelte';
	import { daysOffBudget, monthPace } from '#lib/pace.js';
	import { monthNet } from '#lib/take-home.js';
	import type { MonthSummary } from '#lib/calendar.js';
	import type { WorkLogData } from '#lib/worklog.js';

	let {
		summary,
		data,
		today,
		current
	}: {
		summary: MonthSummary;
		data: WorkLogData;
		today: string;
		/** Whether the month is under way, so today and "a day" mean something. */
		current: boolean;
	} = $props();

	/** Hours short that days off cover are days off taken, and hours over are days off earned. */
	const { daysOff } = $derived(monthPace({ data, summary, today }));
	/**
	 * The days off left as the month stood: today for this month, and a past month's last day, so
	 * looking back shows what was left then rather than what is left now.
	 */
	const monthEnd = $derived(summary.days.at(-1)?.date ?? today);
	const past = $derived(monthEnd < today);
	const budget = $derived(
		daysOffBudget({
			data,
			year: Number(summary.month.slice(0, 4)),
			today: past ? monthEnd : today
		})
	);

	/** The bar runs to the month's expected hours, or past them once more is logged. */
	const scale = $derived(Math.max(summary.expected, summary.logged, 1));

	/** How much of the month's hours are logged. */
	const percent = $derived(
		summary.expected > 0 ? Math.round((summary.logged / summary.expected) * 100) : 0
	);

	/** After deductions, as that is what reaches you. */
	const earned = $derived(monthNet({ data, month: summary.month, amounts: summary.amounts }));
	/** Each currency's earnings when they cannot be added up, before deductions, which need one sum. */
	const mixedEarned = $derived(
		earned
			? ''
			: Object.entries(summary.amounts)
					.map(([currency, amount]) => formatMoney(amount, currency))
					.join(' + ')
	);

	/** Whole units, as a figure shares a phone's width with another; the take-home table has the cents. */
	function wholeMoney(amount: number, currency: string): string {
		return new Intl.NumberFormat('en', {
			style: 'currency',
			currency,
			maximumFractionDigits: 0
		}).format(amount);
	}

	/** A month under way has more to come; one that is over has earned what it earned. */
	const earnedCaption = $derived(current ? 'earned so far' : 'total earned');

	/**
	 * What a freelancer paces a month by, each a figure under its own icon with a line that says
	 * what it counts, so it reads at a glance: today's hours, the hours a day that finish the
	 * month, the days off taken beside those left, and pay.
	 */
	const figures = $derived(
		[
			budget && {
				icon: TreePalm,
				value: `${formatHours(daysOff)} ${Math.abs(daysOff) === 1 ? 'day' : 'days'} off`,
				caption: `${formatHours(budget.left)} left ${past ? 'at month end' : 'this year'}`
			},
			earned
				? {
						icon: undefined,
						value: wholeMoney(earned.amount, earned.currency),
						caption: earnedCaption
					}
				: mixedEarned && { icon: undefined, value: mixedEarned, caption: earnedCaption }
		].filter((figure) => !!figure)
	);

	/**
	 * One short figure, which fits beside the bar on a phone rather than taking a row to itself. Not
	 * on a card under 20rem, a narrow split view or a large text size, where it left the bar 170px
	 * and broke "148 of 168 h" before its unit.
	 */
	const alone = $derived(figures.length === 1 && !!earned);
</script>

<!--
	The month at a glance, short enough to stay above the form on a folded phone: the hours logged
	along a bar with a mark where today expects them, then the few figures to pace the month by.
	From a tablet's width the figures sit at the card's end, each only as wide as it reads and ruled
	off from the next, and the bar takes all the width left. Split by share, a card 2000px wide left
	the pay in the middle of it with a third of the card empty after, and with the figures under the
	bar, a card 880px wide gave a row to one figure and left the rest of it empty. One figure in one
	currency is short enough to sit beside the bar on a phone as well, from a card of 20rem. A figure
	keeps a least width, so the bar is as long in a month that earned $725 as in one that earned
	$4,400, and does not change length from month to month. It is centred in that width, between its
	rule and the next or the card's edge: set to the left, a short figure left more room after it
	than before it.
-->
<Card.Root class="@container/card gap-0 py-0">
	<div
		class={[
			'grid gap-y-3 px-4 py-3',
			alone
				? 'gap-x-4 @[20rem]/card:grid-cols-[minmax(0,1fr)_auto] @[20rem]/card:items-center @xl/card:gap-x-8'
				: 'gap-x-8 @xl/card:grid-cols-[minmax(0,1fr)_auto] @xl/card:items-center'
		]}
	>
		<div class="flex flex-col gap-2">
			<div class="flex flex-wrap items-baseline justify-between gap-x-3">
				<p class="text-sm whitespace-nowrap text-muted-foreground">
					<span class="font-display text-2xl font-medium text-foreground tabular-nums">
						{formatHours(summary.logged)}
					</span>
					of {formatHours(summary.expected)} h
				</p>
				<p class="text-sm font-medium text-muted-foreground tabular-nums">
					{percent}% <span class="sr-only">of the month's hours</span>
				</p>
			</div>
			<div class="relative py-1">
				<Progress
					value={Math.min(summary.logged, scale)}
					max={scale}
					aria-label="Hours logged this month"
					class="h-2"
				/>
				{#if current && summary.expectedSoFar > 0}
					<span
						class="absolute inset-y-0 w-0.5 -translate-x-1/2 rounded-full bg-foreground"
						style="left: {(summary.expectedSoFar / scale) * 100}%"
					>
						<span class="sr-only">{formatHours(summary.expectedSoFar)} h expected by today</span>
					</span>
				{/if}
			</div>
		</div>
		<ul
			class={[
				'tabular-nums',
				alone ? 'flex' : 'grid grid-cols-2 gap-x-4 gap-y-3 @xl/card:flex @xl/card:gap-x-8'
			]}
		>
			{#each figures as { icon: Icon, value, caption } (caption)}
				<li
					class={[
						'min-w-0',
						alone
							? '@[20rem]/card:min-w-26 @[20rem]/card:border-l @[20rem]/card:pl-4 @[20rem]/card:text-center @[20rem]/card:whitespace-nowrap @xl/card:min-w-40 @xl/card:pr-4 @xl/card:pl-8'
							: '@xl/card:min-w-40 @xl/card:border-l @xl/card:pl-8 @xl/card:text-center @xl/card:whitespace-nowrap @xl/card:last:min-w-44 @xl/card:last:pr-4'
					]}
				>
					<p
						class={[
							'flex items-center gap-1.5 font-display text-lg leading-6 font-medium',
							alone ? '@[20rem]/card:justify-center' : '@xl/card:justify-center'
						]}
					>
						<!-- Money needs no icon: its currency already says what it is. -->
						{#if Icon}<Icon size={16} class="shrink-0 text-primary" aria-hidden="true" />{/if}
						{value}
					</p>
					<p class="text-xs text-muted-foreground">{caption}</p>
				</li>
			{/each}
		</ul>
	</div>
</Card.Root>
