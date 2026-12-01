<script lang="ts">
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
	const expired = $derived(sync.state === 'error' && sync.expired);

	/**
	 * Whether the log is being saved to Drive, so the status goes between a few words and a line
	 * with a time in it as each change is saved.
	 */
	const saving = $derived(busy !== '' || sync.state === 'synced');
	/** The longest that line gets, with a time as wide as any. */
	const longest = `Saved to Google Drive at ${time.format(new Date(2000, 0, 1, 22, 0))}`;
</script>

<div class="flex flex-wrap items-center gap-x-3 gap-y-2">
	<!--
		While saving to Drive the status keeps the width of its longest line, the one with the time,
		drawn unseen under whatever it says. "Syncing" is short enough to sit beside a title that the saved line
		has to wrap under, so without the room kept, each save moved the status a row up and back down
		and everything under it with it.
	-->
	<p role="status" class="grid text-sm text-muted-foreground">
		<span class="col-start-1 row-start-1 flex items-center gap-1.5">
			{#if busy}
				<Spinner class="size-4" /> {busy}
			{:else if sync.state === 'synced'}
				<CloudCheck size={16} class="text-status-paid" aria-hidden="true" />
				Saved to Google Drive{#if sync.lastSynced}&nbsp;at {time.format(sync.lastSynced)}{/if}
			{:else if sync.state === 'error'}
				<CloudAlert size={16} class="shrink-0 text-destructive" aria-hidden="true" />
				<span class="text-destructive">{sync.error}</span>
			{:else}
				<CloudOff size={16} aria-hidden="true" /> Only in this browser
			{/if}
		</span>
		{#if saving}
			<span
				class="invisible col-start-1 row-start-1 flex h-0 items-center gap-1.5 overflow-hidden whitespace-nowrap"
				aria-hidden="true"
			>
				<CloudCheck size={16} />{longest}
			</span>
		{/if}
	</p>
	<!-- Outside the status, so the button is not read out with every change of it. -->
	{#if expired}
		<Button variant="outline" size="sm" onclick={() => signInWithGoogle(page.url.pathname)}>
			Sign in
		</Button>
	{/if}
</div>
