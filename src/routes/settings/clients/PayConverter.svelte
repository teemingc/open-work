<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { formatAmount } from '#lib/format.js';
	import { ArrowUpDown } from '@lucide/svelte';

	type Period = 'hour' | 'month' | 'year';

	let {
		id,
		form,
		currency,
		exchange,
		rate,
		newRate,
		invalid,
		hours,
		period = $bindable(),
		original = $bindable(),
		ontry
	}: {
		id: string;
		/** The form the amounts belong to, so Enter in them saves the rate. */
		form: string;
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
		period: Period;
		/** Whether the client's currency is on top, rather than yours. */
		original: boolean;
		/** Called with the hourly rate that pays an amount typed here. */
		ontry: (rate: number | null) => void;
	} = $props();

	const PERIODS: Record<Period, { name: string; label: string }> = {
		hour: { name: 'Hour', label: 'an hour' },
		month: { name: 'Month', label: 'a month' },
		year: { name: 'Year', label: 'a year' }
	};
	const shown = $derived<Period>(hours ? period : 'hour');

	const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
	const exchangeRate = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 5 });
	const format = (amount: number, period: Period, code: string) =>
		period === 'hour' ? formatAmount(amount, code) : whole.format(amount);

	/** The hours worked in a period. */
	const hoursIn = (period: Period) =>
		period === 'hour' ? 1 : (hours ?? 0) / (period === 'month' ? 12 : 1);

	/** Pay for a period now and with the raise, in a currency worth `perUnit` to the client's one. */
	function payFor(period: Period, perUnit: number) {
		const now = rate * perUnit * hoursIn(period);
		const then = newRate * perUnit * hoursIn(period);
		// Rounded first, as a raise rounded by itself can be one off from the two it is between.
		return period === 'hour' ? { now, then } : { now: Math.round(now), then: Math.round(then) };
	}

	const sides = $derived.by(() => {
		const client = { code: currency, perUnit: 1 };
		if (!exchange) return [client];
		const yours = { code: exchange.to, perUnit: exchange.rate };
		return original ? [client, yours] : [yours, client];
	});

	const tabs = $derived(
		(Object.keys(PERIODS) as Period[]).map((key) => {
			const { now, then } = payFor(key, sides[0].perUnit);
			const text = format(Math.abs(then - now), key, sides[0].code);
			const sign = then > now ? '+' : then < now ? '−' : '';
			return { key, change: sign + text, direction: then - now };
		})
	);

	/** The amount being typed, which stays as typed until its field is left. */
	let typed = $state<{ code: string; text: string } | null>(null);

	function type(text: string, { code, perUnit }: (typeof sides)[number]) {
		typed = { code, text };
		// Where the phone's keypad has a comma for the decimals, "400,50" read as 40,050.
		const plain = text.replace(/^([^,.]*),(\d{1,2})$/, '$1.$2').replace(/[,\s]/g, '');
		const amount = Number(plain || NaN);
		ontry(Number.isFinite(amount) ? amount / perUnit / hoursIn(shown) : null);
	}
</script>

<!--
	Your pay as a currency converter: a period on top, each with what the raise adds to it, and under
	it the amount in both currencies. Either can be typed over, and the rate that pays it follows.
	It ends short of an installed iPhone Duo's clock, as the keyboard lifts the amount level with it.
-->
<div class="mr-(--bar-inset-right) overflow-hidden rounded-lg border bg-card">
	{#if hours}
		<div
			role="radiogroup"
			aria-labelledby="{id}-period"
			class="grid grid-cols-3 border-b bg-secondary"
		>
			<span id="{id}-period" class="sr-only">Period</span>
			{#each tabs as { key, change, direction } (key)}
				<!-- The chosen one runs into the amounts under it, like the tab of a folder. -->
				<label
					class="relative -mb-px flex min-w-0 cursor-pointer flex-col border-r border-b px-3 py-2 text-sm last:border-r-0 has-checked:border-b-card has-checked:bg-card has-focus-visible:z-10 has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50 has-focus-visible:ring-inset"
				>
					<input type="radio" name="{id}-period" class="sr-only" value={key} bind:group={period} />
					<span class={['font-medium', key !== period && 'text-muted-foreground']}>
						{PERIODS[key].name}
					</span>
					<span
						class={[
							'wrap-anywhere tabular-nums',
							direction > 0
								? 'text-status-paid'
								: direction < 0
									? 'text-destructive'
									: 'text-muted-foreground'
						]}
					>
						{change}
					</span>
				</label>
			{/each}
		</div>
	{/if}

	{#snippet amount(side: (typeof sides)[number], lead: boolean)}
		{@const { now, then } = payFor(shown, side.perUnit)}
		{@const field = `${id}-${side.code}`}
		<!--
			The amount goes under its currency where large text leaves no room beside it. Letting go of the
			mouse would undo its selection in Safari, and typing then add to the old amount.
		-->
		<div class="flex flex-wrap items-center gap-x-3 px-3">
			<label for={field} class="text-sm">
				<span class="font-medium">{side.code}</span>
				<span class="sr-only">{PERIODS[shown].label}</span>
				{#if lead}
					<span class="block text-muted-foreground tabular-nums">
						from {format(now, shown, side.code)}
					</span>
				{/if}
			</label>
			<input
				id={field}
				{form}
				type="text"
				inputmode="decimal"
				autocomplete="off"
				aria-invalid={invalid}
				class={[
					'ml-auto w-40 min-w-0 border-b border-input bg-transparent text-right font-display leading-tight font-medium tabular-nums outline-none hover:border-foreground focus-visible:rounded-sm focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive',
					lead ? 'text-3xl!' : 'text-xl! pointer-coarse:min-h-10'
				]}
				value={typed?.code === side.code ? typed.text : format(then, shown, side.code)}
				onfocus={(event) => event.currentTarget.select()}
				onmouseup={(event) => event.preventDefault()}
				oninput={(event) => type(event.currentTarget.value, side)}
				onblur={() => (typed = null)}
			/>
		</div>
	{/snippet}

	<div class="py-2.5">
		{@render amount(sides[0], true)}
		{#if exchange}
			<div class="my-0.5 flex items-center gap-2 pr-3 pl-1 text-sm text-muted-foreground">
				<Button
					variant="ghost"
					size="icon-sm"
					class="[&_svg]:transition-transform [&_svg]:duration-200 [&_svg]:ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:[&_svg]:transition-none {original
						? '[&_svg]:rotate-180'
						: ''}"
					onclick={() => (original = !original)}
				>
					<ArrowUpDown />
					<span class="sr-only">Swap the currencies</span>
				</Button>
				<span class="tabular-nums">
					1 {currency} = {exchangeRate.format(exchange.rate)}
					{exchange.to}
				</span>
			</div>
			{@render amount(sides[1], false)}
		{/if}
	</div>
</div>
