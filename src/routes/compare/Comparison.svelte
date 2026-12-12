<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import { ChartLine, LayoutGrid, X } from '@lucide/svelte';
	import { collectiveLogo } from '#lib/collective-suggestions.js';
	import { dashboardSearch, type Search } from '#lib/dashboard-search.svelte.js';
	import CollectiveSearch from '#lib/components/CollectiveSearch.svelte';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import ComparisonLedger, { SORT_OPTIONS, type Sort } from './ComparisonLedger.svelte';
	import TrendChart from './TrendChart.svelte';
	import { getCompared } from './compare.remote';
	import type { CollectiveMatch } from '#lib/collective-search.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import {
		compareSearch,
		figures,
		MAX_COMPARED,
		parseSlugs,
		trendPoints,
		type Compared,
		type Metric,
		type Missing
	} from './comparison';
	import { pickColors } from './logo-color';

	let { results }: { results: (Compared | Missing)[] } = $props();

	/** Comparisons to start from, of collectives in the same line of work. */
	const EXAMPLES = [
		{
			title: 'Frontend frameworks',
			names: 'Svelte, Vue, SolidJS, Preact and Ember.js',
			slugs: ['svelte', 'vuejs', 'solid', 'preact', 'emberjs']
		},
		{
			title: 'Full-stack frameworks',
			// Svelte's and SolidJS's collectives fund SvelteKit and SolidStart too.
			names: 'Svelte, SolidJS, Astro and Nuxt',
			slugs: ['svelte', 'solid', 'astrodotbuild', 'nuxtjs']
		},
		{
			title: 'Build tools',
			names: 'Vite, webpack, Rollup and Babel',
			slugs: ['vite', 'webpack', 'rollup', 'babel']
		},
		{
			title: 'Linting and formatting',
			names: 'ESLint, Prettier, Stylelint, Biome and Oxc',
			slugs: ['eslint', 'prettier', 'stylelint', 'biome', 'oxc']
		}
	];

	const METRIC_OPTIONS: { value: Metric; label: string; title: string }[] = [
		{ value: 'balance', label: 'Balance', title: 'Balance' },
		{ value: 'income', label: 'Contributions', title: 'Contributions a month' },
		{ value: 'expenses', label: 'Expenses', title: 'Expenses a month' }
	];
	const RANGE_OPTIONS = [
		{ value: '1y', label: '1 year', short: 'Last year', months: 12 },
		{ value: '2y', label: '2 years', short: 'Last 2 years', months: 24 },
		{ value: 'all', label: 'All time', short: 'All time', months: Infinity }
	];
	const VIEW_OPTIONS = [
		{ value: 'combined', label: 'Combined', icon: ChartLine },
		{ value: 'split', label: 'Split', icon: LayoutGrid }
	];

	/** Every collective in the address, found or not, in its order. */
	const slugs = $derived(results.map((result) => result.slug));
	const found = $derived(results.filter((result): result is Compared => !('missing' in result)));
	const colors = $derived(pickColors(found.map((collective) => collective.logo)));
	const collectives = $derived(
		found.map((collective, index) => ({
			...collective,
			color: colors[index],
			figures: figures(collective)
		}))
	);
	const missing = $derived(results.filter((result): result is Missing => 'missing' in result));
	const currencies = $derived([...new Set(collectives.map((collective) => collective.currency))]);

	/** A setting from the address, or `fallback` when it is missing or unknown. */
	const param = (name: string, allowed: string[], fallback: string) => {
		const value = page.url.searchParams.get(name);
		return value && allowed.includes(value) ? value : fallback;
	};
	const metric = $derived(
		param(
			'metric',
			METRIC_OPTIONS.map((option) => option.value),
			'balance'
		) as Metric
	);
	const range = $derived(
		param(
			'show',
			RANGE_OPTIONS.map((option) => option.value),
			'2y'
		)
	);
	const view = $derived(
		param(
			'view',
			VIEW_OPTIONS.map((option) => option.value),
			'combined'
		)
	);
	const sort = $derived(
		param(
			'sort',
			SORT_OPTIONS.flatMap((option) => [option.value, `${option.value}-asc`]),
			'balance'
		) as Sort
	);
	const metricOption = $derived(METRIC_OPTIONS.find((option) => option.value === metric)!);
	const rangeOption = $derived(RANGE_OPTIONS.find((option) => option.value === range)!);
	const viewOption = $derived(VIEW_OPTIONS.find((option) => option.value === view)!);

	/**
	 * The address a change was last sent to, until it arrives. `page.url` only changes once the
	 * navigation is done, so a second change made before then would otherwise drop the first.
	 */
	let pending: Search | undefined;

	/** Opens the comparison at `search`, keeping the page's scroll and focus. */
	function show(search: Search, replace: boolean) {
		pending = search;
		return goto(resolve(`/compare${search}`), { replace, reset: false }).finally(() => {
			if (pending === search) pending = undefined;
		});
	}

	/** Keeps a chart setting in the address, so it survives a reload and can be shared. */
	function setParam({ name, value, fallback }: { name: string; value: string; fallback: string }) {
		// A toggle group sends an empty value when its pressed item is pressed again, which keeps it.
		if (!value) return;
		const params = new SvelteURLSearchParams(pending ?? page.url.search);
		if (value === fallback) params.delete(name);
		else params.set(name, value);
		show(compareSearch(addressed(), `?${params}`), true);
	}
	const setMetric = (value: string) => setParam({ name: 'metric', value, fallback: 'balance' });
	const setRange = (value: string) => setParam({ name: 'show', value, fallback: '2y' });
	const setView = (value: string) => setParam({ name: 'view', value, fallback: 'combined' });
	const setSort = (value: string) => setParam({ name: 'sort', value, fallback: 'balance' });

	/**
	 * The collectives in the address last sent, so a change made while one is still arriving keeps
	 * it, where the page's `slugs` would drop it.
	 */
	const addressed = () => parseSlugs(new URLSearchParams(pending ?? page.url.search).get('c'));

	/** Compares `next`, as a new entry in the history, so Back undoes adding or removing one. */
	const compare = (next: string[]) => show(compareSearch(next, pending ?? page.url.search), false);

	/** Collectives picked whose figures are still on their way. */
	let adding = $state<CollectiveMatch[]>([]);

	/**
	 * Fetches a picked collective before adding it to the address, with its chip showing meanwhile.
	 * Adding it first left the page as it was, then dimmed, until Open Collective answered.
	 */
	async function add(match: CollectiveMatch) {
		if (slugs.includes(match.slug) || adding.some((other) => other.slug === match.slug)) return;
		adding.push(match);
		try {
			// A failure shows on the page once it is in the address.
			await getCompared(match.slug).catch(() => {});
			await compare([...addressed(), match.slug]);
		} finally {
			// Even when the page could not open, or its chip would spin on for good.
			adding.splice(
				adding.findIndex((other) => other.slug === match.slug),
				1
			);
		}
	}
	const full = $derived(slugs.length + adding.length >= MAX_COMPARED);

	const now = $derived(
		new Date(Math.max(0, ...collectives.map((collective) => Date.parse(collective.fetchedAt))))
	);
	const lines = $derived(
		collectives.map((collective) => ({
			...collective,
			points: trendPoints({ months: collective.months, metric, count: rangeOption.months, now })
		}))
	);

	const searchName = $derived(slugs.length ? 'Add a collective' : 'Pick a collective');

	const names = $derived(collectives.map((collective) => collective.name).join(', '));
	const title = $derived(names ? `Compare ${names}` : 'Compare collectives');
	const description = $derived(
		names
			? `${names} on Open Collective, side by side: balance, contributions, expenses and how long the money lasts.`
			: 'Put collectives on Open Collective side by side: balance, contributions, expenses and how long the money lasts.'
	);
</script>

<svelte:head>
	<title>{title} · Open Work</title>
	<meta property="og:title" content="{title} · Open Work" />
	<meta name="description" content={description} />
	<meta property="og:description" content={description} />
</svelte:head>

<div class="flex flex-col gap-4 md:gap-6">
	<div class="flex flex-col gap-3">
		<h1>Compare collectives</h1>
		<p class="max-w-2xl text-pretty text-muted-foreground">
			See how their balance, contributions, expenses and runway measure up.
		</p>
	</div>

	<div class="flex flex-col gap-3">
		<!--
			The field keeps its place and size whether none, some or five are picked, so picking or
			removing one never moves it.
		-->
		<div class="max-w-xl">
			<div class="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
				<label for="compare-search" class="font-medium">{searchName}</label>
				{#if full}
					<span class="text-muted-foreground">
						{MAX_COMPARED} is the most. Remove one first.
					</span>
				{/if}
			</div>
			<CollectiveSearch
				id="compare-search"
				name={searchName}
				field
				disabled={full}
				onchoose={(match) => {
					if (match) add(match);
				}}
			/>
		</div>

		{#if collectives.length > 0 || adding.length > 0}
			<h2 id="compared-heading" class="sr-only">Collectives compared</h2>
			<ul aria-labelledby="compared-heading" class="flex flex-wrap gap-2">
				{#each collectives as collective (collective.slug)}
					<li
						class="flex min-w-0 items-center gap-2 rounded-md border bg-card py-1 pr-1 pl-2.5 text-sm"
					>
						<a
							href={resolve(`/collective/[handle]${dashboardSearch()}`, {
								handle: collective.slug
							})}
							class="relative flex min-h-6 min-w-0 items-center gap-2 rounded-sm font-medium underline-offset-4 after:absolute after:inset-x-0 after:-inset-y-2.5 hover:underline"
						>
							{#if collective.imageUrl}
								<img
									src={collective.imageUrl}
									alt=""
									class="size-5 shrink-0 rounded border bg-card object-contain"
								/>
							{/if}
							<span class="min-w-0 wrap-break-word">{collective.name}</span>
						</a>
						<!-- Small beside the name, with a fingertip's worth of room to hit it. -->
						<Button
							variant="ghost"
							size="icon"
							class="relative size-7 shrink-0 text-muted-foreground after:absolute after:-inset-1.5 pointer-coarse:size-7"
							onclick={() => compare(addressed().filter((slug) => slug !== collective.slug))}
						>
							<X />
							<span class="sr-only">Remove {collective.name}</span>
						</Button>
					</li>
				{/each}
				{#each adding as match (match.slug)}
					<li
						class="flex min-w-0 items-center gap-2 rounded-md border bg-card py-1 pr-1 pl-2.5 text-sm text-muted-foreground"
					>
						<span class="flex min-h-6 min-w-0 items-center gap-2 font-medium">
							{#if match.imageUrl}
								<img
									src={match.imageUrl}
									alt=""
									class="size-5 shrink-0 rounded border bg-card object-contain"
								/>
							{/if}
							<span class="min-w-0 wrap-break-word">{match.name}</span>
						</span>
						<span class="flex size-7 shrink-0 items-center justify-center">
							<Spinner />
						</span>
					</li>
				{/each}
			</ul>
		{/if}
	</div>

	{#each missing as { slug, missing: message, retry } (slug)}
		<Alert.Root variant="destructive">
			<Alert.Title>{message}</Alert.Title>
			<Alert.Description class="flex flex-row flex-wrap gap-2">
				{#if retry}
					<Button variant="outline" size="sm" onclick={() => getCompared(slug).refresh()}>
						Try again
					</Button>
				{/if}
				<Button
					variant="outline"
					size="sm"
					onclick={() => compare(addressed().filter((other) => other !== slug))}
				>
					Remove it
				</Button>
			</Alert.Description>
		</Alert.Root>
	{/each}

	{#if slugs.length === 0}
		<!-- Each comparison shows its line-up of logos, so it can be picked out before its name is read. -->
		<nav aria-labelledby="examples-heading" class="flex flex-col gap-4">
			<h2
				id="examples-heading"
				class="border-b-[3px] border-double border-rule pb-3 font-display text-2xl font-semibold text-primary"
			>
				Comparisons to try
			</h2>
			<ul class="grid gap-4 @xl/main:grid-cols-2 @5xl/main:grid-cols-4">
				{#each EXAMPLES as example (example.title)}
					<li>
						<a
							href={resolve(`/compare${compareSearch(example.slugs)}`)}
							class="group flex h-full flex-col gap-4 rounded-xl border bg-card p-5 transition-colors hover:border-primary/40 hover:bg-accent focus-visible:bg-accent"
						>
							<span class="flex">
								{#each example.slugs as slug (slug)}
									<img
										src={collectiveLogo(slug)}
										alt=""
										class="-ml-2 size-10 shrink-0 rounded-lg border bg-card object-contain ring-2 ring-card group-hover:ring-accent first:ml-0"
										loading="lazy"
									/>
								{/each}
							</span>
							<span class="flex flex-col gap-1">
								<span class="font-medium underline-offset-4 group-hover:underline">
									{example.title}
								</span>
								<span class="text-sm text-muted-foreground">{example.names}</span>
							</span>
						</a>
					</li>
				{/each}
			</ul>
		</nav>
	{:else if collectives.length > 0}
		{#if currencies.length > 1}
			<Alert.Root>
				<Alert.Title>Amounts are not converted</Alert.Title>
				<Alert.Description>
					These collectives hold their money in {currencies.join(' and ')}. Each amount is in its
					collective's own currency, so the lines and bars compare the numbers as they are.
				</Alert.Description>
			</Alert.Root>
		{/if}

		<Card.Root class="@container/card">
			<Card.Header>
				<Card.Title>{metricOption.title}</Card.Title>
				<!-- Buttons where the card has room for them, and selects under the title where it does not. -->
				<Card.Action
					class="flex flex-wrap justify-end gap-2 @max-[767px]/card:col-span-2 @max-[767px]/card:col-start-1 @max-[767px]/card:row-start-2 @max-[767px]/card:justify-start @max-[767px]/card:justify-self-stretch"
				>
					<div class="hidden @[767px]/card:contents">
						<span id="metric-label" class="sr-only">Compare by</span>
						<ToggleGroup.Root
							type="single"
							variant="outline"
							aria-labelledby="metric-label"
							bind:value={() => metric, setMetric}
						>
							{#each METRIC_OPTIONS as option (option.value)}
								<ToggleGroup.Item value={option.value}>{option.label}</ToggleGroup.Item>
							{/each}
						</ToggleGroup.Root>
						<span id="range-label" class="sr-only">Range</span>
						<ToggleGroup.Root
							type="single"
							variant="outline"
							aria-labelledby="range-label"
							bind:value={() => range, setRange}
						>
							{#each RANGE_OPTIONS as option (option.value)}
								<ToggleGroup.Item value={option.value}>{option.label}</ToggleGroup.Item>
							{/each}
						</ToggleGroup.Root>
						<span id="view-label" class="sr-only">Lines</span>
						<ToggleGroup.Root
							type="single"
							variant="outline"
							aria-labelledby="view-label"
							bind:value={() => view, setView}
						>
							{#each VIEW_OPTIONS as option (option.value)}
								<ToggleGroup.Item value={option.value}>
									<option.icon aria-hidden="true" />
									<span class="@max-[55rem]/card:sr-only">{option.label}</span>
								</ToggleGroup.Item>
							{/each}
						</ToggleGroup.Root>
					</div>
					<div class="contents @[767px]/card:hidden">
						<Label for="metric-select" class="sr-only">Compare by</Label>
						<Select.Root type="single" bind:value={() => metric, setMetric}>
							<Select.Trigger id="metric-select">{metricOption.label}</Select.Trigger>
							<Select.Content>
								{#each METRIC_OPTIONS as option (option.value)}
									<Select.Item value={option.value} label={option.label} />
								{/each}
							</Select.Content>
						</Select.Root>
						<Label for="range-select" class="sr-only">Range</Label>
						<Select.Root type="single" bind:value={() => range, setRange}>
							<Select.Trigger id="range-select">{rangeOption.short}</Select.Trigger>
							<Select.Content>
								{#each RANGE_OPTIONS as option (option.value)}
									<Select.Item value={option.value} label={option.short} />
								{/each}
							</Select.Content>
						</Select.Root>
						<Label for="view-select" class="sr-only">Lines</Label>
						<Select.Root type="single" bind:value={() => view, setView}>
							<Select.Trigger id="view-select">{viewOption.label}</Select.Trigger>
							<Select.Content>
								{#each VIEW_OPTIONS as option (option.value)}
									<Select.Item value={option.value} label={option.label} />
								{/each}
							</Select.Content>
						</Select.Root>
					</div>
				</Card.Action>
			</Card.Header>
			<Card.Content class="px-2 pt-4 sm:px-6 sm:pt-6">
				<TrendChart {lines} split={view === 'split'} />
			</Card.Content>
		</Card.Root>

		<ComparisonLedger rows={collectives} {sort} onsort={setSort} />
	{/if}
</div>
