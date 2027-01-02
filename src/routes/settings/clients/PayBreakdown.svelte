<script lang="ts">
	import { formatAmount } from '#lib/format.js';
	import type { RaiseTakeHome } from './raise';

	type Period = 'hour' | 'month' | 'year';

	let {
		id,
		form,
		name,
		currency,
		exchange,
		rate,
		newRate,
		invalid,
		hours,
		takeHome,
		period = $bindable(),
		ontry
	}: {
		id: string;
		/** The form the amounts belong to, so Enter in them saves the rate. */
		form: string;
		/** Who pays. */
		name: string;
		/** The currency the client pays in. */
		currency: string;
		/** To your currency from the client's, where the two differ. */
		exchange?: { to: string; rate: number };
		rate: number;
		newRate: number;
		/** Whether the rate being tried is one that cannot be. */
		invalid: boolean;
		/** The hours worked a year. Without them pay is only known by the hour. */
		hours?: number;
		/** What you keep of a year's pay, where there are deductions to take from it. */
		takeHome?: RaiseTakeHome;
		/** What the amounts are for. A month is the year's average one. */
		period: Period;
		/** Called with the hourly rate that pays an amount typed here. */
		ontry: (rate: number | null) => void;
	} = $props();

	const PERIODS: Record<Period, string> = { hour: 'Hour', month: 'Month', year: 'Year' };
	const shown = $derived<Period>(hours ? period : 'hour');
	/** The hours worked in the period. */
	const hoursIn = $derived(shown === 'hour' ? 1 : (hours ?? 0) / (shown === 'month' ? 12 : 1));

	const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
	const exchangeRate = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 5 });
	const places = $derived(shown === 'hour' ? 100 : 1);
	// Not −0, for a tax that takes nothing from pay this low.
	const round = (amount: number) => Math.round(amount * places) / places || 0;
	const format = (amount: number, code: string) =>
		shown === 'hour' ? formatAmount(amount, code) : whole.format(amount).replace('-', '−');

	/** An amount now and with the raise, rounded first so the change is between the two as shown. */
	const line = (now: number, then: number) => ({
		now: round(now),
		then: round(then),
		change: round(round(then) - round(now))
	});
	const signed = (change: number, code: string) =>
		`${change > 0 ? '+' : change < 0 ? '−' : ''}${format(Math.abs(change), code)}`;
	const pay = (perUnit: number) => line(rate * perUnit * hoursIn, newRate * perUnit * hoursIn);

	const home = $derived(exchange?.to ?? currency);
	/** From the year, as tax is worked out on it, to the period. */
	const scale = $derived(hoursIn / (hours || 1));
	const lines = $derived(
		takeHome?.now.lines.map(({ deduction, amount }, index) => ({
			deduction,
			...line(-amount * scale, -takeHome.then.lines[index].amount * scale)
		})) ?? []
	);
	const kept = $derived(takeHome && line(takeHome.now.net * scale, takeHome.then.net * scale));

	/** The amount being typed, which stays as typed until its field is left. */
	let typed = $state<{ code: string; text: string } | null>(null);

	function type(text: string, code: string, perUnit: number) {
		typed = { code, text };
		// Where the phone's keypad has a comma for the decimals, "400,50" read as 40,050.
		const plain = text.replace(/^([^,.]*),(\d{1,2})$/, '$1.$2').replace(/[,\s]/g, '');
		const amount = Number(plain || NaN);
		ontry(Number.isFinite(amount) ? amount / perUnit / hoursIn : null);
	}
</script>

{#snippet field(code: string, perUnit: number, size: string)}
	<!-- Letting go of the mouse would undo the selection in Safari, and typing then add to the old amount. -->
	<input
		id="{id}-{code}"
		{form}
		type="text"
		inputmode="decimal"
		autocomplete="off"
		aria-invalid={invalid}
		class={[
			'w-full min-w-0 border-b border-input bg-transparent text-right tabular-nums outline-none hover:border-foreground focus-visible:rounded-sm focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive pointer-coarse:min-h-10',
			size
		]}
		value={typed?.code === code ? typed.text : format(pay(perUnit).then, code)}
		onfocus={(event) => event.currentTarget.select()}
		onmouseup={(event) => event.preventDefault()}
		oninput={(event) => type(event.currentTarget.value, code, perUnit)}
		onblur={() => (typed = null)}
	/>
{/snippet}

<!-- As wide for no change as for most, or the amounts shift at the first press of a stepper. -->
{#snippet change(amount: number, code: string, end = false)}
	<td
		class={[
			'w-20 py-1.5 pr-3 pl-2 text-right whitespace-nowrap',
			end && amount > 0
				? 'font-medium text-status-paid'
				: end && amount < 0
					? 'font-medium text-destructive'
					: 'text-muted-foreground'
		]}
	>
		{signed(amount, code)}
	</td>
{/snippet}

<!--
	Your pay as a sum read downwards, as a transfer is broken down: what the client pays, what that is
	in your currency, what is taken from it, and what you keep. Either pay can be typed over, and the
	rate that pays it follows.
-->
<div class="@container overflow-hidden rounded-lg border bg-card text-sm">
	{#if hours}
		<div role="radiogroup" aria-labelledby="{id}-period" class="grid grid-cols-3 bg-secondary">
			<span id="{id}-period" class="sr-only">Period</span>
			{#each Object.entries(PERIODS) as [key, text] (key)}
				<!-- The chosen one runs into the sum under it, like the tab of a folder. -->
				<label
					class="relative flex h-9 cursor-pointer items-center justify-center border-r border-b font-medium text-muted-foreground last:border-r-0 has-checked:border-b-transparent has-checked:bg-card has-checked:text-foreground has-focus-visible:z-10 has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50 has-focus-visible:ring-inset pointer-coarse:h-10"
				>
					<input type="radio" name="{id}-period" class="sr-only" value={key} bind:group={period} />
					{text}
				</label>
			{/each}
		</div>
	{/if}

	<!-- Very large text leaves no room for three columns, so each amount goes under its name. -->
	<table
		class="w-full tabular-nums @max-[16rem]:[&_:is(td,th)]:w-full @max-[16rem]:[&_:is(tr,td,th)]:block @max-[16rem]:[&_td]:pt-0"
	>
		<thead class="sr-only">
			<tr>
				<th scope="col">Line</th>
				<th scope="col">New rate</th>
				<th scope="col">Change</th>
			</tr>
		</thead>
		<tbody>
			<tr class="align-baseline">
				<th scope="row" class="pt-3 pb-1.5 pl-3 text-left font-normal">
					<label for="{id}-{currency}">
						<span class="font-medium">{name} pays</span>
						<span class="block text-muted-foreground">
							from {format(pay(1).now, currency)}
							{currency}
						</span>
					</label>
				</th>
				<td class="w-24 pt-3 pb-1.5 pl-2">
					{@render field(currency, 1, 'font-display text-xl! font-medium')}
				</td>
				{@render change(pay(1).change, currency, true)}
			</tr>
			{#if exchange}
				<tr class="align-baseline">
					<th scope="row" class="py-1.5 pl-3 text-left font-normal">
						<label for="{id}-{exchange.to}">
							In {exchange.to} at {exchangeRate.format(exchange.rate)}
						</label>
					</th>
					<td class="py-1.5 pl-2">{@render field(exchange.to, exchange.rate, '')}</td>
					{@render change(pay(exchange.rate).change, exchange.to)}
				</tr>
			{/if}
			{#each lines as { deduction, then, change: by } (deduction.id)}
				<tr class="align-baseline text-muted-foreground">
					<th scope="row" class="py-1.5 pl-3 text-left font-normal">
						{deduction.name || 'Deduction'}
						{#if deduction.kind === 'percent'}{deduction.rate}%{/if}
					</th>
					<td class="py-1.5 pl-2 text-right">{format(then, home)}</td>
					{@render change(by, home)}
				</tr>
			{/each}
		</tbody>
		{#if kept}
			<tfoot class="border-t-3 border-double border-rule">
				<tr class="align-baseline">
					<th scope="row" class="py-3 pl-3 text-left font-normal">
						<span class="font-medium">You keep</span>
						<span class="block text-muted-foreground">from {format(kept.now, home)}</span>
					</th>
					<td
						class="py-3 pl-2 text-right font-display text-2xl leading-tight font-medium @xs:text-3xl"
					>
						{format(kept.then, home)}
					</td>
					{@render change(kept.change, home, true)}
				</tr>
			</tfoot>
		{/if}
	</table>
</div>
