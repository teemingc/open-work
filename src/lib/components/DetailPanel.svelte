<script lang="ts">
	import * as Drawer from '#lib/components/ui/drawer/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import type { Snippet } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';

	let {
		open = $bindable(false),
		title,
		description,
		mark,
		wide: roomy = false,
		onclose,
		children
	}: {
		open?: boolean;
		title: string;
		/** What the title leaves out, like whose record it is. */
		description?: string;
		/** A logo or colour for whose record it is, drawn before the title. */
		mark?: Snippet;
		/** Room for two columns in the side panel, for a view with two things to compare. */
		wide?: boolean;
		onclose?: () => void;
		children: Snippet;
	} = $props();

	/** A side panel where there is room for one, and a drawer from the bottom on a phone. */
	const wide = new MediaQuery('min-width: 48rem');

	function changed(isOpen: boolean) {
		if (!isOpen) onclose?.();
	}
</script>

{#snippet body()}
	<!-- A container, so what is inside lays itself out by the panel's width rather than the window's. -->
	<div class="@container/panel flex min-h-0 flex-1 scroll-fade flex-col overflow-y-auto px-4 pb-4">
		{@render children()}
	</div>
{/snippet}

{#if wide.current}
	<Sheet.Root bind:open onOpenChange={changed}>
		<Sheet.Content
			side="right"
			class={[
				'w-full gap-0',
				// On the side's own variant, which the sheet sets its width with and a plain class loses to.
				roomy
					? 'data-[side=right]:w-full data-[side=right]:sm:max-w-3xl'
					: 'data-[side=right]:sm:max-w-md'
			]}
		>
			<Sheet.Header class={mark ? 'flex-row items-center gap-3' : undefined}>
				{@render mark?.()}
				<div class="flex min-w-0 flex-col gap-0.5">
					<Sheet.Title>{title}</Sheet.Title>
					{#if description}<Sheet.Description>{description}</Sheet.Description>{/if}
				</div>
			</Sheet.Header>
			{@render body()}
		</Sheet.Content>
	</Sheet.Root>
{:else}
	<Drawer.Root bind:open onOpenChange={changed}>
		<Drawer.Content class="data-[vaul-drawer-direction=bottom]:max-h-[97%]">
			<Drawer.Header
				class={mark ? 'flex-row items-center justify-center gap-3 text-left' : undefined}
			>
				{@render mark?.()}
				<div class="flex min-w-0 flex-col gap-0.5">
					<Drawer.Title>{title}</Drawer.Title>
					{#if description}<Drawer.Description>{description}</Drawer.Description>{/if}
				</div>
			</Drawer.Header>
			{@render body()}
		</Drawer.Content>
	</Drawer.Root>
{/if}
