<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { signInWithGoogle } from '#lib/auth-client.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import type { DriveSync } from '#lib/drive-sync.svelte.js';
	import { CloudAlert, CloudCheck, CloudOff } from '@lucide/svelte';

	let { sync }: { sync: DriveSync } = $props();

	const time = new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' });

	const busy = $derived(
		sync.state === 'checking' ? 'Checking Google Drive' : sync.state === 'syncing' ? 'Syncing' : ''
	);
	/**
	 * The sign-in ran out, whether a sync found so or the page opened to nobody signed in. Said in
	 * its own words, so it does not read as a log that was never saved to Drive.
	 */
	const expired = $derived(sync.expired && (sync.state === 'error' || sync.state === 'signed-out'));
</script>

<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
	<!--
		The icon keeps to the first line where the words take two, as an error's do in a narrow card.
	-->
	<p role="status" class="flex items-baseline gap-1.5 text-sm text-muted-foreground">
		{#if busy}
			<Spinner class="mt-0.5 size-4 shrink-0 self-start" /> {busy}
		{:else if sync.state === 'synced'}
			<CloudCheck
				size={16}
				class="mt-0.5 shrink-0 self-start text-status-paid"
				aria-hidden="true"
			/>
			Saved to Google Drive{#if sync.lastSynced}&nbsp;at {time.format(sync.lastSynced)}{/if}
		{:else if expired}
			<CloudAlert
				size={16}
				class="mt-0.5 shrink-0 self-start text-destructive"
				aria-hidden="true"
			/>
			<span class="text-destructive">Google sign-in expired</span>
		{:else if sync.state === 'error' || sync.state === 'other-account'}
			<CloudAlert
				size={16}
				class="mt-0.5 shrink-0 self-start text-destructive"
				aria-hidden="true"
			/>
			<span class="text-destructive">{sync.error}</span>
		{:else}
			<CloudOff size={16} class="mt-0.5 shrink-0 self-start" aria-hidden="true" /> Only in this browser
		{/if}
	</p>
	<!-- Outside the status, so the button is not read out with every change of it. -->
	{#if expired}
		<Button variant="outline" size="sm" onclick={() => signInWithGoogle(page.url.pathname)}>
			Sign in again
		</Button>
	{:else if sync.state === 'other-account'}
		<Button variant="outline" size="sm" href={resolve('/settings/connections')}>
			Choose what to keep
		</Button>
	{:else if sync.state === 'signed-out'}
		<!--
			The way back to Drive from where the log says it is not there, rather than through Settings.
			A quiet link, as a suggestion is, with a 40px hit area.
		-->
		<button
			type="button"
			class="relative rounded-sm text-sm text-muted-foreground underline underline-offset-4 outline-none after:absolute after:-inset-2 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
			onclick={() => signInWithGoogle(page.url.pathname)}
		>
			Sign in with Google
		</button>
	{/if}
</div>
