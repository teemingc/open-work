<script lang="ts">
	import { resolve } from '$app/paths';
	import { moneyFormat } from '#lib/chart-format.js';
	import DetailPanel from '#lib/components/DetailPanel.svelte';
	import TakeHomeTable from '#lib/components/TakeHomeTable.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as InputGroup from '#lib/components/ui/input-group/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { formatDMY, formatMoney, toIsoDate } from '#lib/format.js';
	import {
		addMonths,
		deductionsIn,
		monthOf,
		rateOn,
		withRates,
		yearOf,
		type Client,
		type WorkLogData
	} from '#lib/worklog.js';
	import { ChevronRight, Minus, Plus } from '@lucide/svelte';
	import { raisePay, raiseTakeHome, yearlyHours } from './raise';
	import RaiseFigure from './RaiseFigure.svelte';
	import RaiseRunway from './RaiseRunway.svelte';
	import RateHistory from './RateHistory.svelte';

	let {
		client,
		color,
		data,
		onchange
	}: {
		client: Client;
		/** The client's colour, its own or the one of its place in the list. */
		color: string;
		data: WorkLogData;
		/** Called with a change to make to the client as stored right now. */
		onchange: (change: (client: Client) => Client) => void;
	} = $props();

	let open = $state(false);
	/**
	 * The rate being tried, to more places than the field shows: a raise typed as a share is kept
	 * whole, so the share reads back as it was typed. Nothing while the field is empty.
	 */
	let trying = $state<number | null>(null);
	/** The day the rate would start, if it is saved. */
	let from = $state('');
	/** The row of the history last saved, here or in the history, which points it out. */
	let saved = $state<string | undefined>();
	/** The change that applies today, if the starting rate no longer does. */
	const since = $derived((client.rates ?? []).findLast((change) => change.from <= today));

	const today = toIsoDate(new Date());
	const rate = $derived(rateOn(client, today));
	const round2 = (n: number) => Math.round(n * 100) / 100;
	/** The rate the figures use: what is tried to the cent, or the rate now while nothing valid is. */
	const newRate = $derived(trying !== null && trying >= 0 ? round2(trying) : rate);
	/** A rate under nothing, which the fields mark rather than the figures quietly ignoring it. */
	const invalid = $derived(trying !== null && trying < 0);
	/**
	 * Whether the rate is already what applies on the day it would start. Compared with that day's
	 * rate, not today's, so a rate already set for the day can be put back to today's.
	 */
	const unchanged = $derived(newRate === rateOn(client, from || today));

	const pace = $derived(yearlyHours({ data, clientId: client.id, today }));
	/** The currency earnings are shown in, when there is an exchange rate to it from the client's. */
	const exchange = $derived(
		data.exchange?.from === client.currency && data.exchange.to !== client.currency
			? data.exchange
			: undefined
	);
	/** Whether your pay is shown in the currency the client pays in, rather than yours. */
	let original = $state(false);
	const shownIn = $derived(
		exchange && !original
			? { currency: exchange.to, rate: exchange.rate }
			: { currency: client.currency, rate: 1 }
	);
	const payAt = (exchangeRate: number) =>
		raisePay({
			rate: rate * exchangeRate,
			newRate: newRate * exchangeRate,
			hours: pace?.hours ?? 0
		});
	const pay = $derived(payAt(shownIn.rate));
	const money = $derived(moneyFormat(shownIn.currency));
	/** Whole hours with a thousands separator: "1,004". */
	const hours = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
	const percent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 });
	/** Every client you work for, as tax is charged on the pay from all of them. */
	const paces = $derived(
		data.clients
			.filter((other) => !other.archived || other.id === client.id)
			.map((other) => ({
				client: other,
				hours: yearlyHours({ data, clientId: other.id, today })?.hours ?? 0
			}))
	);
	const year = $derived(yearOf(monthOf(from || today)));
	const deductions = $derived(deductionsIn({ deductions: data.deductions, year }));
	/** Whether the take-home is a whole year's, rather than its average month. */
	let wholeYear = $state(false);
	/** Your pay after deductions, in the currency your pay is shown in. */
	const takeHome = $derived.by(() => {
		const result = raiseTakeHome({ data, paces, clientId: client.id, newRate, today, year });
		if (!result) return undefined;
		// Worked out on the year, as tax is, and then averaged over its months.
		const scale =
			(exchange && shownIn.currency !== result.currency ? 1 / exchange.rate : 1) /
			(wholeYear ? 1 : 12);
		const shown = ({ gross, lines, net }: typeof result.now) => ({
			gross: gross * scale,
			lines: lines.map((line) => ({ ...line, amount: line.amount * scale })),
			net: net * scale
		});
		return { now: shown(result.now), then: shown(result.then) };
	});
	/** An amount already formatted without its sign, with the sign of the raise. */
	const signed = (text: string) => `${pay.increase < 0 ? '−' : '+'}${text}`;

	/** Whether there is a collective to show beside your pay. */
	const sideBySide = $derived(!!client.collective && !!pace);

	/** Steps what a field shows by one, as its arrows do. Neither goes under a rate of nothing. */
	const stepRate = (by: number) => (trying = Math.max(0, round2(trying ?? rate) + by));
	const stepShare = (by: number) => {
		const share = round2(((trying ?? rate) / rate - 1) * 100) + by;
		trying = Math.max(0, rate * (1 + share / 100));
	};

	function start() {
		trying = rate;
		// Rates mostly change with a month, so the next one is offered.
		from = `${addMonths(monthOf(today), 1)}-01`;
		open = true;
	}

	function save(event: SubmitEvent) {
		event.preventDefault();
		if (unchanged || invalid || !from) return;
		onchange((latest) =>
			withRates({
				client: latest,
				// A date holds one rate, so a rate saved on another change's date replaces it.
				rates: [
					...(latest.rates ?? []).filter((change) => change.from !== from),
					{ from, rate: newRate }
				]
			})
		);
		// The panel stays open, and the history under the form shows the rate it now holds.
		saved = from;
	}
</script>

<!-- iOS draws no arrows in a number field, so touch screens get buttons in their place. -->
{#snippet steps(name: string, step: (by: number) => void)}
	{#each [{ by: -1, label: `Lower the ${name}`, Icon: Minus }, { by: 1, label: `Increase the ${name}`, Icon: Plus }] as { by, label, Icon } (by)}
		<InputGroup.Button
			size="icon-sm"
			class="relative hidden touch-manipulation after:absolute after:-inset-1 pointer-coarse:inline-flex"
			aria-label={label}
			disabled={by < 0 && newRate === 0}
			onclick={() => step(by)}
		>
			<Icon />
		</InputGroup.Button>
	{/each}
{/snippet}

<!-- The link has a 40px hit area, as it is smaller than a button. -->
<p class="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
	{#if since}<span>Since {formatDMY(since.from)}</span>{/if}
	<button
		type="button"
		class="relative inline-flex items-center gap-0.5 rounded-sm font-medium text-foreground underline-offset-4 transition-[scale] duration-150 ease-[cubic-bezier(0.25,0.46,0.45,0.94)] outline-none after:absolute after:-inset-2 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 motion-safe:active:scale-[0.97]"
		onclick={start}
	>
		Rates <ChevronRight size={14} />
	</button>
</p>

<!-- The client as its card shows it: its logo, or else its colour. -->
{#snippet mark()}
	{#if client.logo}
		<img src={client.logo} alt="" class="size-9 shrink-0 rounded" />
	{:else}
		<span class="size-9 shrink-0 rounded" style:background-color={color}></span>
	{/if}
{/snippet}

<DetailPanel
	bind:open
	title="Rates"
	description={client.name}
	{mark}
	wide={sideBySide}
	onclose={() => (saved = undefined)}
>
	<!--
		One panel for a client's rates: a rate to try, what it does to your pay and to the collective,
		the form that saves it, and the rates saved so far. A list of one rate in a panel of its own
		left the panel empty.
	-->
	<!--
		With a collective to show, the side panel is wide and laid out in rows: the rate and the form
		to save it, then your pay beside the collective, then the chart across the panel, which takes
		whatever height the window has to spare, then the history. So a tall window is filled. In
		one column the collective comes before the form, and the history after it.
	-->
	<div
		class={[
			'grid gap-6',
			sideBySide &&
				'@xl/panel:flex-1 @xl/panel:grid-cols-2 @xl/panel:grid-rows-[auto_auto_1fr] @xl/panel:gap-x-8'
		]}
	>
		<!-- One above the other on a touch screen where half the width has no room for the buttons. -->
		<div
			class="grid grid-cols-2 gap-3 *:min-w-0 @xl/panel:col-start-1 @xl/panel:row-start-1 pointer-coarse:@max-md/panel:grid-cols-1 pointer-coarse:@xl/panel:grid-cols-1"
		>
			<div class="space-y-1.5">
				<Label for="{client.id}-raise-rate">New rate</Label>
				<InputGroup.Root>
					<InputGroup.Input
						id="{client.id}-raise-rate"
						type="number"
						inputmode="decimal"
						min="0"
						step="any"
						form="{client.id}-raise-form"
						aria-invalid={invalid}
						class="tabular-nums"
						bind:value={
							() => (trying === null ? null : round2(trying)), (value) => (trying = value)
						}
					/>
					<InputGroup.Addon align="inline-end">
						<InputGroup.Text>{client.currency}</InputGroup.Text>
						{@render steps('new rate', stepRate)}
					</InputGroup.Addon>
				</InputGroup.Root>
			</div>
			<!-- A rate of nothing has no share to raise it by. -->
			{#if rate > 0}
				<div class="space-y-1.5">
					<Label for="{client.id}-raise-share">Raise</Label>
					<!-- With `any` the arrows step by one, here and on the rate, and a raise typed as 2.5 still stands. -->
					<InputGroup.Root>
						<InputGroup.Input
							id="{client.id}-raise-share"
							type="number"
							inputmode="decimal"
							step="any"
							form="{client.id}-raise-form"
							aria-invalid={invalid}
							class="tabular-nums"
							bind:value={
								() => (trying === null ? null : round2((trying / rate - 1) * 100)),
								(value) => (trying = value === null ? null : rate * (1 + value / 100))
							}
						/>
						<InputGroup.Addon align="inline-end">
							<InputGroup.Text>%</InputGroup.Text>
							{@render steps('raise', stepShare)}
						</InputGroup.Addon>
					</InputGroup.Root>
				</div>
			{/if}
		</div>

		<section
			class="space-y-3 @xl/panel:col-start-1 @xl/panel:row-start-2"
			aria-labelledby="{client.id}-raise-pay"
		>
			<!-- As tall as the switch with or without one, so the boxes of both sections start level. -->
			<div class="flex min-h-7 items-center justify-between gap-3 pointer-coarse:min-h-10">
				<h3 id="{client.id}-raise-pay" class="font-medium">Your pay</h3>
				{#if exchange}
					<span id="{client.id}-raise-currency" class="sr-only">Show your pay in</span>
					<ToggleGroup.Root
						type="single"
						variant="outline"
						size="sm"
						aria-labelledby="{client.id}-raise-currency"
						bind:value={
							() => shownIn.currency,
							(currency) => currency && (original = currency === client.currency)
						}
					>
						<ToggleGroup.Item value={exchange.to}>{exchange.to}</ToggleGroup.Item>
						<ToggleGroup.Item value={client.currency}>{client.currency}</ToggleGroup.Item>
					</ToggleGroup.Root>
				{/if}
			</div>
			<div class="@container/pay">
				<!-- In one column where half of it is too narrow for a year's pay, like "MYR 511,034". -->
				<dl class="grid gap-px overflow-hidden rounded-lg border bg-border @xs/pay:grid-cols-2">
					<RaiseFigure
						lead
						good="up"
						label="An hour"
						value={formatMoney(newRate * shownIn.rate, shownIn.currency)}
						change="{signed(formatMoney(Math.abs(pay.increase), shownIn.currency))}{pay.change ===
						undefined
							? ''
							: ` (${signed(percent.format(Math.abs(pay.change)))})`}"
						direction={pay.increase}
						from={formatMoney(rate * shownIn.rate, shownIn.currency)}
					/>
					{#if pace}
						<RaiseFigure
							good="up"
							label="A month"
							value={money.format(pay.yearThen / 12)}
							change={signed(money.format(Math.abs(pay.monthly)))}
							direction={Math.round(pay.monthly)}
							from={money.format(pay.yearNow / 12)}
						/>
						<RaiseFigure
							good="up"
							label="A year"
							value={money.format(pay.yearThen)}
							change={signed(money.format(Math.abs(pay.yearThen - pay.yearNow)))}
							direction={Math.round(pay.yearThen - pay.yearNow)}
							from={money.format(pay.yearNow)}
						/>
					{/if}
				</dl>
			</div>
			<!-- What a month and a year are counted from, which the figures cannot say. -->
			<p class="text-sm text-muted-foreground tabular-nums">
				{#if !pace}
					Log four weeks of time for {client.name} to see a month and a year.
				{:else if pace.days < 365}
					About {hours.format(pace.hours)} h a year, from {pace.days} days logged
				{:else}
					{hours.format(pace.hours)} h a year
				{/if}
			</p>
		</section>

		{#if pace}
			<section
				class="min-w-0 space-y-3 @xl/panel:col-span-full @xl/panel:row-start-4"
				aria-labelledby="{client.id}-raise-take-home"
			>
				<div class="flex min-h-7 items-center justify-between gap-3 pointer-coarse:min-h-10">
					<h3 id="{client.id}-raise-take-home" class="font-medium">After deductions</h3>
					{#if deductions.length > 0 && takeHome}
						<span id="{client.id}-raise-period" class="sr-only">Show your take-home for</span>
						<ToggleGroup.Root
							type="single"
							variant="outline"
							size="sm"
							aria-labelledby="{client.id}-raise-period"
							bind:value={
								() => (wholeYear ? 'year' : 'month'),
								(period) => period && (wholeYear = period === 'year')
							}
						>
							<ToggleGroup.Item value="month">A month</ToggleGroup.Item>
							<ToggleGroup.Item value="year">A year</ToggleGroup.Item>
						</ToggleGroup.Root>
					{/if}
				</div>
				{#if deductions.length === 0}
					<a
						href={resolve('/settings/hours')}
						class="inline-block text-sm text-muted-foreground underline hover:text-foreground"
					>
						Add deductions like income tax
					</a>
				{:else if takeHome}
					<!-- Undoes the table's reach into a card's padding, so its rules line up with the history's. -->
					<div class="px-2 sm:px-3">
						<TakeHomeTable
							currency={shownIn.currency}
							soFar={takeHome.now}
							projected={takeHome.then}
							grossLabel={paces.filter(({ hours }) => hours > 0).length > 1
								? 'All clients'
								: 'Gross'}
							earnedLabel="Now"
							projectedLabel="New rate"
							change
						/>
					</div>
				{:else}
					<p class="text-sm text-muted-foreground">
						Your clients' pay needs an exchange rate to add up.
					</p>
				{/if}
			</section>
		{/if}

		{#if client.collective && pace}
			<RaiseRunway
				name={client.name}
				slug={client.collective}
				currency={client.currency}
				monthly={payAt(1).monthly}
				{from}
			/>
		{/if}

		<!--
			Beside the rate in the wide panel, the date and the button level with the fields. The rate's
			fields are outside it and name it as their form, so Enter in them saves too.
		-->
		<form
			id="{client.id}-raise-form"
			class={[
				'grid gap-3 border-t pt-4',
				sideBySide &&
					'@xl/panel:col-start-2 @xl/panel:row-start-1 @xl/panel:grid-cols-2 @xl/panel:items-end @xl/panel:border-t-0 @xl/panel:pt-0 @xl/panel:*:min-w-0 pointer-coarse:@xl/panel:grid-cols-1'
			]}
			onsubmit={save}
		>
			<div class="space-y-1.5">
				<Label for="{client.id}-raise-from">From</Label>
				<Input id="{client.id}-raise-from" type="date" required bind:value={from} />
			</div>
			<Button type="submit" class="w-full" disabled={unchanged || invalid || !from}>
				Save as the rate
			</Button>
		</form>

		<div class={[sideBySide && 'min-w-0 @xl/panel:col-span-full @xl/panel:row-start-5']}>
			<RateHistory {client} bind:saved {onchange} />
		</div>
	</div>
</DetailPanel>
