<script lang="ts">
	import * as Card from '#lib/components/ui/card/index.js';
	import { cn } from '#lib/utils.js';
	import { ChevronRight } from '@lucide/svelte';
	import type { Snippet } from 'svelte';
	import type { MouseEventHandler } from 'svelte/elements';

	let {
		href,
		onclick,
		class: className,
		children
	}: {
		/** Already resolved, as the link may carry a query. */
		href: string;
		onclick?: MouseEventHandler<HTMLAnchorElement>;
		/** For the footer, such as when it shows. */
		class?: string;
		children: Snippet;
	} = $props();
</script>

<!--
	A card's one onward action, as its last row: design-system/patterns/card-footer-link.md. The link
	is the whole row, edge to edge and down to the card's bottom edge, and the whole row tints under
	the pointer, so what responds is what is pointed at. The row reaches the bottom of a card that
	pads its own, and its sides follow the card's padding unless `--footer-inset` says otherwise.
-->
<Card.Footer class={cn('-mb-(--card-padding) border-t p-0 [.border-t]:pt-0', className)}>
	<!-- eslint-disable svelte/no-navigation-without-resolve -- the caller resolves it -->
	<a
		{href}
		{onclick}
		class="flex min-h-14 flex-1 items-center justify-between gap-2 rounded-b-xl px-(--footer-inset,var(--card-padding)) text-sm font-medium hover:bg-muted/50"
	>
		{@render children()}
		<ChevronRight size={16} class="shrink-0 text-muted-foreground" aria-hidden="true" />
	</a>
	<!-- eslint-enable svelte/no-navigation-without-resolve -->
</Card.Footer>
