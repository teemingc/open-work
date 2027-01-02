<script lang="ts" generics="Value extends string">
	import { ToggleGroup } from 'bits-ui';
	import { prefersReducedMotion } from 'svelte/motion';

	let {
		label,
		options,
		value,
		onchange
	}: {
		/** What the band sets, for screen readers. */
		label: string;
		/** Up to three, as that is how many rows of the band show. */
		options: readonly { value: Value; label: string }[];
		value: Value;
		/** Called with the option chosen and how many rows up the band turns to bring it to the line. */
		onchange: (value: Value, by: number) => void;
	} = $props();

	const id = $props.id();
	const index = $derived(options.findIndex((option) => option.value === value));
	/** Rows from one option down to another. Three go all the way round, so none is out of sight. */
	const rowsTo = (from: number, to: number) =>
		options.length < 3 ? to - from : ((to - from + 4) % 3) - 1;

	let last: number | undefined;
	/** Turns the band to the option chosen, from where it was. */
	function turn(node: HTMLElement) {
		const by = rowsTo(last ?? index, index);
		last = index;
		if (by === 0 || prefersReducedMotion.current) return;
		const turning = node.animate(
			{ transform: [`translateY(${(by * 100) / 3}%)`, 'none'] },
			{ duration: 250, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' }
		);
		return () => turning.cancel();
	}
</script>

<!-- One word of a band stamp: its options run above and below the line, and the chosen one is on it. -->
{#if options.length === 1}
	<span class="row-start-2 flex translate-y-0.5 items-center px-2 @3xs/stamp:px-3">
		{options[0].label}
	</span>
{:else}
	<ToggleGroup.Root
		type="single"
		orientation="vertical"
		aria-labelledby="{id}-label"
		class="relative row-span-full"
		bind:value={
			() => value,
			(next) => {
				const to = options.findIndex((option) => option.value === next);
				if (to >= 0) onchange(options[to].value, rowsTo(index, to));
			}
		}
	>
		<span id="{id}-label" class="sr-only">{label}</span>
		<div class="grid h-full grid-rows-3" {@attach turn}>
			{#each options as option, at (option.value)}
				<ToggleGroup.Item
					value={option.value}
					style="grid-row: {rowsTo(index, at) + 2}"
					class="flex items-center rounded-sm px-2 whitespace-nowrap text-muted-foreground transition-colors duration-150 ease-[cubic-bezier(0.25,0.46,0.45,0.94)] [--focus-offset:-3px] hover:text-foreground data-[state=on]:text-foreground @3xs/stamp:px-3"
				>
					<span class="translate-y-0.5">{option.label}</span>
				</ToggleGroup.Item>
			{/each}
		</div>
	</ToggleGroup.Root>
{/if}
