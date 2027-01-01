<script lang="ts">
	import SettingsSection from '#lib/components/SettingsSection.svelte';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import type { WorkLogStore } from '#lib/worklog-store.svelte.js';

	/** The "Show in" choice that turns the second currency off. */
	const NO_CURRENCY = 'none';

	let { store, currencies }: { store: WorkLogStore; currencies: string[] } = $props();
</script>

<SettingsSection title="Show earnings in another currency">
	<div class="grid grid-cols-2 gap-3 @md/settings:grid-cols-3">
		<div class="flex flex-col gap-1.5">
			<Label for="exchange-to">Show in</Label>
			<Select.Root
				type="single"
				value={store.data.exchange?.to ?? NO_CURRENCY}
				onValueChange={(to) => {
					const current = store.data.exchange;
					store.setSchedule({
						hoursPerDay: store.data.hoursPerDay,
						exchange:
							to === NO_CURRENCY
								? undefined
								: {
										from: current?.from ?? store.data.clients[0]?.currency ?? 'USD',
										rate: current?.rate ?? 1,
										to
									}
					});
				}}
			>
				<Select.Trigger id="exchange-to" class="mt-auto w-full">
					{#if store.data.exchange}
						{store.data.exchange.to}
					{:else}
						<span class="text-muted-foreground">None</span>
					{/if}
				</Select.Trigger>
				<Select.Content>
					<Select.Item value={NO_CURRENCY}>None</Select.Item>
					{#each currencies as code (code)}
						<Select.Item value={code}>{code}</Select.Item>
					{/each}
				</Select.Content>
			</Select.Root>
		</div>
		<div class="flex flex-col gap-1.5">
			<Label for="exchange-from">Converted from</Label>
			<Select.Root
				type="single"
				disabled={!store.data.exchange}
				value={store.data.exchange?.from ?? ''}
				onValueChange={(from) => {
					const exchange = store.data.exchange;
					if (exchange) {
						store.setSchedule({
							hoursPerDay: store.data.hoursPerDay,
							exchange: { ...exchange, from }
						});
					}
				}}
			>
				<Select.Trigger id="exchange-from" class="mt-auto w-full">
					{store.data.exchange?.from ?? '—'}
				</Select.Trigger>
				<Select.Content>
					{#each currencies as code (code)}
						<Select.Item value={code}>{code}</Select.Item>
					{/each}
				</Select.Content>
			</Select.Root>
		</div>
		<div class="col-span-2 flex flex-col gap-1.5 @md/settings:col-span-1">
			<Label for="exchange-rate">Rate</Label>
			<Input
				id="exchange-rate"
				type="number"
				inputmode="decimal"
				min="0"
				step="0.01"
				class="tabular-nums"
				disabled={!store.data.exchange}
				value={store.data.exchange?.rate ?? ''}
				onchange={(event) => {
					const rate = Number(event.currentTarget.value);
					const exchange = store.data.exchange;
					if (exchange && rate > 0) {
						store.setSchedule({
							hoursPerDay: store.data.hoursPerDay,
							exchange: { ...exchange, rate }
						});
					}
				}}
			/>
		</div>
	</div>
	<p class="text-xs text-muted-foreground">
		{#if store.data.exchange}
			1 {store.data.exchange.from} = {store.data.exchange.rate} {store.data.exchange.to}.
		{:else}
			Totals show in each client's currency only.
		{/if}
	</p>
</SettingsSection>
