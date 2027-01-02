<script lang="ts">
	import { resolve } from '$app/paths';
	import DetailPanel from '#lib/components/DetailPanel.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as InputGroup from '#lib/components/ui/input-group/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { formatDMY, toIsoDate } from '#lib/format.js';
	import { addMonths, monthOf, yearOf } from '#lib/calendar.js';
	import { deductionsIn } from '#lib/take-home.js';
	import { rateOn, withRates, type Client, type WorkLogData } from '#lib/worklog.js';
	import { ChevronRight, Minus, Plus } from '@lucide/svelte';
	import PayBreakdown from './PayBreakdown.svelte';
	import { raiseTakeHome, yearlyHours } from './raise';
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
	/** Kept here, as unfolding a phone draws the panel anew. */
	let period = $state<'hour' | 'month' | 'year'>('month');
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
	const takeHome = $derived(
		pace && raiseTakeHome({ data, paces, clientId: client.id, newRate, today, year })
	);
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

<!-- iOS draws no arrows in a number field, so touch screens get buttons, and hide any arrows. -->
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
		to save it, then your pay beside the collective, whose chart reaches down to where your
		pay ends, then the history. In one column the collective comes before the form, and the history after it.
	-->
	<div class={['grid gap-6', sideBySide && '@xl/panel:grid-cols-2 @xl/panel:gap-x-8']}>
		<!--
			One above the other on a touch screen where half the width has no room for the buttons.

			What is at the right edge ends short of an installed iPhone Duo's clock, which hid the buttons
			there, as a Live Activity and the keyboard bring the two level. In one column that is the
			rate and your pay, and in two it is the form.
		-->
		<div
			class={[
				'mr-(--bar-inset-right) grid grid-cols-2 gap-3 *:min-w-0 pointer-coarse:@max-md/panel:grid-cols-1 pointer-coarse:@xl/panel:grid-cols-1 pointer-coarse:[&_input::-webkit-inner-spin-button]:appearance-none',
				sideBySide && '@xl/panel:col-start-1 @xl/panel:row-start-1 @xl/panel:mr-0'
			]}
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
			class={[
				'mr-(--bar-inset-right) space-y-3',
				sideBySide && '@xl/panel:col-start-1 @xl/panel:row-start-2 @xl/panel:mr-0'
			]}
			aria-labelledby="{client.id}-raise-pay"
		>
			<!-- As tall as the runway's heading, so the boxes of both sections start level. -->
			<div class="flex min-h-7 items-center pointer-coarse:min-h-10">
				<h3 id="{client.id}-raise-pay" class="font-medium">Your pay</h3>
			</div>
			{#if pace || exchange}
				<PayBreakdown
					id="{client.id}-pay"
					form="{client.id}-raise-form"
					name={client.name}
					currency={client.currency}
					{exchange}
					{rate}
					{newRate}
					{invalid}
					hours={pace?.hours}
					takeHome={deductions.length > 0 ? takeHome : undefined}
					bind:period
					ontry={(tried) => (trying = tried)}
				/>
			{/if}
			{#if pace && deductions.length === 0}
				<a
					href={resolve('/settings/hours')}
					class="inline-block text-sm text-muted-foreground underline hover:text-foreground"
				>
					Add deductions like income tax
				</a>
			{:else if pace && !takeHome}
				<p class="text-sm text-muted-foreground">
					Your clients' pay needs an exchange rate to take deductions from it.
				</p>
			{/if}
			{#if !pace}
				<p class="text-sm text-muted-foreground">
					Log four weeks of time for {client.name} to see a month and a year.
				</p>
			{/if}
		</section>

		{#if client.collective && pace}
			<RaiseRunway
				name={client.name}
				slug={client.collective}
				currency={client.currency}
				monthly={((newRate - rate) * pace.hours) / 12}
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
					'@xl/panel:col-start-2 @xl/panel:row-start-1 @xl/panel:mr-(--bar-inset-right) @xl/panel:grid-cols-2 @xl/panel:content-between @xl/panel:items-end @xl/panel:border-t-0 @xl/panel:pt-0 @xl/panel:*:min-w-0 pointer-coarse:@xl/panel:grid-cols-1'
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

		<div class={[sideBySide && 'min-w-0 @xl/panel:col-span-full @xl/panel:row-start-3']}>
			<RateHistory {client} bind:saved {onchange} />
		</div>
	</div>
</DetailPanel>
