<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { ArrowDown, ArrowUp, ArrowUpDown, Minus } from '@lucide/svelte';
	import { flip } from 'svelte/animate';
	import { cubicInOut } from 'svelte/easing';
	import { prefersReducedMotion } from 'svelte/motion';
	import { moneyFormat } from '#lib/chart-format.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { formatLongDate, toIsoDate } from '#lib/format.js';
	import { MIN_CONTRIBUTION, standings, yearlyRanks, type RankBy } from './contributors';
	import { getContributors } from './contributors.remote';
	import RankRace from './RankRace.svelte';
	import ShareBar from './ShareBar.svelte';

	const CHARTED = 10;

	const scan = $derived(await getContributors());
	/** `undefined` until the first scan is stored, which takes too long to wait on. */
	const result = $derived(scan.standings);
	/** Why the latest scan failed, if it did after the standings shown. */
	const failure = $derived(scan.failure);
	const dateOf = (at: number) => formatLongDate(toIsoDate(new Date(at)));
	const contributors = $derived(result?.contributors ?? []);

	const by: RankBy = $derived(page.url.searchParams.get('by') === 'all-time' ? 'total' : 'recent');
	const table = $derived(standings(contributors, by));
	const ranked = $derived(table.filter((row) => row.rank));
	/** A heading that sorts the table. Rank stands for the amount ranked by, the other way up. */
	type Column = RankBy | 'recipients' | 'name' | 'rank';
	/** The column the table is in order of, when not the amount ranked by. */
	const sort = $derived(page.url.searchParams.get('sort'));
	const sortedBy: Exclude<Column, 'rank'> = $derived(
		sort === 'recipients' || sort === 'name' ? sort : by
	);
	/** Whether the least comes first, or A before Z, as a second click on a column's heading asks. */
	const ascending = $derived(page.url.searchParams.get('order') === 'asc');
	/**
	 * The table's rows in the order asked for. Those with no place stay last whichever way the
	 * others run, except by name, where everyone has one.
	 */
	const rows = $derived.by(() => {
		if (sortedBy === 'name') {
			const names = table.toSorted((a, b) => b.contributor.name.localeCompare(a.contributor.name));
			return ascending ? names.toReversed() : names;
		}
		const placed =
			sortedBy === 'recipients'
				? ranked.toSorted((a, b) => b.contributor.spread[by].count - a.contributor.spread[by].count)
				: ranked;
		return [...(ascending ? placed.toReversed() : placed), ...table.filter((row) => !row.rank)];
	});
	/** What a column's heading tells a screen reader of the table's order. */
	function sortOf(column: Column) {
		if (column === 'rank') {
			// The first place is the most given, so places run the other way to amounts.
			return sortedBy !== by ? undefined : ascending ? 'descending' : 'ascending';
		}
		return sortedBy !== column ? undefined : ascending ? 'ascending' : 'descending';
	}

	/** The query for the page ranked by `rankBy`, its table in order of `column`. */
	function search(rankBy: RankBy, column: Exclude<Column, 'rank'> = rankBy, least = false) {
		const params = [
			rankBy === 'total' && 'by=all-time',
			(column === 'recipients' || column === 'name') && `sort=${column}`,
			least && 'order=asc'
		].filter(Boolean);
		return params.length ? (`?${params.join('&')}` as const) : '';
	}
	/** What each ranked gave, for the share chart. */
	const shares = $derived(
		ranked.map(({ contributor }) => ({
			slug: contributor.slug,
			name: contributor.name,
			amount: contributor[by]
		}))
	);
	/**
	 * What those with anything to rank by gave, in either ranking. The sentence for each takes the same
	 * room, so the toggle below it stays under the pointer.
	 */
	const summaries = $derived(
		(['recent', 'total'] as const).map((either) => {
			const giving = contributors.filter((c) => c[either] > 0);
			return {
				by: either,
				count: giving.length,
				sum: giving.reduce((total, c) => total + c[either], 0)
			};
		})
	);
	const most = $derived(ranked[0]?.contributor[by] ?? 0);

	/** The chart follows the top of the table; any more lines and none could be told apart. */
	const charted = $derived(ranked.slice(0, CHARTED).map((row) => row.contributor));
	/**
	 * Those charted in either ranking, so the chart keeps one height as the ranking changes and
	 * nothing below it moves.
	 */
	const chartedEither = $derived(
		(['recent', 'total'] as const).flatMap((either) =>
			standings(contributors, either)
				.filter((row) => row.rank)
				.slice(0, CHARTED)
				.map((row) => row.contributor)
		)
	);

	const thisYear = $derived(new Date(result?.fetchedAt ?? Date.now()).getUTCFullYear());
	/**
	 * Ranked by all time, the chart follows each place by all given up to each year, so it ends in
	 * the table's order rather than showing the same yearly places under either ranking.
	 */
	const races = $derived({
		recent: yearlyRanks(contributors, thisYear),
		total: yearlyRanks(contributors, thisYear, true)
	});
	const race = $derived(races[by]);

	const money = moneyFormat('USD');

	let highlighted = $state<string | null>(null);
	/**
	 * The contributor whose share details are open. Its row stays marked while the pointer is in the
	 * details, which sit outside the table.
	 */
	let detailed = $state<string | null>(null);

	function detail(slug: string, open: boolean) {
		if (open) detailed = slug;
		else if (detailed === slug) detailed = null;
	}

	const description =
		'The companies and people that fund open source projects on Open Collective, ranked by how much they have contributed.';

	const RANK_BY: { by: RankBy; label: string }[] = [
		{ by: 'recent', label: 'Past 12 months' },
		{ by: 'total', label: 'All time' }
	];
</script>

<svelte:head>
	<title>Leaderboard · Open Work</title>
	<meta property="og:title" content="Leaderboard · Open Work" />
	<meta name="description" content={description} />
	<meta property="og:description" content={description} />
</svelte:head>

<!--
	An amount with room for its bold form kept under it, so the columns keep their widths when the
	ranking makes another column bold.
-->
{#snippet figure(amount: string)}
	<span
		data-bold={amount}
		class="inline-flex flex-col items-end after:invisible after:h-0 after:font-medium after:content-[attr(data-bold)]"
	>
		{amount}
	</span>
{/snippet}

<!-- A column's heading puts the table in its order, the most first. -->
{#snippet sorter({
	column,
	label,
	short
}: {
	column: Column;
	label: string;
	/** A shorter label for phones. */
	short?: string;
})}
	{const order = $derived(sortOf(column))}
	{const of = $derived(column === 'rank' ? by : column)}
	<!--
		A second click on the column sorted by turns its order around. The first puts the most first,
		or A first for names.
	-->
	<a
		href={resolve(
			`/contributors${search(
				of === 'recent' || of === 'total' ? of : by,
				of,
				order ? !ascending : column === 'name'
			)}`
		)}
		data-sveltekit-reset="false"
		data-sveltekit-replacestate
		data-sveltekit-noscroll
		class={[
			'relative inline-flex items-center gap-1 after:absolute after:-inset-2 hover:text-foreground',
			order && 'text-foreground'
		]}
	>
		{#if short}
			<span aria-hidden="true" class="sm:hidden">{short}</span>
			<span class="max-sm:sr-only">{label}</span>
		{:else}
			{label}
		{/if}
		<!--
			A phone has no room to spare, so only an order other than the usual is marked there: the
			most first, which is also the first place first.
		-->
		{#if !order}
			<ArrowUpDown size={12} class="opacity-60 max-sm:hidden" aria-hidden="true" />
		{:else if order === 'ascending'}
			<ArrowUp size={12} class={[column === 'rank' && 'max-sm:hidden']} aria-hidden="true" />
		{:else}
			<ArrowDown
				size={12}
				class={[column !== 'rank' && column !== 'name' && 'max-sm:hidden']}
				aria-hidden="true"
			/>
		{/if}
	</a>
{/snippet}

<article class="flex flex-col gap-4 md:gap-6">
	<!--
		The ranking is chosen above the chart, as it changes both. The sentence above the toggle keeps
		the room of its longer version, so the toggle stays under the pointer while the chart and table
		below change height.
	-->
	<header class="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
		<div class="max-w-3xl">
			<h1>Top contributors</h1>
			{#if result}
				<!-- Both sentences share one cell, the other one hidden, so the taller sets its height. -->
				<div class="mt-3 grid max-w-2xl text-pretty text-muted-foreground">
					{#each summaries as summary (summary.by)}
						<p class={['col-start-1 row-start-1', { invisible: summary.by !== by }]}>
							{summary.count} contributors gave {money.format(summary.sum)} to projects and maintainers
							{summary.by === 'recent' ? 'in the past 12 months' : 'since joining Open Collective'}.
						</p>
					{/each}
				</div>
				{#if failure}
					<p class="mt-2 max-w-2xl text-sm text-pretty text-muted-foreground">
						These are the standings of {dateOf(result.fetchedAt)}. Updating them failed on
						{dateOf(failure.at)}: {failure.message}
					</p>
				{/if}
			{:else if failure}
				<p class="mt-3 max-w-2xl text-pretty text-muted-foreground">
					The standings could not be gathered from Open Collective. {failure.message}
				</p>
			{:else}
				<p class="mt-3 max-w-2xl text-pretty text-muted-foreground">
					The standings are being gathered from Open Collective. Check back shortly.
				</p>
			{/if}
		</div>
		{#if result}
			<nav
				aria-labelledby="rank-by-heading"
				class="flex flex-wrap rounded-md border bg-card p-0.5 text-sm"
			>
				<h2 id="rank-by-heading" class="sr-only">Rank by</h2>
				{#each RANK_BY as option (option.by)}
					<a
						href={resolve(`/contributors${search(option.by)}`)}
						data-sveltekit-reset="false"
						data-sveltekit-replacestate
						aria-current={by === option.by ? 'page' : undefined}
						class="inline-flex min-h-9 items-center rounded-[calc(var(--radius)-2px)] px-3 text-muted-foreground hover:text-foreground aria-[current]:bg-primary aria-[current]:text-primary-foreground pointer-coarse:min-h-10"
					>
						{option.label}
					</a>
				{/each}
			</nav>
		{/if}
	</header>

	{#if result}
		<section
			aria-labelledby="race-heading"
			class="rounded-xl border bg-card px-2 pt-4 pb-3 sm:px-6 sm:pt-6 sm:pb-4"
		>
			<h2 id="race-heading" class="sr-only">Rank by year</h2>
			<RankRace
				contributors={charted}
				roomFor={chartedEither}
				years={race.years}
				ranks={race.ranks}
				otherRanks={races[by === 'recent' ? 'total' : 'recent'].ranks}
				running={by === 'total'}
				partialYear={thisYear}
				bind:highlighted
			/>
		</section>

		<section aria-labelledby="standings-heading">
			<!-- The double rule closes the heading, like the masthead and a ledger's totals. -->
			<h2
				id="standings-heading"
				class="border-b-[3px] border-double border-rule pb-3 font-display text-2xl font-semibold text-primary"
			>
				Standings
			</h2>

			<!--
				Scrolled sideways only: the last row's share bar has a tap area that reaches below the
				table, which let a finger scroll the table up and down by those few pixels.
			-->
			<div class="mt-4 overflow-x-auto overflow-y-hidden rounded-xl border bg-card text-sm">
				<table class="ledger">
					<caption class="sr-only">
						Contributions by contributor, ranked by {by === 'recent'
							? 'the past 12 months'
							: 'all time'}, with places moved since a year ago
					</caption>
					<thead class="text-xs">
						<tr>
							<!-- Only the amount says how the table is sorted, as a table has one sorted column. -->
							<th class="py-2 pr-1 pl-3 whitespace-nowrap sm:pl-4">
								{@render sorter({ column: 'rank', label: 'Rank' })}
							</th>
							<th aria-sort={sortOf('name')} class="px-3 py-2">
								{@render sorter({ column: 'name', label: 'Contributor' })}
							</th>
							<th
								aria-sort={sortOf('recent')}
								class={[
									'px-3 py-2 text-right whitespace-nowrap',
									by !== 'recent' && 'max-sm:hidden'
								]}
							>
								<!-- Short enough for one line on a phone, where the column is narrowest. -->
								{@render sorter({ column: 'recent', label: 'Past 12 months', short: '12 months' })}
							</th>
							<th aria-sort={sortOf('recipients')} class="hidden w-1/4 px-3 py-2 md:table-cell">
								{@render sorter({ column: 'recipients', label: 'Recipients' })}
							</th>
							<th
								aria-sort={sortOf('total')}
								class={[
									'py-2 pr-4 pl-3 text-right whitespace-nowrap',
									by !== 'total' && 'max-sm:hidden'
								]}
							>
								{@render sorter({ column: 'total', label: 'All time' })}
							</th>
						</tr>
					</thead>
					<tbody>
						<!-- Rows slide to their new places when the ranking changes, so you can see who moved. -->
						{#each rows as { contributor, rank, moved } (contributor.slug)}
							{const amount = $derived(contributor[by])}
							{const recipients = $derived(contributor.spread[by].count)}
							<tr
								animate:flip={{
									duration: prefersReducedMotion.current ? 0 : 250,
									easing: cubicInOut
								}}
								class={{
									followed: highlighted === contributor.slug || detailed === contributor.slug
								}}
								onpointerenter={(event) => {
									if (event.pointerType !== 'touch') highlighted = contributor.slug;
								}}
								onpointerleave={(event) => {
									if (event.pointerType === 'touch') return;
									// Straight onto the next row, which follows that one instead.
									if (
										event.relatedTarget instanceof Element &&
										event.relatedTarget.closest('tbody tr')
									)
										return;
									highlighted = null;
								}}
								onfocusin={() => (highlighted = contributor.slug)}
								onfocusout={() => (highlighted = null)}
							>
								<!--
									Places moved since a year ago sit beside the place, as in a league table, and under it
									on phones so the name keeps its room.
								-->
								<td class="py-2.5 pr-1 pl-3 sm:pl-4">
									<div
										class="flex items-center gap-2 max-sm:flex-col max-sm:items-end max-sm:gap-0"
									>
										<span class="min-w-6 text-right font-display text-xl text-primary">
											{#if rank}
												{rank}
											{:else}
												<span class="sr-only">Not placed</span>
											{/if}
										</span>
										<span class="text-xs sm:min-w-8">
											{#if moved === null}
												<!-- New to the ranking: marked where its movement would be, leaving the name its room. -->
												{#if rank}
													<span class="font-medium text-primary">
														New<span class="sr-only"> to the ranking</span>
													</span>
												{/if}
											{:else if moved > 0}
												<span class="inline-flex items-center gap-0.5 text-status-paid">
													<ArrowUp size={12} aria-hidden="true" />
													{moved}
													<span class="sr-only">{moved === 1 ? 'place' : 'places'} up</span>
												</span>
											{:else if moved < 0}
												<span class="inline-flex items-center gap-0.5 text-muted-foreground">
													<ArrowDown size={12} aria-hidden="true" />
													{-moved}
													<span class="sr-only">{moved === -1 ? 'place' : 'places'} down</span>
												</span>
											{:else}
												<span class="inline-flex items-center text-muted-foreground">
													<Minus size={12} aria-hidden="true" />
													<span class="sr-only">Same place as a year ago</span>
												</span>
											{/if}
										</span>
									</div>
								</td>
								<!--
									Below md, takes the room the other columns leave and no more: otherwise the longest
									name sets its width, as a table cell won't shrink to wrap it, and the table overflows
									a phone. Wider, the share column needs its quarter, and every name fits.
								-->
								<th scope="row" class="px-3 py-2.5 font-normal max-md:w-full max-md:max-w-0">
									<div class="flex min-w-0 items-center gap-2">
										<a
											href={resolve('/collective/[handle]', { handle: contributor.slug })}
											class="relative z-10 flex min-w-0 items-center gap-2.5 font-medium hover:underline"
										>
											{#if contributor.imageUrl}
												<img
													src={contributor.imageUrl}
													alt=""
													class="size-6 shrink-0 rounded-full border bg-card object-cover max-[359px]:hidden"
													loading="lazy"
												/>
											{:else}
												<span
													class="size-6 shrink-0 rounded-full border bg-muted max-[359px]:hidden"
												></span>
											{/if}
											<span class="min-w-0 wrap-break-word">{contributor.name}</span>
										</a>
									</div>
									<!--
										Under the name where the share column has no room, so a phone shows the spread
										too, and a tap opens who it went to.
									-->
									{#if rank}
										<!--
											A container, so the count drops its word where the column is narrow rather than
											widening it: at a larger text size on a narrow phone, that pushed the amounts
											off the table's edge.
										-->
										<div class="@container mt-1.5 md:hidden">
											<div class="flex items-center gap-2">
												<div class="flex-1">
													<ShareBar
														name={contributor.name}
														length={amount / most}
														spread={contributor.spread[by]}
														onOpenChange={(open) => detail(contributor.slug, open)}
													/>
												</div>
												{#if recipients}
													<!-- The bar's own details say how many, for screen readers. -->
													<span
														aria-hidden="true"
														class="text-xs whitespace-nowrap text-muted-foreground"
													>
														{recipients}
														<span class="hidden @[8rem]:inline">
															{recipients === 1 ? 'recipient' : 'recipients'}
														</span>
													</span>
												{/if}
											</div>
										</div>
									{/if}
								</th>
								<!-- Each amount keeps its column; a phone has room for the one ranked by. -->
								<td
									class={[
										'px-3 py-2.5 text-right',
										by === 'recent' && rank ? 'font-medium' : 'text-muted-foreground',
										by !== 'recent' && 'max-sm:hidden'
									]}
								>
									{@render figure(money.format(contributor.recent))}
								</td>
								<td class="hidden px-3 py-2.5 md:table-cell">
									{#if rank}
										<div class="flex items-center gap-2">
											<!-- As long as the leader's is full, so the gaps between places show. -->
											<div class="flex-1">
												<ShareBar
													name={contributor.name}
													length={amount / most}
													spread={contributor.spread[by]}
													onOpenChange={(open) => detail(contributor.slug, open)}
												/>
											</div>
											<span aria-hidden="true" class="min-w-9 text-right text-muted-foreground">
												{recipients || ''}
											</span>
										</div>
									{/if}
								</td>
								<td
									class={[
										'py-2.5 pr-4 pl-3 text-right',
										by === 'total' && rank ? 'font-medium' : 'text-muted-foreground',
										by !== 'total' && 'max-sm:hidden'
									]}
								>
									{@render figure(money.format(contributor.total))}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
			<p class="mt-3 max-w-2xl text-sm text-pretty text-muted-foreground">
				Includes those who have contributed {money.format(MIN_CONTRIBUTION)} or more in the past two years
				directly through Open Source Collective, Open Source Europe and NumFOCUS: the {contributors.length}
				who gave the most.
			</p>
		</section>

		{#if shares.length > 1}
			<section aria-labelledby="share-heading">
				<h2
					id="share-heading"
					class="border-b-[3px] border-double border-rule pb-3 font-display text-2xl font-semibold text-primary"
				>
					Share of the top {shares.length}
				</h2>
				<!-- A fixed height, kept while the chart loads, so the page does not jump. -->
				<div class="mt-4 h-80 rounded-xl border bg-card p-2 sm:p-6 @3xl/main:h-96 portrait:h-96">
					{#await import('./ShareMap.svelte')}
						<Skeleton class="size-full" />
					{:then { default: ShareMap }}
						<!-- Fades in from its skeleton, as the other charts do. -->
						<div class="size-full animate-in duration-200 fade-in">
							<ShareMap rows={shares} />
						</div>
					{:catch}
						<p class="p-2 text-sm text-muted-foreground">Reload the page to see the chart.</p>
					{/await}
				</div>
			</section>
		{/if}
	{/if}
</article>

<style>
	/*
	 * Following a contributor from the chart or the table marks its row, over the ledger's banding. At
	 * once, with no transition: it tracks the pointer down the rows. Not on a tap, which would only
	 * flash it.
	 */
	tr.followed {
		background-color: var(--accent);
	}
</style>
