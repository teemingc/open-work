<script lang="ts">
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import SettingsSection from '#lib/components/SettingsSection.svelte';
	import { downloadJson } from '#lib/download.js';
	import { driveSync } from '#lib/drive-sync.svelte.js';
	import { forgetThisBrowser } from '#lib/forget-browser.js';
	import { clearAllData } from '#lib/settings.remote.js';
	import { exportSettingsBackup, parseBackup, type Settings } from '#lib/settings.js';
	import {
		validateWorkLog,
		WorkLogParseError,
		type WorkLogStore
	} from '#lib/worklog-store.svelte.js';
	import type { WorkLogData } from '#lib/worklog.js';
	import {
		Check,
		CircleAlert,
		Cloud,
		CloudAlert,
		CloudCheck,
		Download,
		RefreshCw,
		Upload
	} from '@lucide/svelte';
	import { untrack } from 'svelte';
	import { signInWithGoogle, signOutOfGoogle } from '#lib/auth-client.js';
	import SignOut from './SignOut.svelte';

	let { store: storeProp }: { store: WorkLogStore } = $props();

	// The same store for the page's whole life, so it is read once, not tracked.
	const store = untrack(() => storeProp);
	const sync = driveSync(store);

	/** Which parts the next download holds. */
	const exportParts = $state({ workLog: true, settings: true });

	function downloadBackup() {
		const date = new Date().toISOString().slice(0, 10);
		if (!exportParts.workLog) {
			downloadJson({
				text: exportSettingsBackup(store.settings),
				name: `open-work-settings-${date}.json`
			});
			return;
		}
		const data = $state.snapshot(store.data);
		if (!exportParts.settings) {
			delete data.settings;
			delete data.settingsUpdatedAt;
		}
		downloadJson({
			text: JSON.stringify(data, null, '\t'),
			name: `open-work-${exportParts.settings ? 'backup' : 'work-log'}-${date}.json`
		});
	}

	/** The backup picked and what it holds, waiting for you to choose what replaces what is here. */
	let pendingBackup = $state<
		{ name: string; settings?: Settings; workLog?: WorkLogData } | undefined
	>();
	const restoreParts = $state({ workLog: false, settings: false });
	let backupMessage = $state<{ tone: 'ok' | 'error'; text: string } | undefined>();

	/** A work log backup, which may hold settings, or a settings-only backup from before they joined it. */
	function readBackup(text: string): { settings?: Settings; workLog?: WorkLogData } {
		let raw: unknown;
		try {
			raw = JSON.parse(text);
		} catch {
			throw new WorkLogParseError('That file is not JSON.');
		}
		try {
			const workLog = validateWorkLog(raw);
			return { workLog, settings: workLog.settings };
		} catch (error) {
			try {
				// These backups left the GitHub token out, so the one you have is kept.
				return { settings: { ...parseBackup(text), githubToken: store.settings.githubToken } };
			} catch {
				throw error;
			}
		}
	}

	async function pickBackup(event: Event & { currentTarget: HTMLInputElement }) {
		const input = event.currentTarget;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		backupMessage = undefined;
		let backup: ReturnType<typeof readBackup>;
		try {
			backup = readBackup(await file.text());
		} catch (error) {
			const text =
				error instanceof WorkLogParseError ? error.message : 'That file is not a backup.';
			backupMessage = { tone: 'error', text };
			return;
		}
		restoreParts.workLog = backup.workLog !== undefined;
		restoreParts.settings = backup.settings !== undefined;
		pendingBackup = { name: file.name, ...backup };
	}

	const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

	function workLogSummary(data: WorkLogData) {
		return [
			count(data.entries.length, 'entry', 'entries'),
			count(data.clients.length, 'client', 'clients'),
			count(data.invoices.length, 'invoice', 'invoices')
		].join(', ');
	}

	function settingsSummary(settings: Settings) {
		const parts = [
			settings.collectiveSlug && `collective ${settings.collectiveSlug}`,
			settings.payoutMethodLabel && `paid to ${settings.payoutMethodLabel}`,
			settings.githubUsername && `GitHub ${settings.githubUsername}`
		].filter(Boolean);
		return parts.length ? parts.join(', ') : 'Nothing set';
	}

	function restoreBackup({ settings, workLog }: { settings?: Settings; workLog?: WorkLogData }) {
		pendingBackup = undefined;
		const restored: string[] = [];
		if (workLog && restoreParts.workLog) {
			// Without settings, the backup keeps the ones you have.
			store.restore(
				restoreParts.settings
					? workLog
					: { ...workLog, settings: undefined, settingsUpdatedAt: undefined }
			);
			restored.push('the work log');
		} else if (settings && restoreParts.settings) {
			store.setSettings(settings);
		}
		if (settings && restoreParts.settings) restored.push('your settings');
		backupMessage = { tone: 'ok', text: `Restored ${restored.join(' and ')}.` };
	}

	let clearDialogOpen = $state(false);
	let clearError = $state<string>();
	let deleteDrive = $state(false);

	const clearEnhanced = clearAllData.enhance(async ({ submit }) => {
		clearError = undefined;
		const deletingDrive = sync.account !== null && deleteDrive;
		if (deletingDrive) await sync.pause();
		try {
			await submit();
		} catch (error) {
			// Nothing was deleted or signed out, so it is safe to try again.
			if (deletingDrive) sync.resume();
			clearError =
				(error as { body?: { message?: string } }).body?.message ??
				'Could not delete the copy in your Google Drive.';
			return;
		}
		try {
			await forgetThisBrowser();
		} catch {
			clearError = 'Could not delete the work log in this browser. Clear this site’s data instead.';
			return;
		}
		clearDialogOpen = false;
	});

	const syncTime = new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' });
	const syncBusy = $derived(
		sync.state === 'checking' ? 'Checking Google Drive' : sync.state === 'syncing' ? 'Syncing' : ''
	);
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
				{:else if sync.state === 'error'}
					<CloudAlert size={18} class="shrink-0 text-destructive" aria-hidden="true" />
				{:else}
					<CloudCheck size={18} class="shrink-0 text-status-paid" aria-hidden="true" />
				{/if}
				<div class="min-w-0">
					<p class="text-sm font-medium break-words">{sync.account.email}</p>
					<p
						role="status"
						class={[
							'text-xs break-words',
							sync.state === 'error' ? 'text-destructive' : 'text-muted-foreground'
						]}
					>
						{#if syncBusy}
							{syncBusy}
						{:else if sync.state === 'error'}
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
						onclick={() => signInWithGoogle(resolve('/settings/data'))}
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
					}}
				>
					Disconnect
				</Button>
			</div>
		</div>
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
						onclick={() => signInWithGoogle(resolve('/settings/data'))}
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
				onclick={() => signInWithGoogle(resolve('/settings/data'))}
			>
				<Cloud /> Sign in with Google
			</Button>
		</div>
	{/if}
</SettingsSection>

{#snippet part({
	id,
	label,
	checked,
	disabled = false,
	detail,
	onchange
}: {
	id: string;
	label: string;
	checked: boolean;
	disabled?: boolean;
	detail?: string;
	onchange: (checked: boolean) => void;
})}
	<div class="flex items-start gap-2.5">
		<Checkbox {id} {checked} {disabled} onCheckedChange={onchange} class="mt-0.5" />
		<div class="grid gap-0.5">
			<Label for={id} class={['leading-5', disabled && 'text-muted-foreground']}>{label}</Label>
			{#if detail}<p class="text-xs text-muted-foreground">{detail}</p>{/if}
		</div>
	</div>
{/snippet}

<SettingsSection title="Backup" description="Back up or move your work log and settings.">
	<div class="flex flex-wrap gap-x-6 gap-y-2">
		{@render part({
			id: 'export-work-log',
			label: 'Work log',
			checked: exportParts.workLog,
			detail: workLogSummary(store.data),
			onchange: (checked) => (exportParts.workLog = checked)
		})}
		{@render part({
			id: 'export-settings',
			label: 'Settings',
			checked: exportParts.settings,
			onchange: (checked) => (exportParts.settings = checked)
		})}
	</div>
	<div class="grid gap-2 @md/settings:flex @md/settings:flex-wrap">
		<Button
			variant="outline"
			disabled={!exportParts.workLog && !exportParts.settings}
			onclick={downloadBackup}
		>
			<Download /> Download backup
		</Button>
		<Button
			id="restore-button"
			variant="outline"
			onclick={() => document.getElementById('restore-file')?.click()}
		>
			<Upload /> Restore a backup
		</Button>
		<input
			id="restore-file"
			type="file"
			accept=".json,application/json"
			class="sr-only"
			aria-labelledby="restore-button"
			tabindex="-1"
			onchange={pickBackup}
		/>
	</div>
	<Dialog.Root
		bind:open={() => pendingBackup !== undefined, (open) => !open && (pendingBackup = undefined)}
	>
		<Dialog.Content>
			<Dialog.Header>
				<Dialog.Title>Restore from {pendingBackup?.name}?</Dialog.Title>
				<Dialog.Description>What you tick replaces what is here.</Dialog.Description>
			</Dialog.Header>
			{#if pendingBackup}
				<div class="grid gap-3">
					{@render part({
						id: 'restore-work-log',
						label: 'Work log',
						checked: restoreParts.workLog,
						disabled: !pendingBackup.workLog,
						detail: pendingBackup.workLog
							? workLogSummary(pendingBackup.workLog)
							: 'Not in this file',
						onchange: (checked) => (restoreParts.workLog = checked)
					})}
					{@render part({
						id: 'restore-settings',
						label: 'Settings',
						checked: restoreParts.settings,
						disabled: !pendingBackup.settings,
						detail: pendingBackup.settings
							? settingsSummary(pendingBackup.settings)
							: 'Not in this file',
						onchange: (checked) => (restoreParts.settings = checked)
					})}
				</div>
			{/if}
			<Dialog.Footer>
				<Button variant="outline" onclick={() => (pendingBackup = undefined)}>Cancel</Button>
				<Button
					variant="destructive"
					disabled={!restoreParts.workLog && !restoreParts.settings}
					onclick={() => pendingBackup && restoreBackup(pendingBackup)}
				>
					Restore
				</Button>
			</Dialog.Footer>
		</Dialog.Content>
	</Dialog.Root>
	{#if backupMessage}
		<p
			role={backupMessage.tone === 'error' ? 'alert' : 'status'}
			class="flex items-start gap-1.5 text-sm {backupMessage.tone === 'error'
				? 'text-destructive'
				: 'text-status-paid'}"
		>
			{#if backupMessage.tone === 'error'}
				<CircleAlert size={15} class="mt-0.5 shrink-0" />
			{:else}
				<Check size={15} class="mt-0.5 shrink-0" />
			{/if}
			{backupMessage.text}
		</p>
	{/if}
</SettingsSection>

<SignOut />

<SettingsSection
	title="Delete all data"
	description={sync.account
		? 'Clears this browser, and your Google Drive copy if you choose.'
		: 'Clears this browser and signs you out.'}
>
	<div>
		<Button
			variant="destructive"
			class="w-full @md/settings:w-auto"
			onclick={() => (clearDialogOpen = true)}
		>
			Delete all data
		</Button>
	</div>
</SettingsSection>

<Dialog.Root bind:open={clearDialogOpen}>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>Delete all data?</Dialog.Title>
			<Dialog.Description>
				{#if sync.account && deleteDrive}
					Removes your work log and settings from this browser and Google Drive, and signs you out.
					Your Open Collective expenses stay.
				{:else}
					Removes your work log and settings from this browser, and signs you out. Your Google Drive
					copy and Open Collective expenses stay.
				{/if}
			</Dialog.Description>
		</Dialog.Header>
		{#if clearError}
			<p class="flex items-start gap-1.5 text-sm text-destructive" role="alert">
				<CircleAlert size={15} class="mt-0.5 shrink-0" />{clearError}
			</p>
		{/if}
		<form {...clearEnhanced} class="grid gap-4">
			{#if sync.account}
				<div class="flex items-start gap-2.5">
					<Checkbox
						id="delete-drive"
						name={clearAllData.fields.deleteDrive.as('checkbox').name}
						bind:checked={deleteDrive}
						class="mt-0.5"
					/>
					<Label for="delete-drive" class="leading-5">Also delete the copy in Google Drive</Label>
				</div>
			{/if}
			<Dialog.Footer>
				<Button type="button" variant="outline" onclick={() => (clearDialogOpen = false)}>
					Keep my data
				</Button>
				<Button type="submit" variant="destructive" disabled={clearAllData.pending > 0}>
					{#if clearAllData.pending > 0}<Spinner />{/if}
					Delete everything
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
