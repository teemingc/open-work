<script lang="ts" module>
	import type { Component } from 'svelte';

	export interface ChartSettingOption {
		value: string;
		/** Beside the others on a button, under the setting's name. */
		label: string;
		/** On its own in a select, where it has to say which setting it is. The label if left out. */
		short?: string;
		/** Before the label, which a card without room for both leaves to screen readers. */
		icon?: Component;
		disabled?: boolean;
	}
</script>

<script lang="ts">
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';

	let {
		label,
		labelled = false,
		options,
		value,
		onchange
	}: {
		/** What is set, like "Range". */
		label: string;
		/** Shows the label above the buttons, rather than to screen readers alone. */
		labelled?: boolean;
		options: ChartSettingOption[];
		value: string;
		onchange: (value: string) => void;
	} = $props();

	const id = $props.id();
	const chosen = $derived(options.find((option) => option.value === value));

	// A toggle group sends an empty value when its pressed item is pressed again, which keeps it.
	const choose = (value: string) => value && onchange(value);
</script>

<!-- Buttons where the card it is in has room for them, and a select where it does not. -->
<div class="hidden flex-col gap-1.5 @[767px]/card:flex">
	<span id="{id}-label" class={labelled ? 'text-muted-foreground' : 'sr-only'}>{label}</span>
	<ToggleGroup.Root
		type="single"
		variant="outline"
		aria-labelledby="{id}-label"
		bind:value={() => value, choose}
	>
		{#each options as option (option.value)}
			<ToggleGroup.Item value={option.value} disabled={option.disabled}>
				{#if option.icon}
					<option.icon aria-hidden="true" />
					<span class="@max-[55rem]/card:sr-only">{option.label}</span>
				{:else}
					{option.label}
				{/if}
			</ToggleGroup.Item>
		{/each}
	</ToggleGroup.Root>
</div>
<div class="contents @[767px]/card:hidden">
	<Label for="{id}-select" class="sr-only">{label}</Label>
	<Select.Root type="single" bind:value={() => value, choose}>
		<Select.Trigger id="{id}-select">{chosen?.short ?? chosen?.label}</Select.Trigger>
		<Select.Content>
			{#each options as option (option.value)}
				<Select.Item
					value={option.value}
					label={option.short ?? option.label}
					disabled={option.disabled}
				/>
			{/each}
		</Select.Content>
	</Select.Root>
</div>
