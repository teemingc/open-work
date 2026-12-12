<script lang="ts" module>
	import type { Figures } from './comparison';

	/** What the ledger can be ranked by: each of its columns of figures. */
	export type SortKey = keyof Figures;

	/** A column to rank by, largest first, or smallest first with "-asc" after it. */
	export type Sort = SortKey | `${SortKey}-asc`;

	export const SORT_OPTIONS: { value: SortKey; label: string }[] = [
		{ value: 'balance', label: 'Balance' },
		{ value: 'income', label: 'Contributions a month' },
		{ value: 'change', label: 'Change' },
		{ value: 'expenses', label: 'Expenses a month' },
		{ value: 'runway', label: 'Money left' }
	];

	export interface LedgerRow {
		slug: string;
		name: string;
		imageUrl: string | null;
		color: string;
		currency: string;
		figures: Figures;
	}
</script>

<script lang="ts">
	import { resolve } from '$app/paths';
	import { ArrowDown, ArrowUp, TrendingDown, TrendingUp } from '@lucide/svelte';
	import { moneyFormat, runwayLength } from '#lib/chart-format.js';
	import { dashboardSearch } from '#lib/dashboard-search.svelte.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { AVERAGE_MONTHS } from './comparison';

	let {
		rows,
		sort,
		onsort
	}: {
		rows: LedgerRow[];
		sort: Sort;
		onsort: (sort: string) => void;
	} = $props();

	/**
	 * A balance that is not shrinking outlasts any that is, so it ranks above them all, and a
	 * collective with no year before to compare ranks below any change.
	 */
	const rank = (row: LedgerRow, key: SortKey) =>
		row.figures[key] ?? (key === 'change' ? -Infinity : Infinity);

	const percent = new Intl.NumberFormat('en-US', {
		style: 'percent',
		maximumFractionDigits: 0,
		signDisplay: 'exceptZero'
	});

	const ascending = $derived(sort.endsWith('-asc'));
	const key = $derived(sort.replace('-asc', '') as SortKey);

	const sorted = $derived(
		rows.toSorted((a, b) => (ascending ? rank(a, key) - rank(b, key) : rank(b, key) - rank(a, key)))
	);

	/** Each column's largest figure: its bar fills the cell, and the others are drawn against it. */
	const longest = $derived(
		Object.fromEntries(
			SORT_OPTIONS.map(({ value }) => [
				value,
				Math.max(0, ...rows.map((row) => row.figures[value] ?? 0))
			])
		) as Record<SortKey, number>
	);

	/** Whether `row` has the most in a column, where a balance that is not shrinking beats any runway. */
	const leads = (row: LedgerRow, key: SortKey) => {
		const most = Math.max(...rows.map((other) => rank(other, key)));
		return most > 0 && rank(row, key) === most;
	};

	const sortLabel = $derived(SORT_OPTIONS.find((option) => option.value === key)!.label);

	const text = (row: LedgerRow, key: SortKey) => {
		const value = row.figures[key];
		if (key === 'runway') return value === null ? 'Not shrinking' : runwayLength(value);
		if (key === 'change')
			return value === null ? 'No year before' : percent.format(value).replace('-', '−');
		return moneyFormat(row.currency).format(value ?? 0);
	};
</script>

<!-- Laid out like the leaderboard's standings: a ruled heading, the ledger in a card, and its note under it. -->
<section aria-labelledby="ledger-heading" class="@container/ledger">
	<div class="flex items-end justify-between gap-3 border-b-[3px] border-double border-rule pb-3">
		<h2 id="ledger-heading" class="font-display text-2xl font-semibold text-primary">
			Side by side
		</h2>
		<!-- Stacked, the ledger has no headings to press, so a select ranks it instead. -->
		<div class="@3xl/ledger:hidden">
			<Label for="sort-select" class="sr-only">Rank by</Label>
			<Select.Root type="single" bind:value={() => key, onsort}>
				<Select.Trigger id="sort-select">{sortLabel}</Select.Trigger>
				<Select.Content>
					{#each SORT_OPTIONS as option (option.value)}
						<Select.Item value={option.value} label={option.label} />
					{/each}
				</Select.Content>
			</Select.Root>
		</div>
	</div>

	<div class="mt-4 overflow-hidden rounded-xl border bg-card text-sm">
		<table class="ledger @max-3xl/ledger:ledger-stacked">
			<caption class="sr-only">
				Balance, contributions, change in contributions, expenses and money left by collective
			</caption>
			<thead class="text-xs">
				<tr>
					<th scope="col" class="py-2 pr-3 pl-3 sm:pl-4">Collective</th>
					{#each SORT_OPTIONS as option (option.value)}
						<th
							scope="col"
							class="px-3 py-2 text-right whitespace-nowrap last:pr-4"
							aria-sort={option.value !== key ? undefined : ascending ? 'ascending' : 'descending'}
						>
							<!-- Stacked, the headings are for screen readers only, so they are text and nothing to tab to. -->
							<span class="@3xl/ledger:hidden">{option.label}</span>
							<!-- Pressing a heading ranks by it, largest first, and pressing it again turns the order round. -->
							<button
								type="button"
								class="relative inline-flex min-h-6 items-center gap-1 rounded-sm font-medium underline-offset-4 after:absolute after:-inset-2 hover:text-foreground hover:underline aria-pressed:text-foreground @max-3xl/ledger:hidden"
								aria-pressed={option.value === key}
								onclick={() =>
									onsort(option.value === key && !ascending ? `${option.value}-asc` : option.value)}
							>
								{#if option.value === key}
									{#if ascending}
										<ArrowUp size={12} aria-hidden="true" />
									{:else}
										<ArrowDown size={12} aria-hidden="true" />
									{/if}
								{/if}
								{option.label}
							</button>
						</th>
					{/each}
				</tr>
			</thead>
			<tbody>
				{#each sorted as row (row.slug)}
					<tr class="@max-3xl/ledger:px-3">
						<th scope="row" class="py-2.5 pr-3 pl-3 font-normal sm:pl-4 @max-3xl/ledger:px-0">
							<a
								href={resolve(`/collective/[handle]${dashboardSearch()}`, { handle: row.slug })}
								class="flex min-w-0 items-center gap-2.5 font-medium hover:underline"
							>
								{#if row.imageUrl}
									<img
										src={row.imageUrl}
										alt=""
										class="size-6 shrink-0 rounded-full border bg-card object-cover"
										loading="lazy"
									/>
								{:else}
									<span class="size-6 shrink-0 rounded-full border bg-muted"></span>
								{/if}
								<span class="min-w-0 wrap-break-word">{row.name}</span>
							</a>
						</th>
						{#each SORT_OPTIONS as option (option.value)}
							{@const value = row.figures[option.value]}
							<td
								data-label={option.value === 'change' ? 'Change in contributions' : option.label}
								class={[
									'px-3 py-2.5 text-right align-top @max-3xl/ledger:px-0 @3xl/ledger:last:pr-4',
									option.value === 'change' ? '@3xl/ledger:w-[12%]' : '@3xl/ledger:w-[17%]'
								]}
							>
								{#if option.value === 'change'}
									<!-- Up and down are told by the arrow and the sign as well as the colour. -->
									<span
										class={[
											'inline-flex items-center gap-1',
											value === null || value === 0
												? 'text-muted-foreground'
												: value > 0
													? 'text-status-paid'
													: 'text-destructive',
											leads(row, option.value) && 'font-semibold'
										]}
									>
										{#if value !== null && value !== 0}
											{@const Icon = value > 0 ? TrendingUp : TrendingDown}
											<Icon size={14} aria-hidden="true" />
										{/if}
										{text(row, option.value)}
									</span>
								{:else}
									<!-- The column's largest is in bold, so the lead does not rest on the bar alone. -->
									<span class={{ 'font-semibold': leads(row, option.value) }}>
										{text(row, option.value)}
									</span>
									<!-- A track under every bar, so a short one still reads as a share of the longest. -->
									<div class="clear-both mt-1.5 h-2 rounded-full bg-muted">
										<!-- A balance that is not shrinking lasts longest, so its bar is full. -->
										{#if (value === null && option.value === 'runway') || (value !== null && value > 0)}
											<div
												class="h-full min-w-1 rounded-full"
												style:width="{value === null
													? 100
													: (value / longest[option.value]) * 100}%"
												style:background={row.color}
											></div>
										{/if}
									</div>
								{/if}
							</td>
						{/each}
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
	<p class="mt-3 max-w-2xl text-sm text-pretty text-muted-foreground">
		Contributions and expenses are averages of the last {AVERAGE_MONTHS} months, and the change is those
		months' contributions against the {AVERAGE_MONTHS} before. Money left is how long the balance lasts
		at those averages.
	</p>
</section>
