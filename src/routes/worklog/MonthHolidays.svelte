<script lang="ts">
	import * as Card from '#lib/components/ui/card/index.js';
	import { parseIsoDate } from '#lib/format.js';
	import type { MonthSummary } from '#lib/worklog.js';

	let { summary, today }: { summary: MonthSummary; today: string } = $props();

	const weekday = new Intl.DateTimeFormat('en', { weekday: 'short' });
	const fullDate = new Intl.DateTimeFormat('en', {
		weekday: 'long',
		day: 'numeric',
		month: 'long'
	});
	const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

	const DAY = 24 * 60 * 60 * 1000;

	/** How far a date is from today, like "in 24 days", "tomorrow" or "3 weeks ago". */
	function fromToday(date: string): string {
		const days = Math.round((parseIsoDate(date).getTime() - parseIsoDate(today).getTime()) / DAY);
		const text =
			Math.abs(days) < 14
				? relative.format(days, 'day')
				: relative.format(Math.round(days / 7), 'week');
		return text.charAt(0).toUpperCase() + text.slice(1);
	}

	/**
	 * The month's days taken off as public holidays, a replacement day among them, each with the
	 * run of days off it sits in: a holiday against a weekend makes a long one. A run is counted
	 * within the month, so one that crosses into the next month counts short.
	 */
	const holidays = $derived(
		summary.days.flatMap((day, index, days) => {
			if (day.kind !== 'holiday') return [];
			let start = index;
			let end = index;
			while (days[start - 1] && days[start - 1].kind !== 'work') start--;
			while (days[end + 1] && days[end + 1].kind !== 'work') end++;
			return [{ ...day, run: end - start + 1 }];
		})
	);
</script>

<!--
	The month's public holidays as leaves off a desk calendar, apart from the days logged: a holiday
	is a day that expects no hours, not something you logged. Under each name, how far off it is and
	whether it makes a long weekend, which the list of days cannot say. Nothing is drawn in a month
	without one. It keeps its height beside the form, where the days above give way.
-->
{#if holidays.length > 0}
	<Card.Root class="shrink-0 gap-2.5 px-4 py-3">
		<Card.Title class="text-xs font-medium tracking-wider text-muted-foreground uppercase">
			Public holidays
		</Card.Title>
		<ul class="flex flex-wrap gap-x-8 gap-y-3">
			{#each holidays as day (day.date)}
				{const passed = $derived(day.date < today)}
				<li class="flex min-w-0 items-center gap-3">
					<!-- The leaf: the weekday on the calendar's binding, the day large under it, a page behind. -->
					<time
						datetime={day.date}
						class={[
							'w-11 shrink-0 overflow-hidden rounded-md border bg-card text-center shadow-[0_3px_0_-1px_var(--card),0_3px_0_0_var(--border)]',
							passed ? 'border-border' : 'border-primary'
						]}
					>
						<span class="sr-only">{fullDate.format(parseIsoDate(day.date))}</span>
						<span
							aria-hidden="true"
							class={[
								'block text-xs leading-5 font-medium tracking-wider uppercase',
								passed ? 'bg-muted text-muted-foreground' : 'bg-primary text-primary-foreground'
							]}
						>
							{weekday.format(parseIsoDate(day.date))}
						</span>
						<span
							aria-hidden="true"
							class={[
								'block font-display text-xl leading-7 font-medium tabular-nums',
								passed ? 'text-muted-foreground' : 'text-heading'
							]}
						>
							{Number(day.date.slice(8))}
						</span>
					</time>
					<div class="min-w-0">
						<p class="text-sm font-medium">{day.name ?? 'Holiday'}</p>
						<p class="text-xs text-muted-foreground">
							{fromToday(day.date)}{#if day.run >= 3}, a {day.run}-day weekend{/if}
						</p>
					</div>
				</li>
			{/each}
		</ul>
	</Card.Root>
{/if}
