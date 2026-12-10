<script lang="ts">
	import { Time } from '@internationalized/date';
	import { TimeField } from 'bits-ui';
	import type { Snippet } from 'svelte';

	let {
		value = $bindable(''),
		label,
		action
	}: {
		/** "22:30", or empty for none. */
		value?: string;
		label: string;
		/** A small control at the end of the field, inside it. */
		action?: Snippet;
	} = $props();

	// Follows `value`, and holds a time typed halfway until it is whole.
	let time = $derived.by(() => {
		const [hour, minute] = value.split(':').map(Number);
		return value ? new Time(hour, minute) : undefined;
	});

	function change(next: Time | undefined) {
		value = next
			? `${String(next.hour).padStart(2, '0')}:${String(next.minute).padStart(2, '0')}`
			: '';
	}
</script>

<!--
	Always a 12-hour clock with AM and PM, whatever the browser's language would show. At 16px on touch
	screens, so iOS Safari does not zoom in when a segment is tapped.
-->
<div class="space-y-1.5">
	<TimeField.Root
		bind:value={time}
		onValueChange={change}
		hourCycle={12}
		granularity="minute"
		locale="en-US"
	>
		<TimeField.Label class="block text-sm leading-none font-medium select-none">
			{label}
		</TimeField.Label>
		<TimeField.Input
			class="flex min-h-9 w-full flex-wrap items-center rounded-md border border-input bg-card px-3 text-sm tabular-nums transition-[color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 pointer-coarse:min-h-10 pointer-coarse:text-base"
		>
			{#snippet children({ segments })}
				{#each segments as { part, value }, index (index)}
					<TimeField.Segment
						{part}
						class={[
							'rounded-sm px-px outline-none focus:bg-accent focus:text-accent-foreground data-placeholder:text-muted-foreground',
							part === 'literal' && 'px-0 text-muted-foreground'
						]}
					>
						{value}
					</TimeField.Segment>
				{/each}
				{#if action}
					<!-- At the field's end, and on a line of its own when the time leaves it no room. -->
					<span class="-mr-2 ml-auto flex pl-1">{@render action()}</span>
				{/if}
			{/snippet}
		</TimeField.Input>
	</TimeField.Root>
</div>
