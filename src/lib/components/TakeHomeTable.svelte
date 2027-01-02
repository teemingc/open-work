<script lang="ts">
	import { formatAmount } from '#lib/format.js';
	import type { Deduction } from '#lib/worklog.js';

	interface Pay {
		gross: number;
		lines: { deduction: Deduction; amount: number }[];
		net: number;
	}

	let {
		currency,
		soFar,
		projected,
		average,
		change = false,
		cents = false,
		grossLabel = 'Gross',
		earnedLabel = projected ? 'So far' : 'Earned',
		projectedLabel = 'Projected'
	}: {
		currency: string;
		soFar: Pay;
		/** Where the period could end. Left out once it is over, when what was earned is all there is. */
		projected?: Pay;
		/** The period's average month, where it has months to average. */
		average?: Pay;
		/**
		 * Adds a column of what `projected` adds to your pay or takes from it, with every amount in
		 * whole units so the three columns fit a phone.
		 */
		change?: boolean;
		/** Keeps the cents with `change`, for amounts as small as an hour's. */
		cents?: boolean;
		grossLabel?: string;
		earnedLabel?: string;
		projectedLabel?: string;
	} = $props();

	// The table names the currency once, in its corner, so its figures fit a phone.
	const amount = (value: number) =>
		change && !cents ? whole.format(value) : formatAmount(value, currency);
	const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
	/** Between the amounts as shown, as a change rounded by itself can be one off from its row. */
	const difference = (from: number, to: number) => {
		const places = cents ? 100 : 1;
		const by = (Math.round(to * places) - Math.round(from * places)) / places;
		return `${by > 0 ? '+' : by < 0 ? '−' : ''}${amount(Math.abs(by))}`;
	};
</script>

<!-- Where its card is taller than the table, the rows share out the extra height. -->
<div class="@container -mx-2 flex-1 overflow-x-auto sm:-mx-3">
	<table
		class={[
			'ledger h-full text-sm',
			change ? '@max-[21.25rem]:ledger-stacked' : '@max-[15.5rem]:ledger-stacked'
		]}
	>
		<thead>
			<tr>
				<th scope="col" class="px-2 py-2 text-left font-normal sm:px-3">
					<span class="sr-only">Line, in </span>{currency}
				</th>
				<th scope="col" class="px-2 py-2 text-right font-medium sm:px-3">{earnedLabel}</th>
				{#if projected}
					<th scope="col" class="px-2 py-2 text-right font-medium sm:px-3">{projectedLabel}</th>
				{/if}
				{#if projected && change}
					<th scope="col" class="px-2 py-2 text-right font-medium sm:px-3">Change</th>
				{/if}
				{#if average}
					<th scope="col" class="px-2 py-2 text-right font-medium whitespace-nowrap sm:px-3">
						A month
					</th>
				{/if}
			</tr>
		</thead>
		<tbody class="tabular-nums">
			<tr>
				<th scope="row" class="px-2 py-2 text-left font-normal sm:px-3">{grossLabel}</th>
				<td data-label={earnedLabel} class="px-2 py-2 text-right sm:px-3">{amount(soFar.gross)}</td>
				{#if projected}
					<td data-label={projectedLabel} class="px-2 py-2 text-right sm:px-3">
						{amount(projected.gross)}
					</td>
				{/if}
				{#if projected && change}
					<td data-label="Change" class="px-2 py-2 text-right sm:px-3">
						{difference(soFar.gross, projected.gross)}
					</td>
				{/if}
				{#if average}
					<td data-label="A month" class="px-2 py-2 text-right sm:px-3">
						{amount(average.gross)}
					</td>
				{/if}
			</tr>
			{#each soFar.lines as line, index (line.deduction.id)}
				<tr>
					<th scope="row" class="px-2 py-2 text-left font-normal text-muted-foreground sm:px-3">
						{line.deduction.name || 'Deduction'}
						{#if line.deduction.kind === 'percent'}
							<span class="tabular-nums">{line.deduction.rate}%</span>
						{/if}
					</th>
					<td data-label={earnedLabel} class="px-2 py-2 text-right text-muted-foreground sm:px-3">
						−{amount(line.amount)}
					</td>
					{#if projected}
						<td
							data-label={projectedLabel}
							class="px-2 py-2 text-right text-muted-foreground sm:px-3"
						>
							−{amount(projected.lines[index].amount)}
						</td>
					{/if}
					{#if projected && change}
						<td data-label="Change" class="px-2 py-2 text-right text-muted-foreground sm:px-3">
							{difference(projected.lines[index].amount, line.amount)}
						</td>
					{/if}
					{#if average}
						<td data-label="A month" class="px-2 py-2 text-right text-muted-foreground sm:px-3">
							−{amount(average.lines[index].amount)}
						</td>
					{/if}
				</tr>
			{/each}
			<tr class="font-semibold">
				<!-- On one line, as a narrow table broke it at its hyphen. -->
				<th scope="row" class="px-2 py-2 text-left whitespace-nowrap sm:px-3">Take-home</th>
				<td data-label={earnedLabel} class="px-2 py-2 text-right sm:px-3">{amount(soFar.net)}</td>
				{#if projected}
					<td data-label={projectedLabel} class="px-2 py-2 text-right sm:px-3">
						{amount(projected.net)}
					</td>
				{/if}
				{#if projected && change}
					<td data-label="Change" class="px-2 py-2 text-right sm:px-3">
						{difference(soFar.net, projected.net)}
					</td>
				{/if}
				{#if average}
					<td data-label="A month" class="px-2 py-2 text-right sm:px-3">
						{amount(average.net)}
					</td>
				{/if}
			</tr>
		</tbody>
	</table>
</div>
