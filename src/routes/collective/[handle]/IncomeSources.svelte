<script lang="ts">
	import * as Card from '#lib/components/ui/card/index.js';
	import { moneyFormat, periodPhrase } from '#lib/chart-format.js';
	import { backerStatus } from '#lib/financials.js';
	import BackerWaffle from './BackerWaffle.svelte';
	import ContributionFrequency from './ContributionFrequency.svelte';
	import ContributionsChart from './ContributionsChart.svelte';
	import RecurringContributors from './RecurringContributors.svelte';
	import { getGivingNow, type IncomeSources } from '#lib/collective-stats.remote.js';

	let {
		income,
		received,
		slug,
		currency,
		months,
		partialKey,
		range,
		backersOnly = false
	}: {
		/**
		 * Passed in rather than awaited here: values derived after a top-level `await` stop caching
		 * once it resolves, and the chart, drawn later as it scrolls into view, would lock up the page.
		 */
		income: IncomeSources;
		/** All that came in over these months, contributions or not. */
		received: number;
		/** The collective. */
		slug: string;
		currency: string;
		months: string[];
		partialKey?: string;
		range: '1y' | '2y' | 'all';
		/** Only who gives, for a fund, which passes on one or two big gifts rather than living on them. */
		backersOnly?: boolean;
	} = $props();

	/**
	 * When the contributions were fetched, which a backer's status is judged against: against today,
	 * a list fetched weeks ago would show everyone in it as stopped.
	 */
	const now = $derived(new Date(income.fetchedAt));
	const money = $derived(moneyFormat(currency));

	const contributed = $derived(income.months.filter((m) => months.includes(m.month)));
	/**
	 * Summed before rounding: rounding each month first can drift the total by up to 50¢ a month,
	 * enough for a backer's exact amount to come to more than 100% of it.
	 */
	const total = $derived(contributed.reduce((sum, m) => sum + m.recurring + m.oneOff, 0));

	/** Those listed by name: not the others together, nor a platform passing on many gifts. */
	const topBackers = $derived(
		income.backers[range].filter((backer) => backer.slug && !backer.channel)
	);
	const topSlugs = $derived(new Set(topBackers.map((backer) => backer.slug)));
	/** Everyone who stopped giving regularly in these months, as the line of recurring ones counts. */
	const stoppedInRange = $derived(
		new Set(
			income.recurring
				.filter((change) => months.includes(change.month))
				.flatMap((change) => change.stoppedBy.map((backer) => backer.slug))
		)
	);
	/** The top backers who stopped giving regularly, listed or marked on the line. */
	const stoppedTop = $derived(
		topBackers
			.filter(
				(backer) =>
					stoppedInRange.has(backer.slug) ||
					(backer.history && backerStatus({ ...backer.history, now }) === 'Stopped')
			)
			.map((backer) => backer.slug)
			.sort()
	);
	/** Where each of them still gives regularly, asked of Open Collective once they are known. */
	const givingNow = $derived(stoppedTop.length ? getGivingNow(stoppedTop) : undefined);
	/**
	 * Whether a backer who stopped giving here stopped all their regular giving on Open Collective,
	 * rather than still giving elsewhere: a budget cut reads differently from leaving this collective
	 * alone. False until known.
	 */
	function stoppedEverywhere(backer: string) {
		return givingNow?.current?.[backer]?.every((other) => other === slug) ?? false;
	}
</script>

{#if total === 0}
	<Card.Root class="animate-in duration-300 fade-in">
		<Card.Header>
			<Card.Title>Contributions</Card.Title>
			<Card.Description>
				No contributions {periodPhrase(months) || 'yet'}.
				{#if received >= 1}
					{money.format(received)} arrived without being recorded as contributions.
				{/if}
			</Card.Description>
		</Card.Header>
	</Card.Root>
{:else}
	<!-- Cards may shrink below their longest name, which wraps instead of widening the page. -->
	<div
		class={[
			'grid animate-in gap-4 duration-300 fade-in *:min-w-0 md:gap-6',
			!backersOnly && '@5xl/main:grid-cols-2'
		]}
	>
		<!--
			Two charts stacked beside the backers list, at their own heights: stretched to the list's, a
			chart grew far taller than it is wide.
		-->
		{#if !backersOnly}
			<div class="flex flex-col gap-4 self-start md:gap-6">
				<ContributionsChart {contributed} {total} {slug} {currency} {months} {partialKey} />
				{#if income.recurring.length}
					<RecurringContributors
						recurring={income.recurring}
						{topSlugs}
						{stoppedEverywhere}
						{slug}
						{months}
						{partialKey}
					/>
				{/if}
			</div>
		{/if}

		<ContributionFrequency
			backers={income.backers[range]}
			{total}
			{stoppedEverywhere}
			{now}
			{slug}
			{money}
			{months}
			showShares={backersOnly}
		/>

		<!-- What share each backer, platform and everyone else gives. A fund's few backers are clear without it. -->
		{#if !backersOnly}
			<BackerWaffle backers={income.backers[range]} {money} />
		{/if}
	</div>
{/if}
