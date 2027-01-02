<script lang="ts" module>
	/**
	 * Rolls part of the stamp up by some rows to where it now is. It starts from wherever it has got
	 * to, as a second tap before the first roll ended made it jump.
	 */
	export function roll(node: HTMLElement | undefined, by: number) {
		if (!node || prefersReducedMotion.current) return;
		const from = new DOMMatrix(getComputedStyle(node).transform).m42 + by * node.offsetHeight;
		node.animate(
			{ transform: [`translateY(${from}px)`, 'none'] },
			{ duration: 250, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' }
		);
	}
</script>

<script lang="ts" generics="Value extends string">
	import { ToggleGroup } from 'bits-ui';
	import { tick } from 'svelte';
	import { prefersReducedMotion } from 'svelte/motion';

	let {
		label,
		options,
		value,
		onchange,
		onturn
	}: {
		/** What the band sets, for screen readers. */
		label: string;
		/** Up to three, as that is how many rows of the band show. */
		options: readonly { value: Value; label: string }[];
		value: Value;
		onchange: (value: Value) => void;
		/** Called before a tap changes the value, with how many rows up the band will turn. */
		onturn: (by: number) => void;
	} = $props();

	const id = $props.id();
	const index = $derived(options.findIndex((option) => option.value === value));
	/** Rows from one option down to another. Three go all the way round, so none is out of sight. */
	const rowsTo = (from: number, to: number) =>
		options.length < 3 ? to - from : ((to - from + 4) % 3) - 1;

	let band = $state<HTMLElement>();
	/** Only for a tap, as a choice made from the keyboard shows at once. */
	async function turn(by: number) {
		if (by === 0) return;
		onturn(by);
		await tick();
		// The band is three rows tall.
		roll(band, by / 3);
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
				const chosen = options.find((option) => option.value === next);
				if (chosen) onchange(chosen.value);
			}
		}
	>
		<span id="{id}-label" class="sr-only">{label}</span>
		<div class="grid h-full grid-rows-3" bind:this={band}>
			{#each options as option, at (option.value)}
				<ToggleGroup.Item
					value={option.value}
					onclick={() => turn(rowsTo(index, at))}
					style="grid-row: {rowsTo(index, at) + 2}"
					class="flex items-center rounded-sm px-2 whitespace-nowrap text-muted-foreground transition-colors duration-150 ease-[cubic-bezier(0.25,0.46,0.45,0.94)] [--focus-offset:-3px] hover:text-foreground data-[state=on]:text-foreground @3xs/stamp:px-3"
				>
					<span class="translate-y-0.5">{option.label}</span>
				</ToggleGroup.Item>
			{/each}
		</div>
	</ToggleGroup.Root>
{/if}
