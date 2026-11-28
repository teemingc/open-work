<script lang="ts">
	import * as Card from '#lib/components/ui/card/index.js';
	import { Progress } from '#lib/components/ui/progress/index.js';
	import { formatHours, formatMoney } from '#lib/format.js';
	import { Clock, Target, TreePalm } from '@lucide/svelte';
	import {
		daysOffBudget,
		homeAmount,
		monthPace,
		type MonthSummary,
		type WorkLogData
	} from '#lib/worklog.js';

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

	/** Hours short that days off cover are days off taken, so the pace is behind only past them. */
	const { pace, daysOff, neededPerDay } = $derived(monthPace({ data, summary, today }));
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
	const day = $derived(summary.days.find((other) => other.date === today));

	/** The bar runs to the month's expected hours, or past them once more is logged. */
	const scale = $derived(Math.max(summary.expected, summary.logged, 1));

	const status = $derived.by(() => {
		// Nothing logged yet is not falling behind: no red until there is work to compare.
		if (summary.logged === 0) return { text: 'Nothing logged yet', tone: 'text-muted-foreground' };
		const hours = `${formatHours(Math.abs(pace))} h`;
		if (pace > 0)
			return { text: `${hours} ${current ? 'ahead' : 'over'}`, tone: 'text-status-paid' };
		if (pace < 0)
			return { text: `${hours} ${current ? 'behind' : 'under'}`, tone: 'text-destructive' };
		// Short of its hours, but by no more than the days off allow: neither behind nor on target.
		if (daysOff > 0) return { text: 'Within days off', tone: 'text-muted-foreground' };
		return { text: current ? 'On pace' : 'On target', tone: 'text-status-paid' };
	});

	const earned = $derived(homeAmount({ data, amounts: summary.amounts }));
	/** Each currency's earnings when they cannot be added up. */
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
	const earnedCaption = $derived(current ? 'earned so far' : 'earned');

	const days = (count: number) => `${count} working ${count === 1 ? 'day' : 'days'}`;

	/**
	 * What a freelancer paces a month by, each a figure under its own icon with a line that says
	 * what it counts, so it reads at a glance: today's hours, the hours a day that finish the
	 * month, the days off taken beside those left, and pay.
	 */
	const figures = $derived(
		[
			current &&
				day && {
					icon: Clock,
					value: `${formatHours(day.logged)} h`,
					caption: 'logged today'
				},
			current &&
				(summary.remaining === 0
					? { icon: Target, value: 'Done', caption: "the month's hours are logged" }
					: summary.workingDaysLeft > 0
						? {
								icon: Target,
								value: `${formatHours(neededPerDay)} h a day`,
								caption: `${days(summary.workingDaysLeft)} left`
							}
						: {
								icon: Target,
								value: `${formatHours(summary.remaining)} h`,
								caption: 'short, with no working days left'
							}),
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
</script>

<!--
	The month at a glance, short enough to stay above the form on a folded phone: the hours logged
	along a bar with a mark where today expects them, then the few figures to pace the month by.
	Beside each other where the card is wide enough.
-->
<Card.Root class="@container/card gap-0 py-0">
	<div
		class="grid gap-x-8 gap-y-3 px-4 py-3 @5xl/card:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] @5xl/card:items-center"
	>
		<div class="flex flex-col gap-2">
			<div class="flex flex-wrap items-baseline justify-between gap-x-3">
				<p class="text-sm text-muted-foreground">
					<span class="font-display text-2xl font-medium text-foreground tabular-nums">
						{formatHours(summary.logged)}
					</span>
					of {formatHours(summary.expected)} h
				</p>
				<p class={['text-sm font-medium tabular-nums', status.tone]}>{status.text}</p>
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
			class="grid grid-cols-2 gap-x-4 gap-y-3 tabular-nums @2xl/card:grid-cols-(--columns)"
			style="--columns: repeat({figures.length}, minmax(0, 1fr))"
		>
			{#each figures as { icon: Icon, value, caption } (caption)}
				<li class="min-w-0">
					<p class="flex items-center gap-1.5 font-display text-lg leading-6 font-medium">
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
