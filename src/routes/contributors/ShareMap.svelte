<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import { fade } from 'svelte/transition';
	import { hierarchy } from 'd3-hierarchy';
	import { Treemap } from 'layerchart/hierarchy';
	import { Chart, Layer, Tooltip } from 'layerchart/html';
	import { moneyFormat } from '#lib/chart-format.js';

	interface Tile {
		slug: string;
		name: string;
		amount: number;
		children?: Tile[];
	}

	let {
		rows
	}: {
		/** Those ranked, in order of place, the first drawn darkest. */
		rows: Tile[];
	} = $props();

	const sum = $derived(rows.reduce((total, row) => total + row.amount, 0));
	const root = $derived(
		hierarchy<Tile>({ slug: '', name: '', amount: 0, children: rows }).sum((tile) =>
			tile.children ? 0 : tile.amount
		)
	);
	const place = $derived(new Map(rows.map((row, i) => [row.slug, i])));

	/** The chart's own state, which is never changed from here, so is not made deeply reactive. */
	let chart = $state.raw<ComponentProps<typeof Chart>['context']>();

	/**
	 * Whether the chart is being resized. Tiles then take their places at once: easing to each
	 * frame's size left them trailing the card as a window was dragged, with gaps between them.
	 */
	let resizing = $state(false);
	let settled: ReturnType<typeof setTimeout> | undefined;
	function resized() {
		resizing = true;
		clearTimeout(settled);
		settled = setTimeout(() => (resizing = false), 150);
	}

	/**
	 * The tile whose details the keyboard opened. Only those are put away when focus leaves: after a
	 * tap, a second hide beside the chart's own left the next tile tapped showing nothing.
	 */
	let focused: string | undefined;

	const money = moneyFormat('USD');
	const whole = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 0 });
	const tenths = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 });
	/** To a tenth under 1%, rather than the 0% it would round to. */
	const percent = (share: number) => (share < 0.01 ? tenths : whole).format(share);

	/**
	 * Open Collective's navy for the first place to its bright blue for the last, as a second cue to
	 * the order. No paler, so the one ink reads on every tile in both themes.
	 */
	function tint(slug: string): string {
		const t = (place.get(slug) ?? 0) / Math.max(1, rows.length - 1);
		return `color-mix(in oklab, var(--primary) ${100 - t * 100}%, var(--ring))`;
	}
</script>

<!-- A tap outside the tiles puts away the details a tap opened, which no pointer leaves. -->
<svelte:window
	onpointerdown={(event) => {
		if (!(event.target instanceof Element) || !event.target.closest('[data-tile]'))
			chart?.tooltip.hide();
	}}
/>

<Chart bind:context={chart} onResize={resized}>
	{#snippet children({ context })}
		<Layer role="list">
			<Treemap hierarchy={root} paddingInner={2}>
				{#snippet children({ nodes })}
					{#each nodes.filter((node) => node.depth === 1) as node (node.data.slug)}
						{const width = $derived(node.x1 - node.x0)}
						{const height = $derived(node.y1 - node.y0)}
						{const share = $derived(node.data.amount / sum)}
						<div
							role="listitem"
							data-tile
							class={[
								'tile absolute rounded-sm text-primary-foreground',
								// In and out, as the table's rows move when the ranking changes.
								!resizing &&
									'transition-[left,top,width,height] duration-250 ease-[cubic-bezier(0.645,0.045,0.355,1)] motion-reduce:transition-none',
								// A tile too small for a finger gets a 40px target around it. Only where there is a
								// touch screen: under a mouse it takes the hover from the edges of the tiles beside it.
								(width < 40 || height < 40) && 'any-pointer-coarse:z-10'
							]}
							style:left="{node.x0}px"
							style:top="{node.y0}px"
							style:width="{width}px"
							style:height="{height}px"
							style:background-color={tint(node.data.slug)}
							in:fade={{ duration: 150 }}
							out:fade={{ duration: 100 }}
						>
							<!--
								A button, so the keyboard reaches the details of a tile too small to show its name.
								A tap opens them again, as the chart puts them away when the finger lifts.
							-->
							<button
								type="button"
								class={[
									'absolute inset-0 flex flex-col justify-between overflow-hidden rounded-sm text-left outline-primary-foreground focus-visible:outline-2 focus-visible:-outline-offset-2',
									'p-1.5 @[8rem]:p-2',
									(width < 40 || height < 40) &&
										'any-pointer-coarse:overflow-visible any-pointer-coarse:after:absolute any-pointer-coarse:after:-inset-2'
								]}
								onpointermove={(event) => context.tooltip.show(event, node.data)}
								onpointerleave={(event) => {
									// The chart hides them itself when a finger lifts; twice would undo the tap.
									if (event.pointerType === 'mouse') context.tooltip.hide();
								}}
								onclick={(event) => context.tooltip.show(event, node.data)}
								onfocus={(event) => {
									// Only for the keyboard: a click shows them at the pointer.
									if (!event.currentTarget.matches(':focus-visible')) return;
									focused = node.data.slug;
									context.tooltip.show({
										point: { x: node.x0 + width / 2, y: node.y0 + height / 2 },
										data: node.data
									});
								}}
								onblur={() => {
									if (focused === node.data.slug) context.tooltip.hide();
									focused = undefined;
								}}
							>
								<span class="sr-only">{node.data.name}: {percent(share)}</span>
								<span
									aria-hidden="true"
									class="name text-xs leading-tight font-medium wrap-break-word @[8rem]:text-sm"
								>
									{node.data.name}
								</span>
								<span
									aria-hidden="true"
									class="share mt-auto font-display text-base leading-none @[8rem]:text-2xl"
								>
									{percent(share)}
								</span>
							</button>
						</div>
					{/each}
				{/snippet}
			</Treemap>
		</Layer>
		<!-- At the pointer, with no spring: one that eases after it trails a step behind. -->
		<Tooltip.Root variant="none" motion="none">
			{#snippet children({ data })}
				{const tile = $derived(data as Tile)}
				<div
					class="w-56 rounded-lg border border-border/50 bg-background p-3 text-sm text-foreground shadow-xl"
				>
					<p class="font-medium text-pretty">{tile.name}</p>
					<p class="mt-1 flex justify-between gap-2 text-muted-foreground">
						<span>{money.format(tile.amount)}</span>
						<span>{percent(tile.amount / sum)}</span>
					</p>
				</div>
			{/snippet}
		</Tooltip.Root>
	{/snippet}
</Chart>

<style>
	/*
	 * A tile shows what its own size has room for, measured in the text's size: at a larger text
	 * size a name's second line ran under the percentage of a tile that fitted both at the usual one.
	 */
	.tile {
		container-type: size;
	}
	.name,
	.share {
		display: none;
	}
	.name {
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 1;
		line-clamp: 1;
	}
	@container (min-width: 2.25rem) and (min-height: 1.75rem) {
		.share {
			display: block;
		}
	}
	@container (min-width: 5rem) and (min-height: 3.75rem) {
		.name {
			display: -webkit-box;
		}
	}
	@container (min-height: 5rem) {
		.name {
			-webkit-line-clamp: 2;
			line-clamp: 2;
		}
	}
</style>
