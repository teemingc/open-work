<script lang="ts">
	import { resolve } from '$app/paths';
	import { signInWithGoogle, signOutOfGoogle } from '#lib/auth-client.js';
	import SettingsSection from '#lib/components/SettingsSection.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { downloadBackup } from '#lib/download-backup.svelte.js';
	import { driveSync } from '#lib/drive-sync.svelte.js';
	import { hasSession } from '#lib/session.remote.js';
	import type { WorkLogStore } from '#lib/worklog-store.svelte.js';
	import { Cloud, CloudAlert, CloudCheck, Download, RefreshCw } from '@lucide/svelte';
	import { untrack } from 'svelte';

	let { store: storeProp }: { store: WorkLogStore } = $props();

	// The same store for the page's whole life, so it is read once, not tracked.
	const store = untrack(() => storeProp);
	const sync = driveSync(store);

	const syncTime = new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' });
	const syncBusy = $derived(
		sync.state === 'checking' ? 'Checking Google Drive' : sync.state === 'syncing' ? 'Syncing' : ''
	);
	const failed = $derived(sync.state === 'error' || sync.state === 'other-account');
</script>

<SettingsSection
	title="Google Drive"
	description="Syncs your work log and settings through Google Drive."
>
	{#if sync.state === 'unavailable'}
		<p class="text-sm text-muted-foreground">
			Google sign-in is not set up on this server, so the work log stays in this browser.
		</p>
	{:else if sync.account}
		<!--
			The account as one record, like the Open Collective account: who is signed in, whether the
			log is saved there, and one button to leave. Syncing happens by itself after each change,
			so syncing by hand is an icon beside it rather than a second button.
		-->
		<div
			class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg border bg-card px-3 py-2"
		>
			<!-- Wide enough that on a phone the buttons go under the address rather than squeeze it. -->
			<div class="flex min-w-56 flex-1 items-center gap-2.5">
				{#if syncBusy}
					<Spinner class="size-4.5 shrink-0" />
				{:else if failed}
					<CloudAlert size={18} class="shrink-0 text-destructive" aria-hidden="true" />
				{:else}
					<CloudCheck size={18} class="shrink-0 text-status-paid" aria-hidden="true" />
				{/if}
				<div class="min-w-0">
					<p class="text-sm font-medium break-words">{sync.account.email}</p>
					<p
						role="status"
						class={['text-xs break-words', failed ? 'text-destructive' : 'text-muted-foreground']}
					>
						{#if syncBusy}
							{syncBusy}
						{:else if failed}
							{sync.error}
						{:else}
							Saved{#if sync.lastSynced}&nbsp;at {syncTime.format(sync.lastSynced)}{/if}
						{/if}
					</p>
				</div>
			</div>
			<div class="ml-auto flex items-center gap-1">
				{#if sync.state === 'error' && sync.expired}
					<Button
						variant="outline"
						size="sm"
						onclick={() => signInWithGoogle(resolve('/settings/connections'))}
					>
						Sign in again
					</Button>
				{:else}
					<Button
						variant="ghost"
						size="icon-sm"
						disabled={!!syncBusy}
						onclick={() => sync.syncNow()}
					>
						<RefreshCw /><span class="sr-only">Sync now</span>
					</Button>
				{/if}
				<Button
					variant="outline"
					size="sm"
					onclick={async () => {
						await signOutOfGoogle();
						sync.stop();
						await hasSession().refresh();
					}}
				>
					Disconnect
				</Button>
			</div>
		</div>
		{#if sync.state === 'other-account'}
			<div class="grid gap-2 @md/settings:flex @md/settings:flex-wrap">
				<Button
					variant="outline"
					onclick={() => downloadBackup({ store, parts: { workLog: true, settings: true } })}
				>
					<Download /> Download a backup
				</Button>
				<Button variant="destructive" onclick={() => sync.replaceLog()}>
					Use this account's work log
				</Button>
			</div>
		{/if}
		<div class="mt-4 flex items-start gap-2">
			<Checkbox
				id="month-file"
				class="mt-0.5"
				checked={store.settings.monthFile}
				onCheckedChange={(monthFile) => store.setSettings({ ...store.settings, monthFile })}
			/>
			<div class="space-y-1">
				<Label for="month-file" class="leading-5 font-normal">
					Keep a summary of this month in My Drive
				</Label>
				<p class="text-xs text-muted-foreground">
					For apps you connect to your Drive, such as a phone widget.
				</p>
			</div>
		</div>
		{#if store.settings.monthFile && sync.monthFileError}
			<div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
				<p class="flex items-start gap-1.5 text-sm text-destructive" role="alert">
					<CloudAlert size={16} class="mt-0.5 shrink-0" aria-hidden="true" />{sync.monthFileError}
				</p>
				{#if sync.monthFileNeedsSignIn}
					<Button
						variant="outline"
						size="sm"
						onclick={() => signInWithGoogle(resolve('/settings/connections'))}
					>
						Sign in again
					</Button>
				{/if}
			</div>
		{/if}
	{:else}
		{#if sync.state === 'error'}
			<p class="flex items-start gap-1.5 text-sm text-destructive" role="alert">
				<CloudAlert size={16} class="mt-0.5 shrink-0" aria-hidden="true" />{sync.error}
			</p>
		{/if}
		<div>
			<Button
				variant="outline"
				class="w-full @md/settings:w-auto"
				onclick={() => signInWithGoogle(resolve('/settings/connections'))}
			>
				<Cloud /> Sign in with Google
			</Button>
		</div>
	{/if}
</SettingsSection>
