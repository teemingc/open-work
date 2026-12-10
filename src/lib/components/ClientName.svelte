<script lang="ts">
	import type { Client } from '#lib/worklog.js';
	import type { HTMLAttributes } from 'svelte/elements';

	let {
		client,
		color,
		...rest
	}: HTMLAttributes<HTMLSpanElement> & {
		client: Pick<Client, 'name' | 'logo'>;
		/** The client's colour, shown as a mark before the name of a client with no logo. */
		color?: string;
	} = $props();
</script>

<!--
	Sized in em, so the logo matches the name's text wherever it is shown. A logo stands for the client
	on its own, so the colour is only the mark of a client without one, never shown beside a logo.
-->
<span {...rest} class={['inline-flex max-w-full min-w-0 items-center gap-[0.4em]', rest.class]}>
	{#if client.logo}
		<img src={client.logo} alt="" class="size-[1.15em] shrink-0 rounded-[0.2em]" />
	{:else if color}
		<span
			class="mx-[0.2em] size-[0.75em] shrink-0 rounded-[0.15em] bg-(--client)"
			style:--client={color}
			aria-hidden="true"
		></span>
	{/if}
	<span class="min-w-0 wrap-break-word">{client.name}</span>
</span>
