<script lang="ts">
	import { resolve } from '$app/paths';
	import { clientColor } from '#lib/client-colors.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import ClientBars from '#lib/components/ClientBars.svelte';
	import { formatHours, formatMoney, parseIsoDate } from '#lib/format.js';
	import {
		monthNet,
		type ClientTotal,
		type MonthlyAverage,
		type TimeOffCost,
		type WorkLogData,
		type YearSummary
	} from '#lib/worklog.js';

	let {
		data,
		summary,
		today,
		average,
		cost
	}: {
		data: WorkLogData;
		summary: YearSummary;
		today: string;
		average?: MonthlyAverage;
		cost?: TimeOffCost;
	} = $props();

	const shortMonth = new Intl.DateTimeFormat('en', { month: 'short' });
	const thisMonth = $derived(today.slice(0, 7));

	/** Every month of the year, those ahead of this one included. */
	const year = $derived(
		summary.months.map((month) => ({
			month: month.month,
			name: shortMonth.format(parseIsoDate(`${month.month}-01`)),
			ahead: month.month > thisMonth,
			logged: month.logged,
			expected: month.expectedSoFar,
			difference: month.logged - month.expectedSoFar,
			// After deductions, as the work log's figure for the month is.
			earned: monthNet({ data, amounts: month.amounts })
		}))
	);

	/** Each client's hours and earnings over the year, against the year's share of its target. */
	const totals = $derived.by(() => {
		const byClient: Record<string, ClientTotal> = {};
		for (const month of summary.months) {
			for (const total of month.clients) {
				const sum = (byClient[total.client.id] ??= {
					...total,
					hours: 0,
					amount: 0,
					target: undefined
				});
				sum.hours += total.hours;
				sum.amount += total.amount;
				if (total.target !== undefined) sum.target = (sum.target ?? 0) + total.target;
			}
		}
		return data.clients.flatMap((client) => byClient[client.id] ?? []);
	});

	/**
	 * What the year's hours not worked would have paid, before deductions and in the currency of the
	 * clients' pay it stands beside. Left out when they are paid in several.
	 */
	const unpaid = $derived.by(() => {
		const currencies = new Set(totals.map(({ client }) => client.currency));
		if (!cost || cost.total.gross >= 0 || currencies.size !== 1) return undefined;
		const [currency] = currencies;
		const amount = -cost.total.gross;
		if (currency === cost.currency) return { amount, currency };
		return data.exchange && { amount: amount / data.exchange.rate, currency };
	});

	/** What the hours a month was under cost after deductions, or those over paid. */
	const balances = $derived(
		new Map(cost?.months.map(({ month, missed, extra }) => [month, missed + extra]))
	);

	/** A client's hours in a month, as "YYYY-MM". */
	function hoursFor(month: string, clientId: string): number {
		return (
			summary.months
				.find((summary) => summary.month === month)
				?.clients.find((total) => total.client.id === clientId)?.hours ?? 0
		);
	}

	/**
	 * The month whose bar is open, as "YYYY-MM". One for the whole list, so opening a month's
	 * figures closes another's: with a popover to each row, one opened by a click stayed while the
	 * pointer opened the next.
	 */
	let opened = $state<string>();

	/** Where a month's bar sits: under its hours, or between the figures where the list is wide. */
	const BAR_PLACE =
		'relative col-span-2 col-start-2 row-start-2 h-2.5 @lg/months:col-span-1 @lg/months:col-start-3 @lg/months:row-start-1';

	const clientIndex = $derived(new Map(data.clients.map((client, index) => [client.id, index])));

	/** The months up to this one: those ahead have nothing to draw. */
	const rows = $derived(year.filter((month) => !month.ahead));

	/**
	 * The hours the months' bars are measured against: the most any month logged or was expected to,
	 * so the months compare by length down the list.
	 */
	const scale = $derived(Math.max(1, ...rows.map((row) => Math.max(row.logged, row.expected))));

	/**
	 * Whether the split stands as a square beside the months. It is as tall as some ten of them, so
	 * beside a year begun in November it towered over two rows and a blank.
	 */
	const square = $derived(totals.length > 1 && rows.length >= 7);
</script>

<!--
	A month's hours on the scale all the months share: a track as long as the hours expected, the
	clients' hours over it, and a tick where the expected hours end.
-->
{#snippet bar(row: { expected: number; hours: (clientId: string) => number })}
	<span
		class="absolute inset-y-0 left-0 w-(--expected) rounded-[2px] bg-rule/15"
		style:--expected="{(row.expected / scale) * 100}%"
	></span>
	<span class="absolute inset-0 flex gap-px">
		{#each totals as { client } (client.id)}
			{const hours = $derived(row.hours(client.id))}
			{#if hours}
				<span
					class="w-(--hours) rounded-[2px] bg-(--client)"
					style:--client={clientColor(client, clientIndex.get(client.id) ?? 0)}
					style:--hours="{(hours / scale) * 100}%"
				></span>
			{/if}
		{/each}
	</span>
	<span
		class="absolute -inset-y-1 left-(--expected) w-px bg-rule"
		style:--expected="{(row.expected / scale) * 100}%"
	></span>
{/snippet}

<Card.Root class="@container/card">
	<Card.Header>
		<Card.Title>{totals.length > 1 ? 'Clients and months' : 'Months'}</Card.Title>
	</Card.Header>
	<!--
		The year's split between clients, then each month's. A wide card sets the two side by side: the
		split as a square sheet, ten squares by ten, about as tall as the twelve months beside it, or
		as the strip it is elsewhere while the year has few months to stand beside. A narrower card
		runs the sheet its whole width above them.
	-->
	<Card.Content
		class={[
			'flex flex-col gap-6',
			totals.length > 1 &&
				'@5xl/card:grid @5xl/card:grid-cols-[20rem_minmax(0,1fr)] @5xl/card:items-start @5xl/card:gap-10'
		]}
	>
		{#if totals.length > 1}
			<ClientBars
				{totals}
				clients={data.clients}
				expected={summary.expectedSoFar}
				{unpaid}
				class="max-w-none"
				sheetClass={square ? '@5xl/card:aspect-square @5xl/card:grid-rows-10' : undefined}
			/>
		{/if}
		<!--
			Each month is a line of the ledger with its hours drawn in it: a bar in the clients' colours
			on a track as long as the hours expected, closed by a tick. The track left empty is the hours
			under, and a bar past the tick the hours over, which a signed figure and a row of coloured
			numbers left to be worked out; the bar opens both as figures. Every month shares one scale, so the list reads down as a
			chart of the year. It is the same list at every width, as a table of columns showed less than
			a phone did wherever it ran out of room: the bar sits between the figures where the list is
			wide enough, and under the hours where it is not. The list measures itself, as it is the
			card's width under the split and less beside it.
		-->
		<div class="@container/months -mx-3">
			<ul
				class="ledger-rows grid grid-cols-[auto_1fr_auto] gap-x-3 text-sm tabular-nums @lg/months:grid-cols-[auto_auto_1fr_auto] @lg/months:gap-x-5"
			>
				{#each year as row (row.month)}
					<!--
						Beside the square, the months ahead keep their lines, empty, so the list stands as tall
						as the sheet in August as in December. Elsewhere they would only be blank lines.
					-->
					<li
						class={[
							'col-span-full grid grid-cols-subgrid items-center gap-y-1.5 px-3 py-2.5',
							row.ahead && (square ? '@max-5xl/card:hidden' : 'hidden')
						]}
					>
						{#if row.ahead}
							<span class="text-muted-foreground">{row.name}</span>
						{:else}
							<a
								href="{resolve('/worklog')}?month={row.month}"
								class="relative font-medium after:absolute after:-inset-2 hover:underline"
							>
								{row.name}
							</a>
							<span class="@lg/months:text-right">
								{formatHours(row.logged)}
								<span class="text-muted-foreground">of {formatHours(row.expected)} h</span>
							</span>
							<!--
								The bar opens the figures it draws, as the charts above do when touched: each
								client's hours in the month, and how far the month is over or under the hours
								expected, which the empty track or the bar past the tick shows.
							-->
							<Popover.Root
								bind:open={
									() => opened === row.month,
									(open) => {
										if (open) opened = row.month;
										else if (opened === row.month) opened = undefined;
									}
								}
							>
								<Popover.Trigger openOnHover openDelay={200}>
									{#snippet child({ props })}
										<!-- A 40px target around a bar too thin to tap. -->
										<button
											{...props}
											class={[
												BAR_PLACE,
												'cursor-pointer rounded-[2px] after:absolute after:inset-x-0 after:-inset-y-4'
											]}
										>
											{@render bar({
												expected: row.expected,
												hours: (clientId) => hoursFor(row.month, clientId)
											})}
											<span class="sr-only">{row.name} hours</span>
										</button>
									{/snippet}
								</Popover.Trigger>
								<Popover.Content class="w-auto min-w-48 p-3 text-sm tabular-nums" align="start">
									<ul class="grid gap-1.5">
										{#each totals as { client } (client.id)}
											{const hours = $derived(hoursFor(row.month, client.id))}
											<li class="flex items-center gap-2">
												<span
													class="size-2.5 shrink-0 rounded-[2px] bg-(--client)"
													style:--client={clientColor(client, clientIndex.get(client.id) ?? 0)}
													aria-hidden="true"
												></span>
												<span class="text-muted-foreground">{client.name}</span>
												<span class="ml-auto pl-4 font-medium">
													{hours ? `${formatHours(hours)} h` : '—'}
												</span>
											</li>
										{/each}
										{const balance = $derived(balances.get(row.month))}
										<li
											class={[
												'flex justify-between gap-4 border-t pt-1.5 font-medium',
												row.difference >= 0 ? 'text-status-paid' : 'text-destructive'
											]}
										>
											{#if row.difference === 0}
												On target
											{:else}
												<span>
													{formatHours(Math.abs(row.difference))} h {row.difference > 0
														? 'over'
														: 'under'}
												</span>
												{#if cost && balance}
													<span>
														{balance < 0 ? '−' : '+'}{formatMoney(Math.abs(balance), cost.currency)}
													</span>
												{/if}
											{/if}
										</li>
									</ul>
								</Popover.Content>
							</Popover.Root>
							<span
								class="col-start-3 row-start-1 text-right @lg/months:col-start-4 @lg/months:min-w-20"
							>
								{row.earned ? formatMoney(row.earned.amount, row.earned.currency) : ''}
							</span>
						{/if}
					</li>
				{/each}
				<!--
					The months finished, averaged, closing the list as a ledger's total does: the hours and
					bar on the months' scale, and the take-home the table above breaks down.
				-->
				{#if average}
					<li
						class="col-span-full grid grid-cols-subgrid items-center gap-y-1.5 border-t-[3px] border-double border-rule px-3 py-2.5 font-medium"
					>
						<span>Average</span>
						<span class="@lg/months:text-right">
							{formatHours(average.hours)}
							<span class="font-normal text-muted-foreground">
								of {formatHours(average.expected)} h
							</span>
						</span>
						<span class={BAR_PLACE} aria-hidden="true">
							{@render bar({
								expected: average.expected,
								hours: (clientId) => average.clients[clientId] ?? 0
							})}
						</span>
						<span
							class="col-start-3 row-start-1 text-right @lg/months:col-start-4 @lg/months:min-w-20"
						>
							{average.pay ? formatMoney(average.pay.net, average.pay.currency) : ''}
						</span>
					</li>
				{/if}
			</ul>
		</div>
	</Card.Content>
</Card.Root>
