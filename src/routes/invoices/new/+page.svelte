<script lang="ts">
	import { beforeNavigate, goto } from '$app/navigation';
	import type { Snapshot } from './$types';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import DateRangeInput from '#lib/components/DateRangeInput.svelte';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { formatDMY, formatHours, formatMoney, nextPeriod, periodFromTitle } from '#lib/format.js';
	import { addressLine, invoicingNotes } from '#lib/invoices.js';
	import {
		defaultClient,
		emptyInvoicing,
		invoiceFrequency,
		workLogText,
		type Client
	} from '#lib/worklog.js';
	import { ArrowLeft, RotateCcw, ChevronRight } from '@lucide/svelte';
	import { untrack } from 'svelte';
	import { Draft, type DraftData } from './draft.svelte';
	import InvoiceSheet from './InvoiceSheet.svelte';
	import SubmitPanel from './SubmitPanel.svelte';
	import WorkLogSection from './WorkLogSection.svelte';
	import AdjustmentsSection from './AdjustmentsSection.svelte';
	import EmailInvoicePanel from './EmailInvoicePanel.svelte';

	const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

	function initialPeriod({ clients, clientId }: { clients: Client[]; clientId?: string }): {
		startDate: string;
		endDate: string;
	} {
		const start = page.url.searchParams.get('start') ?? '';
		const end = page.url.searchParams.get('end') ?? '';
		if (ISO_DATE.test(start) && ISO_DATE.test(end) && start <= end) {
			return { startDate: start, endDate: end };
		}
		const client = clients.find((other) => other.id === clientId) ?? defaultClient(clients);
		return nextPeriod({ frequency: client && invoiceFrequency(client) });
	}

	let { data } = $props();

	const settings = $derived(data.settings);
	const me = $derived(data.me);
	// The client, rate and currency are chosen once, when the invoice starts.
	const fallback = untrack(() => ({
		rate: data.settings.hourlyRate,
		currency: data.settings.currency
	}));
	const store = untrack(() => data.store);
	const clientId = page.url.searchParams.get('client') ?? undefined;
	const invoiceId = page.url.searchParams.get('invoice');
	const draft = new Draft({
		store,
		...initialPeriod({ clients: store.data.clients, clientId }),
		clientId,
		invoice: invoiceId ? store.invoice(invoiceId) : undefined,
		fallback
	});
	const notes = $derived(
		workLogText({ entries: draft.entries, organization: settings.organization })
	);
	/** What invoices say about you, sent to Open Collective as well as on emailed ones. */
	const invoicing = $derived(store.data.invoicing ?? emptyInvoicing());
	const invoiceInfo = $derived(invoicingNotes({ invoicing, client: draft.client }) || undefined);
	const payee = $derived({
		address: addressLine(invoicing.address) || me?.address || undefined,
		country: invoicing.address.country.trim() || me?.country || undefined
	});

	/**
	 * Binds a number field to an override. While you type, the field keeps exactly what you
	 * typed, so a half-typed "0." is not replaced; leaving it empty goes back to the logged value.
	 */
	function overrideInput({
		shown,
		override
	}: {
		shown: () => number;
		override: (value: number | undefined) => void;
	}) {
		let typed = $state<number | null | undefined>();
		return {
			// Left empty rather than 0 until there is something to show.
			get: () => (typed !== undefined ? typed : shown() || null),
			set: (value: number | null) => {
				typed = value;
				if (value !== null) override(value);
			},
			blur: () => {
				if (typed === null) override(undefined);
				typed = undefined;
			}
		};
	}

	const hoursInput = overrideInput({
		// Two decimals of a third of an hour are enough to read; the exact minutes are billed.
		shown: () => Math.round(draft.hours * 100) / 100,
		override: (value) => (draft.hoursOverride = value)
	});
	const rateInput = overrideInput({
		shown: () => draft.rate,
		override: (value) => (draft.rateOverride = value)
	});

	let submitted = false;
	/** Set once you choose to leave, so the navigation that follows is let through. */
	let leaving = false;
	/** Where you were going when the page stopped to ask. */
	let leaveTo = $state<URL | undefined>();

	// Keeps the draft through a reload, or when you go back to it, within this tab.
	// The newer `snapshot()` helper from `$app/navigation` saves but never restores on
	// reload in SvelteKit 3.1 with `ssr = false`, so this uses the deprecated export.
	export const snapshot: Snapshot<DraftData> = {
		capture: () => draft.toJSON(),
		restore: (data) => draft.restore(data)
	};

	beforeNavigate(({ cancel, type, shallow, to }) => {
		if (shallow && type === 'goto') return;

		// Reloads and back/forward keep the draft through the snapshot.
		if (submitted || leaving || !draft.hasWork || type === 'leave' || type === 'popstate') return;
		// Asks in the page rather than with confirm(), which some browsers suppress.
		cancel();
		leaveTo = to?.url;
	});

	function leave() {
		if (!leaveTo) return;
		leaving = true;
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- the URL SvelteKit was navigating to
		goto(leaveTo);
	}

	function onSaved(savedInvoiceId: string) {
		submitted = true;
		goto(resolve('/invoices/[id]', { id: savedInvoiceId }), { replace: true });
	}

	function onSubmitted(expense: number | undefined) {
		submitted = true;
		if (expense !== undefined && !periodFromTitle(draft.title)) {
			store.rememberSubmitted({ expense, endDate: draft.endDate });
		}
		// Replace this entry so Back cannot bring the sent draft back for a second submit.
		goto(resolve('/invoices'), { replace: true });
	}
</script>

<svelte:head>
	<title>New invoice · Open Work</title>
	<meta property="og:title" content="New invoice · Open Work" />
	<meta name="description" content="Send an invoice to Open Collective along with your work log." />
	<meta
		property="og:description"
		content="Send an invoice to Open Collective along with your work log."
	/>
</svelte:head>

<div class="flex animate-in flex-col gap-4 duration-300 fade-in md:gap-6">
	<!-- The hit area reaches past the text, so the small link is still easy to tap. -->
	<a
		href={resolve('/invoices')}
		class="relative inline-flex items-center gap-1.5 self-start text-sm text-muted-foreground after:absolute after:-inset-x-2 after:-inset-y-2.5 hover:text-foreground"
	>
		<ArrowLeft size={15} /> Invoices
	</a>

	<h1>
		{formatDMY(draft.startDate)} – {formatDMY(draft.endDate)}
	</h1>

	<!--
		The action panel heads the side column, so it is in view beside the form without being sticky:
		with the preview under it the column is taller than a laptop's screen. In one column it comes
		straight after the form, before the preview.
	-->
	<div
		class="grid grid-cols-1 items-start gap-4 md:gap-6 @4xl/main:grid-cols-[minmax(0,1fr)_22rem] @6xl/main:grid-cols-[minmax(0,1fr)_25rem]"
	>
		<Card.Root class="gap-0 divide-y py-0">
			<section class="@container space-y-5 p-(--card-padding)" aria-labelledby="time-heading">
				<h2 id="time-heading" class="text-lg">Time</h2>

				<div class="grid gap-x-4 gap-y-5 @md:grid-cols-2">
					<div class="@md:col-span-2">
						<DateRangeInput
							label="Period"
							start={draft.startDate}
							end={draft.endDate}
							onchange={(range) => {
								draft.startDate = range.start;
								draft.endDate = range.end;
							}}
						/>
					</div>
					<div class="space-y-1.5">
						<div class="flex min-h-6 items-center justify-between">
							<Label for="hours">Hours worked</Label>
							{#if draft.hoursOverride !== undefined && draft.loggedHours > 0}
								<Button
									variant="ghost"
									size="sm"
									class="-my-1 -mr-2.5"
									onclick={() => (draft.hoursOverride = undefined)}
								>
									<RotateCcw />Use logged ({formatHours(draft.loggedHours)})
								</Button>
							{/if}
						</div>
						<Input
							id="hours"
							type="number"
							inputmode="decimal"
							min="0"
							step="0.5"
							class="tabular-nums"
							bind:value={hoursInput.get, hoursInput.set}
							onblur={hoursInput.blur}
						/>
					</div>
					<div class="space-y-1.5">
						<div class="flex min-h-6 items-center justify-between">
							<Label for="rate">Rate per hour ({draft.currency})</Label>
							{#if draft.rateOverride !== undefined && draft.client}
								<Button
									variant="ghost"
									size="sm"
									class="-my-1 -mr-2.5"
									onclick={() => (draft.rateOverride = undefined)}
								>
									<RotateCcw />Use logged rates
								</Button>
							{/if}
						</div>
						<Input
							id="rate"
							type="number"
							inputmode="decimal"
							min="0"
							step="0.01"
							class="tabular-nums"
							aria-describedby={draft.averagedRate ? 'rate-source' : undefined}
							bind:value={rateInput.get, rateInput.set}
							onblur={rateInput.blur}
						/>
						{#if draft.averagedRate}
							<p id="rate-source" class="text-sm text-muted-foreground">
								Averaged from your work log. Each entry bills at its own rate.
							</p>
						{/if}
					</div>
				</div>

				<div class="flex items-baseline justify-between border-t pt-4">
					<span class="text-sm text-muted-foreground">Total</span>
					<span class="text-xl font-semibold" aria-live="polite">
						{formatMoney(draft.cents / 100, draft.currency)}
					</span>
				</div>
			</section>

			{#if draft.byEmail}
				<AdjustmentsSection {draft} />
			{/if}

			<WorkLogSection {draft} {store} organization={settings.organization} />

			{#if !draft.byEmail}
				<section class="p-(--card-padding)">
					<details class="group">
						<summary
							class="flex min-h-10 w-fit cursor-pointer list-none items-center gap-1 text-lg font-semibold [&::-webkit-details-marker]:hidden"
						>
							<ChevronRight
								size={15}
								class="transition-transform group-open:rotate-90 motion-reduce:transition-none"
							/>
							Edit the wording
						</summary>
						<div class="mt-4 space-y-5">
							<div class="space-y-1.5">
								<div class="flex min-h-6 items-center justify-between">
									<Label for="title">Title</Label>
									{#if draft.titleOverride !== undefined}
										<Button
											variant="ghost"
											size="sm"
											class="-my-1 -mr-2.5"
											onclick={() => (draft.titleOverride = undefined)}
										>
											<RotateCcw />Use the standard title
										</Button>
									{/if}
								</div>
								<Input
									id="title"
									bind:value={() => draft.title, (value) => (draft.titleOverride = value)}
								/>
							</div>

							<div class="space-y-1.5">
								<div class="flex min-h-6 items-center justify-between">
									<Label for="item-description">Item description</Label>
									{#if draft.descriptionOverride !== undefined}
										<Button
											variant="ghost"
											size="sm"
											class="-my-1 -mr-2.5"
											onclick={() => (draft.descriptionOverride = undefined)}
										>
											<RotateCcw />Use the standard text
										</Button>
									{/if}
								</div>
								<Textarea
									id="item-description"
									rows={3}
									bind:value={
										() => draft.itemDescription, (value) => (draft.descriptionOverride = value)
									}
								/>
							</div>

							<p class="text-sm text-muted-foreground">
								{#if invoiceInfo}
									Invoice note: {invoiceInfo}
								{:else}
									No invoice note.

									<a
										href="{resolve('/settings/invoicing')}#invoice-notes"
										class="font-medium text-foreground underline"
									>
										Add it in settings
									</a>
								{/if}
							</p>
						</div>
					</details>
				</section>
			{/if}
		</Card.Root>

		<aside class="flex flex-col gap-4 md:gap-6">
			{#if draft.byEmail}
				<EmailInvoicePanel {draft} {store} onsaved={onSaved} />
			{:else}
				<SubmitPanel {draft} {me} {settings} {invoiceInfo} {payee} onsubmitted={onSubmitted} />

				<InvoiceSheet
					payeeName={me?.name}
					payeeAddress={payee.address}
					payeeCountry={payee.country}
					collectiveSlug={draft.collective}
					title={draft.title}
					itemDescription={draft.itemDescription}
					cents={draft.cents}
					currency={draft.currency}
					{invoiceInfo}
					workLog={notes}
				/>
			{/if}
		</aside>
	</div>
</div>

<Dialog.Root bind:open={() => leaveTo !== undefined, (open) => !open && (leaveTo = undefined)}>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>Leave this invoice unsaved?</Dialog.Title>
			<Dialog.Description>You can return to it with the Back button.</Dialog.Description>
		</Dialog.Header>
		<Dialog.Footer>
			<Button variant="outline" onclick={() => (leaveTo = undefined)}>Stay</Button>
			<Button onclick={leave}>Leave</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
