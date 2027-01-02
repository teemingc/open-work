<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import PeriodControl from '#lib/components/PeriodControl.svelte';
	import StatStrip, { type Stat } from '#lib/components/StatStrip.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { formatHours, formatMoney } from '#lib/format.js';
	import {
		daysOffBudget,
		yearPace,
		monthlyAverage,
		summarizeYear,
		timeOffCost
	} from '#lib/pace.js';
	import { deductionsIn, yearTakeHome } from '#lib/take-home.js';
	import { today as currentDay } from '#lib/today.js';
	import { keepHiddenScroll, restoreReloadScroll, saveScroll } from '#lib/reload-scroll.js';
	import type { WorkLogStore } from '#lib/worklog-store.svelte.js';
	import { onMount } from 'svelte';
	import { ChevronLeft, ChevronRight } from '@lucide/svelte';
	import YearEmpty from './YearEmpty.svelte';
	import YearCalendar from './YearCalendar.svelte';
	import YearHours from './YearHours.svelte';
	import YearMonths from './YearMonths.svelte';
	import YearTakeHome from './YearTakeHome.svelte';

	let { store }: { store: WorkLogStore } = $props();
	const navId = $props.id();

	// The skeleton shown while the log is read is shorter than the page.
	onMount(restoreReloadScroll);

	const today = $derived(currentDay());
	const thisYear = $derived(Number(today.slice(0, 4)));
	// The year the page opened in is shown when the address names none. Following the clock here
	// swapped a year being read for an empty new one at midnight on 1 January.
	const openedIn = new Date().getFullYear();
	const year = $derived.by(() => {
		const requested = page.url.searchParams.get('year');
		return requested && /^\d{4}$/.test(requested) ? Number(requested) : openedIn;
	});

	/**
	 * The years worth stepping to: those with time logged, and this one. The arrows skip empty
	 * years rather than lead to a page with nothing on it.
	 */
	const years = $derived(
		[
			...new Set([thisYear, ...store.data.entries.map((entry) => Number(entry.date.slice(0, 4)))])
		].sort((a, b) => a - b)
	);
	const previousYear = $derived(years.findLast((other) => other < year));
	const nextYear = $derived(years.find((other) => other > year));

	const summary = $derived(summarizeYear({ data: store.data, year, today }));
	const daysOff = $derived(daysOffBudget({ data: store.data, year, today }));
	/** The days off still free are taken before the year ends, so they are not days to work. */
	const needed = $derived(yearPace({ data: store.data, summary, today }));
	const average = $derived(monthlyAverage({ data: store.data, summary, today }));
	const cost = $derived(timeOffCost({ data: store.data, summary }));
	const projected = $derived(
		summary.earnings &&
			yearTakeHome({
				gross: summary.earnings.projected,
				months: summary.earnings.months,
				deductions: deductionsIn({ deductions: store.data.deductions, year })
			})
	);

	/**
	 * The year's pace with the hours short that the days off allowance covers taken as days off, so
	 * it is behind only once the allowance runs out.
	 */
	const pace = $derived(
		summary.pace < 0 ? Math.min(0, summary.pace + (daysOff?.coveredHours ?? 0)) : summary.pace
	);
	const daysWorked = $derived(
		summary.months.flatMap((month) => month.days).filter((day) => day.logged > 0).length
	);
	/** Whole units, as a headline figure shares a phone's width with another. */
	function wholeMoney(amount: number, currency: string): string {
		return new Intl.NumberFormat('en', {
			style: 'currency',
			currency,
			maximumFractionDigits: 0
		}).format(amount);
	}

	/**
	 * Pace and days off lead, side by side: the days off taken are why a year short of its hours
	 * can still be on pace.
	 */
	const stats = $derived.by(() => {
		const hours = `${formatHours(Math.abs(pace))} h`;
		const stats: Stat[] = [
			{
				label: year === thisYear ? 'Pace' : 'Balance',
				value:
					pace > 0
						? `${hours} ${year === thisYear ? 'ahead' : 'over'}`
						: pace < 0
							? `${hours} ${year === thisYear ? 'behind' : 'under'}`
							: year === thisYear
								? 'On pace'
								: 'On target',
				tone: pace >= 0 ? 'text-status-paid' : 'text-destructive',
				note: `${formatHours(summary.logged)} of ${formatHours(summary.expectedSoFar)} h expected`
			}
		];
		if (daysOff) {
			const taken = Math.max(0, daysOff.short);
			stats.push({
				label: 'Days off',
				value: `${formatHours(daysOff.left)} left`,
				tone: daysOff.left < 0 ? 'text-destructive' : undefined,
				note:
					`${formatHours(taken)} taken of ${formatHours(daysOff.total)}` +
					(daysOff.holidays > 0
						? `, ${daysOff.holidaysLeft} of ${daysOff.holidays} public ${daysOff.holidays === 1 ? 'holiday' : 'holidays'} left`
						: '')
			});
		}
		if (year === thisYear) {
			stats.push({
				label: 'Needed a day',
				value: needed.remaining > 0 ? `${formatHours(needed.neededPerDay)} h` : 'Done',
				note:
					summary.remaining === 0
						? 'Year target reached'
						: needed.remaining === 0
							? 'Days off cover the rest'
							: `${formatHours(needed.remaining)} h over ${formatHours(needed.workingDaysLeft)} ${needed.workingDaysLeft === 1 ? 'workday' : 'workdays'}` +
								(needed.daysOffToTake > 0 ? ' after days off' : '')
			});
		} else {
			// In the place of what is needed a day, so the page below stays put from year to year.
			stats.push({
				label: 'Average a day',
				value: `${formatHours(Math.round((summary.logged / daysWorked) * 10) / 10)} h`,
				note: `Over ${daysWorked} ${daysWorked === 1 ? 'day' : 'days'} worked`
			});
		}
		if (summary.earnings && projected) {
			stats.push({
				label: 'Take-home',
				value: wholeMoney(projected.net, summary.earnings.currency),
				// This year's is a projection, said in the note so the label stays on one line on a phone.
				note: `${year === thisYear ? 'Projected, of' : 'Of'} ${formatMoney(summary.earnings.projected, summary.earnings.currency)} gross`
			});
		}
		return stats;
	});
</script>

<svelte:window onpagehide={saveScroll} />
<svelte:document onvisibilitychange={keepHiddenScroll} />

{#snippet yearNav()}
	<nav aria-labelledby={navId} class="flex shrink-0 grow items-center rounded-md border bg-card">
		<h2 id={navId} class="sr-only">Year</h2>
		<Button
			variant="ghost"
			size="icon"
			class="rounded-r-none"
			href={previousYear === undefined ? undefined : `${resolve('/year')}?year=${previousYear}`}
			disabled={previousYear === undefined}
			data-sveltekit-reset={false}
		>
			<ChevronLeft /><span class="sr-only">Previous year</span>
		</Button>
		<span
			class="flex grow items-center justify-center self-stretch border-x px-3 text-sm font-medium tabular-nums"
			aria-live="polite"
		>
			{year}
		</span>
		<Button
			variant="ghost"
			size="icon"
			class="rounded-l-none"
			href={nextYear === undefined ? undefined : `${resolve('/year')}?year=${nextYear}`}
			disabled={nextYear === undefined}
			data-sveltekit-reset={false}
		>
			<ChevronRight /><span class="sr-only">Next year</span>
		</Button>
	</nav>
{/snippet}

<div class="flex flex-col gap-4 md:gap-6">
	<!--
		The control is the one place that names the year, so it shows with no other year to go to. Before
		the first entry there are no figures to name the year of, and it lay over the steps to set up.
	-->
	<PeriodControl title="Year" children={store.data.entries.length > 0 ? yearNav : undefined} />

	{#if summary.logged > 0}
		<StatStrip {stats} compact />
		<!--
			Hours and take-home share a row, and each month's figures take the full width below. Two
			columns only when there are earnings, as take-home shows nothing without them. With an
			average month the table has a third column of figures, so it takes half the row until the
			row is wide enough for two fifths to hold it.
		-->
		<div
			class={[
				'grid grid-cols-1 gap-4 md:gap-6',
				summary.earnings &&
					(average?.pay
						? '@4xl/main:grid-cols-2 @5xl/main:grid-cols-[3fr_2fr]'
						: '@4xl/main:grid-cols-[3fr_2fr]')
			]}
		>
			<YearHours {summary} clients={store.data.clients} />
			<YearTakeHome data={store.data} {year} {summary} {today} {average} />
		</div>
		<YearCalendar {summary} hoursPerDay={store.data.hoursPerDay} {today} />
		<YearMonths data={store.data} {summary} {today} {average} {cost} />
	{:else}
		<YearEmpty data={store.data} {year} {today} />
	{/if}
</div>
