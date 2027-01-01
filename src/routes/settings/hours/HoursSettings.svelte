<script lang="ts">
	import SettingsSection from '#lib/components/SettingsSection.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import type { WorkLogStore } from '#lib/worklog-store.svelte.js';
	import type { Settings } from '#lib/settings.js';
	import { Plus } from '@lucide/svelte';
	import { untrack } from 'svelte';
	import DeductionsEditor from './DeductionsEditor.svelte';

	let { data }: { data: { settings: Settings; store: WorkLogStore } } = $props();

	// The same store for the page's whole life, so it is read once, not tracked.
	const store = untrack(() => data.store);

	/** The currency deductions are in: the one earnings are shown in. */
	const homeCurrency = $derived(
		store.data.exchange?.to ??
			store.data.clients.find((client) => !client.archived)?.currency ??
			data.settings.currency
	);
</script>

<SettingsSection
	title="Expected hours"
	description="How many hours you aim to work each working day."
>
	<div class="space-y-1.5">
		<Label for="hours-per-day">Hours per working day</Label>
		<Input
			id="hours-per-day"
			type="number"
			inputmode="decimal"
			min="0"
			max="24"
			step="0.5"
			class="w-32 tabular-nums"
			value={store.data.hoursPerDay}
			onchange={(event) => {
				const hoursPerDay = event.currentTarget.valueAsNumber;
				if (hoursPerDay >= 0 && hoursPerDay <= 24) {
					store.setSchedule({ hoursPerDay, exchange: $state.snapshot(store.data.exchange) });
				} else event.currentTarget.value = String(store.data.hoursPerDay);
			}}
		/>
	</div>
</SettingsSection>

<SettingsSection
	title="Deductions"
	description="Like income tax or a pension, to show what you take home."
>
	{#snippet action()}
		<Button
			variant="outline"
			size="sm"
			onclick={() =>
				store.addDeduction({ name: '', kind: 'percent', rate: undefined, base: 'gross' })}
		>
			<Plus /> Add a deduction
		</Button>
	{/snippet}
	<DeductionsEditor {store} currency={homeCurrency} />
</SettingsSection>
