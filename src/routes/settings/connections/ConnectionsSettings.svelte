<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { accountErrorMessage } from '#lib/account-error.js';
	import SettingsForm from '#lib/components/SettingsForm.svelte';
	import SettingsSection from '#lib/components/SettingsSection.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { GitHubError, verifyGitHubToken } from '#lib/github.js';
	import { oauthErrorMessage } from '#lib/oauth-error.js';
	import { getMe } from '#lib/opencollective.remote.js';
	import { disconnect, saveSettings } from '#lib/settings.remote.js';
	import type { Settings } from '#lib/settings.js';
	import type { WorkLogStore } from '#lib/worklog-store.svelte.js';
	import { Check, CircleAlert, CircleCheck } from '@lucide/svelte';
	import { onMount, untrack } from 'svelte';
	import ChipInput from './ChipInput.svelte';
	import GoogleDrive from './GoogleDrive.svelte';

	let { data }: { data: { settings: Settings; store: WorkLogStore } } = $props();

	// Open Collective connection, kept in a server cookie by the OAuth flow. Read without `await`,
	// so the page never waits on Open Collective, which can take half a minute to answer.
	const meQuery = getMe();
	const me = $derived(meQuery.current);
	const connectError = $derived(oauthErrorMessage(page.url.searchParams.get('oc_error')));

	const fields = saveSettings.fields;
	const values = $derived(fields.value());
	const repositories = $state(untrack(() => [...data.settings.repositories]));

	// The chips are a copy, so they follow settings synced from another device by hand.
	onMount(() =>
		data.store.onReplace(() => {
			repositories.splice(0, repositories.length, ...data.store.settings.repositories);
		})
	);

	let verifying = $state(false);
	let githubMessage = $state<{ ok: boolean; text: string } | undefined>();

	async function verifyGitHub(save: () => Promise<void>) {
		const token = values.githubToken?.trim();
		if (!token) return;
		verifying = true;
		githubMessage = undefined;
		try {
			const { login } = await verifyGitHubToken(token);
			if (!values.githubUsername?.trim()) {
				fields.githubUsername.set(login);
				void save();
			}
			githubMessage = { ok: true, text: `Token works for ${login}.` };
		} catch (error) {
			const text = error instanceof GitHubError ? error.message : 'Could not reach GitHub.';
			githubMessage = { ok: false, text };
		} finally {
			verifying = false;
		}
	}
</script>

<!-- Lives outside the settings form, which its button below submits through `form`. -->
<form {...disconnect} id="disconnect-form"></form>

<SettingsForm
	settings={data.settings}
	store={data.store}
	shown={['githubToken', 'githubUsername', 'organization', 'repositories']}
>
	{#snippet children({ save })}
		<SettingsSection
			title="Open Collective"
			description="Submit expenses and see the ones you sent."
		>
			<div class="space-y-1.5" id="oc-connection">
				<!--
					One box for every state, with room for a reason on two lines where it is narrow, so the
					sections below do not jump when Open Collective answers.
				-->
				<div
					class="flex min-h-18 flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg border bg-card px-3 py-2 @lg/settings:min-h-0"
					aria-busy={me === undefined && !meQuery.error}
				>
					{#if meQuery.error}
						<div class="flex min-w-40 flex-1 items-center gap-2.5" role="alert">
							<CircleAlert size={18} class="shrink-0 text-destructive" />
							<div class="min-w-0">
								<p class="text-sm font-medium break-words">Could not load your account</p>
								<p class="text-xs break-words text-destructive">
									{accountErrorMessage(meQuery.error)}
								</p>
							</div>
						</div>
						<Button
							type="button"
							variant="outline"
							size="sm"
							class="relative"
							disabled={meQuery.loading}
							onclick={() => meQuery.refresh()}
						>
							<!-- Over the label, as a wider button would wrap under the text on a phone. -->
							{#if meQuery.loading}<Spinner class="absolute" />{/if}
							<span class={{ 'opacity-0': meQuery.loading }}>Try again</span>
						</Button>
					{:else if me === undefined}
						<p class="sr-only">Checking the Open Collective connection</p>
						<div class="flex min-w-40 flex-1 items-center gap-2.5">
							<Skeleton class="size-4.5 shrink-0 rounded-full" />
							<div class="flex h-9 min-w-0 flex-1 flex-col justify-around">
								<Skeleton class="h-3.5 w-32 max-w-full" />
								<Skeleton class="h-3 w-40 max-w-full" />
							</div>
						</div>
						<Skeleton class="h-8 w-24 pointer-coarse:h-10" />
					{:else if me}
						<div class="flex min-w-40 flex-1 items-center gap-2.5">
							<CircleCheck size={18} class="shrink-0 text-status-paid" />
							<div class="min-w-0">
								<p class="text-sm font-medium break-words">{me.name}</p>
								<p class="text-xs break-words text-muted-foreground">Connected as @{me.slug}</p>
							</div>
						</div>
						<Button
							type="submit"
							form="disconnect-form"
							variant="outline"
							size="sm"
							disabled={disconnect.pending > 0}
						>
							{#if disconnect.pending > 0}<Spinner />{/if}
							Disconnect
						</Button>
					{:else}
						<div class="flex min-w-40 flex-1 items-center gap-2.5">
							<CircleAlert size={18} class="shrink-0 text-attention" />
							<div class="min-w-0">
								<p class="text-sm font-medium break-words">Not connected</p>
								<p class="text-xs break-words text-muted-foreground">Needed to submit invoices</p>
							</div>
						</div>
						<Button
							href={resolve('/auth/connect')}
							data-sveltekit-reload
							variant="outline"
							size="sm"
						>
							Connect
						</Button>
					{/if}
				</div>
				{#if connectError}
					<p class="flex items-start gap-1.5 text-sm text-destructive" role="alert">
						<CircleAlert size={15} class="mt-0.5 shrink-0" />{connectError}
					</p>
				{/if}
			</div>
		</SettingsSection>

		<GoogleDrive store={data.store} />

		<SettingsSection
			title="GitHub"
			description="Optional. Fills the work log with your PRs and issues."
		>
			<div class="space-y-1.5">
				<Label for="github-token">Personal access token</Label>
				<!-- The button goes under the field when both do not fit, rather than squeezing it. -->
				<div class="flex flex-wrap gap-2">
					<Input
						id="github-token"
						{...fields.githubToken.as('password')}
						autocomplete="off"
						class="min-w-0 flex-1 basis-48"
					/>
					<Button
						type="button"
						variant="outline"
						onclick={() => verifyGitHub(save)}
						disabled={verifying || !values.githubToken?.trim()}
					>
						{#if verifying}<Spinner />{/if}
						Check token
					</Button>
				</div>
				<p class="text-xs text-muted-foreground">Without a token, only public activity is found.</p>
				{#if githubMessage}
					<p
						class="flex items-center gap-1.5 text-sm {githubMessage.ok
							? 'text-status-paid'
							: 'text-destructive'}"
						role="status"
					>
						{#if githubMessage.ok}<Check size={15} />{:else}<CircleAlert size={15} />{/if}
						{githubMessage.text}
					</p>
				{/if}
			</div>

			<div class="grid gap-5 @md/settings:grid-cols-2">
				<div class="space-y-1.5">
					<Label for="github-username">Username</Label>
					<Input id="github-username" {...fields.githubUsername.as('text')} />
				</div>
				<div class="space-y-1.5">
					<Label for="organization">Organisation</Label>
					<Input id="organization" {...fields.organization.as('text')} />
				</div>
			</div>

			<div class="space-y-1.5">
				<Label for="repositories">Repositories</Label>
				{#each repositories as repository, index (repository)}
					<input {...fields.repositories[index].as('hidden', repository)} />
				{/each}
				<ChipInput id="repositories" values={repositories} onchange={save} />
				<p class="text-xs text-muted-foreground">
					Press Enter after each name. Leave empty for all.
				</p>
			</div>
		</SettingsSection>
	{/snippet}
</SettingsForm>
