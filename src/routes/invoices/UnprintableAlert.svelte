<script lang="ts">
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { TriangleAlert } from '@lucide/svelte';

	let {
		characters
	}: {
		/** What the invoice says that the PDF's font has no shape for. */
		characters: string[];
	} = $props();

	const list = $derived(
		new Intl.ListFormat('en', { type: 'conjunction' }).format(characters.slice(0, 10))
	);
</script>

{#if characters.length > 0}
	<Alert.Root variant="warning">
		<TriangleAlert />
		<Alert.Title>
			The PDF cannot print {list}{characters.length > 10 ? ' and more' : ''}.
		</Alert.Title>
	</Alert.Root>
{/if}
