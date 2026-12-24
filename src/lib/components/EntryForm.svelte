<script lang="ts" module>
	import type { WorkRef as Ref } from '#lib/worklog.js';

	const DRAFT_KEY = 'worklog:draft';

	type Draft = {
		date: string;
		clientId: string;
		/** The times, kept only once they differ from the ones the form started with. */
		start?: string;
		end?: string;
		hours?: number;
		items: Ref[];
		itemText: string;
	};

	/** The new entry left unsaved in this browser, if any. */
	function readDraft(): Draft | undefined {
		try {
			const draft = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null');
			if (!draft || typeof draft.date !== 'string' || !Array.isArray(draft.items)) return undefined;
			// Earlier versions always kept the times, and counted them as changed once the fields were
			// only tabbed through, which left a block of no length.
			if ('startChanged' in draft && draft.start === draft.end) {
				delete draft.start;
				delete draft.end;
			}
			return draft;
		} catch {
			return undefined;
		}
	}
</script>

<script lang="ts">
	import ClientName from '#lib/components/ClientName.svelte';
	import DayRuler from '#lib/components/DayRuler.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import WorkItem from '#lib/components/WorkItem.svelte';
	import { toIsoDate } from '#lib/format.js';
	import {
		describeRef,
		entryHours,
		latestEnd,
		neighbourSpans,
		nudgeEnd,
		parseRef,
		refKey,
		type Client,
		type WorkLogEntry,
		type WorkRef
	} from '#lib/worklog.js';
	import { Minus, Plus, RefreshCw, Trash2 } from '@lucide/svelte';
	import { untrack } from 'svelte';
	import { eachMinute } from './each-minute.js';
	import SuggestInput from './SuggestInput.svelte';
	import TimeInput from './TimeInput.svelte';

	let {
		clients,
		colorOf,
		organization,
		tasks = [],
		entries = [],
		entry,
		date,
		clientId,
		onsave,
		oncancel,
		onhidetask,
		fill = false
	}: {
		clients: Client[];
		/** A client's colour, to mark one with no logo in the list of clients. */
		colorOf?: (client: Client) => string;
		organization?: string;
		/** Task names to suggest while typing an item. */
		tasks?: string[];
		/**
		 * Logged entries, so a new one doesn't start before the last one on its day ends, and the block
		 * being entered is seen beside the rest of its day.
		 */
		entries?: WorkLogEntry[];
		/** The entry being edited. Without one, the form adds a new entry. */
		entry?: WorkLogEntry;
		/** Starting values for a new entry. */
		date: string;
		clientId?: string;
		onsave: (entry: Omit<WorkLogEntry, 'id'>) => void;
		oncancel?: () => void;
		/** Removes a task name from the suggestions. */
		onhidetask: (text: string) => void;
		/**
		 * The form is no taller than the room it is given, as in a drawer. Its list of items scrolls,
		 * then all of its fields where that is not enough, and its buttons stay in view below them.
		 */
		fill?: boolean;
	} = $props();

	/** The current hour, or the end of today's last entry if that is later. */
	function nextStart(day: string): string {
		const today = new Date();
		const now = `${String(today.getHours()).padStart(2, '0')}:00`;
		if (day !== toIsoDate(today)) return now;
		const last = latestEnd({ entries, date: day });
		return last && last > now ? last : now;
	}

	// The form starts from these and then owns its values, so it can be edited and cancelled. A new
	// entry starts from the one left unsaved, so one begun in the morning is still there at the end of
	// the day, even after the app was closed.
	const initial = untrack(() => {
		const draft = entry ? undefined : readDraft();
		const fresh = nextStart(date);
		return {
			date: entry?.date ?? (draft && draft.date !== date ? draft.date : undefined),
			clientId:
				(draft && clients.some((other) => other.id === draft.clientId) && draft.clientId) ||
				entry?.clientId ||
				clientId ||
				clients[0]?.id ||
				'',
			fresh,
			start: entry ? (entry.start ?? '') : (draft?.start ?? fresh),
			end: entry ? (entry.end ?? '') : (draft?.end ?? fresh),
			hours: entry?.hours ?? draft?.hours,
			rate: entry?.rate,
			items: entry?.items ?? draft?.items ?? [],
			itemText: draft?.itemText ?? '',
			editing: !!entry
		};
	});

	const id = $props.id();
	// A new entry is on the given date, following it as days pass, until another is picked. A date
	// picked is dropped when the given date moves to another month, and the rest of the form is kept.
	const dateMonth = $derived(date.slice(0, 7));
	let pickedDate = $derived.by(() => {
		void dateMonth;
		return untrack(() => initial.date);
	});
	const rowDate = $derived(pickedDate ?? date);
	let rowClient = $state(initial.clientId);
	let rowStart = $state(initial.start);
	let rowEnd = $state(initial.end);
	// The time a new entry starts and ends at until one is changed, so a draft is kept once either
	// differs from it, and not when a time field was only tabbed through or was set back.
	let freshTime = $state(initial.fresh);
	const timesDirty = $derived(rowStart !== freshTime || rowEnd !== freshTime);
	/**
	 * A new entry's start is outside the current hour, as when an hour has passed, and is not the one
	 * the form would start with now. The end is left out, as changing it is how an entry is filled in.
	 */
	const behind = $derived.by(() => {
		if (entry) return false;
		eachMinute();
		const hour = String(new Date().getHours()).padStart(2, '0');
		return rowStart.slice(0, 2) !== hour && rowStart !== nextStart(rowDate);
	});
	let rowHours = $state<number | undefined>(initial.hours);
	const items: WorkRef[] = $state([...initial.items]);
	let itemText = $state(initial.itemText);

	const parsed = $derived(parseRef({ input: itemText, organization }));
	/** An item was entered again, and its row is lit to show it is there. */
	let alreadyThere = $state(false);
	let itemList = $state<HTMLUListElement>();
	let lit: Animation | undefined;

	/** Tints a part of the form for a moment, then fades to its own colour. */
	function light(element: Element): Animation {
		const tint = 'color-mix(in oklch, var(--primary) 14%, transparent)';
		return element.animate(
			[
				{ backgroundColor: tint, offset: 0 },
				{ backgroundColor: tint, offset: 0.4, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }
			],
			{ duration: 1000 }
		);
	}

	let form = $state<HTMLFormElement>();
	let dateInput = $state<HTMLInputElement | null>(null);

	/** Puts a new entry on a day chosen elsewhere on the page, and brings the form into view. */
	export function logOn(day: string) {
		pickedDate = day;
		if (!form || !dateInput) return;
		// The form and not the date, which on a phone would open its calendar.
		form.focus({ preventScroll: true });
		dateInput.parentElement?.scrollIntoView({ block: 'nearest' });
		light(dateInput);
	}

	/**
	 * Lights the row of an item entered again, from the start each time. The tint holds before it
	 * fades, as it is the only sign that anything happened, and the row is brought into view when it is
	 * off screen or under a phone's keyboard.
	 */
	function showExisting(index: number) {
		const row = itemList?.children[index];
		if (!row) return;
		if (fill) row.scrollIntoView({ block: 'nearest' });
		const seen = window.visualViewport;
		const top = seen?.offsetTop ?? 0;
		const height = seen?.height ?? window.innerHeight;
		const box = row.getBoundingClientRect();
		// Clear of the bars fixed to the top and bottom of the page, and moved no further than that, so
		// the field being typed in stays in view where it can.
		const over = box.bottom - (top + height - 64);
		const under = box.top - (top + 64);
		if (over > 0) window.scrollBy({ top: over, behavior: 'instant' });
		else if (under < 0) window.scrollBy({ top: under, behavior: 'instant' });
		lit?.cancel();
		lit = light(row);
		alreadyThere = true;
		lit.onfinish = () => (alreadyThere = false);
	}
	const timesValid = $derived(!rowStart === !rowEnd);
	const timed = $derived(!!rowStart && !!rowEnd);
	const hours = $derived(entryHours({ start: rowStart, end: rowEnd, hours: rowHours }));
	const client = $derived(clients.find((other) => other.id === rowClient));
	const rest = $derived(entries.filter((other) => other.id !== entry?.id));
	const logged = $derived(rest.filter((other) => other.date === rowDate));
	const beside = $derived(neighbourSpans({ entries: rest, date: rowDate }));
	// An entry marked as after midnight stays so while it stays on its day, as it does when saved.
	const block = $derived(
		timed
			? {
					start: rowStart,
					end: rowEnd,
					...(entry?.afterMidnight && entry.date === rowDate
						? { afterMidnight: true as const }
						: {})
				}
			: undefined
	);
	const canSave = $derived(
		!!rowDate && !!rowClient && timesValid && (hours > 0 || items.length > 0 || !!parsed)
	);

	// A new entry being typed is kept in this browser until it is logged, or emptied.
	if (!initial.editing) {
		$effect(() => {
			const draft: Draft = {
				date: rowDate,
				clientId: rowClient,
				...(timesDirty ? { start: rowStart, end: rowEnd } : {}),
				hours: rowHours,
				items: $state.snapshot(items),
				itemText
			};
			const begun = timesDirty || !!rowHours || items.length > 0 || itemText.trim() !== '';
			try {
				if (begun) localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
				else localStorage.removeItem(DRAFT_KEY);
			} catch {
				// Without storage the draft lasts as long as the page.
			}
		});
	}

	/** Sets a new entry's times to the ones the form would start with now, as reloading the page did. */
	function setToNow() {
		freshTime = nextStart(rowDate);
		rowStart = freshTime;
		rowEnd = freshTime;
	}

	/** An item already in the entry is not added again: its row is lit instead. */
	function addItem(): boolean {
		if (!parsed) return false;
		const key = refKey(parsed);
		const index = items.findIndex((item) => refKey(item) === key);
		if (index === -1) items.push(parsed);
		else showExisting(index);
		itemText = '';
		return true;
	}

	function save() {
		// Something typed but not added yet still counts.
		addItem();
		if (!canSave) return;
		onsave({
			date: rowDate,
			clientId: rowClient,
			...(timed ? { start: rowStart, end: rowEnd } : {}),
			...(!timed && rowHours ? { hours: rowHours } : {}),
			// An entry given its own rate before rates were set only on the client keeps it.
			...(initial.rate !== undefined && rowClient === initial.clientId
				? { rate: initial.rate }
				: {}),
			items: $state.snapshot(items)
		});
		if (!entry) {
			// The next block usually follows on the same day, for the same client.
			freshTime = nextStart(rowDate);
			rowStart = freshTime;
			rowEnd = freshTime;
			rowHours = undefined;
			items.length = 0;
		}
	}
</script>

<!-- The form's own width sets its columns, wherever it is placed. -->
<div class={['@container', fill && 'flex min-h-0 flex-col']}>
	<form
		bind:this={form}
		tabindex="-1"
		aria-label={entry ? 'Edit entry' : 'Log time'}
		class={['flex flex-col gap-3 outline-none', fill && 'min-h-0']}
		onsubmit={(event) => {
			event.preventDefault();
			save();
		}}
	>
		<!-- Scrolls out to the drawer's edges, or it cut the focus rings of the fields at its sides. -->
		<div
			class={[
				'grid grid-cols-2 gap-3 @2xl:grid-cols-4',
				fill && '-mx-4 min-h-0 overflow-y-auto px-4'
			]}
		>
			<!--
			Date and client each take the full width in a narrow form, where a pair of them is too narrow to
			read, and share one row with the times in a wide one. A drawer pairs them sooner, as stacked
			they pushed what you worked on out of view on a folded iPhone Duo.
		-->
			<div class={['col-span-2 space-y-1.5 @sm:col-span-1', fill && '@xs:col-span-1']}>
				<Label for="{id}-date">Date</Label>
				<Input
					bind:ref={dateInput}
					id="{id}-date"
					type="date"
					required
					bind:value={() => rowDate, (value) => (pickedDate = value)}
				/>
			</div>
			<!--
				In a drawer that fills an installed iPhone Duo's screen, the client is beside the clock and
				no longer scrolls clear of it, so it ends short of the clock.
			-->
			<div
				class={[
					'col-span-2 min-w-0 space-y-1.5 @sm:col-span-1',
					fill && 'mr-(--bar-inset-right) @xs:col-span-1'
				]}
			>
				<Label for="{id}-client">Client</Label>
				<Select.Root type="single" bind:value={rowClient}>
					<Select.Trigger id="{id}-client" class="w-full">
						{#if client}<ClientName {client} color={colorOf?.(client)} />{:else}Choose one{/if}
					</Select.Trigger>
					<Select.Content>
						{#each clients as client (client.id)}
							<Select.Item value={client.id} label={client.name}>
								<ClientName {client} color={colorOf?.(client)} />
							</Select.Item>
						{/each}
					</Select.Content>
				</Select.Root>
			</div>
			{#snippet sync()}
				<!-- Shorter than the field it sits in, with the field's height to press. -->
				<Button
					type="button"
					variant="ghost"
					class="relative min-h-7 px-1.5 py-0 text-muted-foreground after:absolute after:-inset-1.5 hover:text-foreground has-[>svg]:px-1.5 pointer-coarse:min-h-7"
					onclick={setToNow}
				>
					<RefreshCw />
					<span class="sr-only">Set the start and end to the current time</span>
				</Button>
			{/snippet}
			<TimeInput label="Start" bind:value={rowStart} action={behind ? sync : undefined} />
			<TimeInput label="End" bind:value={rowEnd} />

			{#if !timed}
				<div class="space-y-1.5">
					<Label for="{id}-hours">Or hours</Label>
					<Input
						id="{id}-hours"
						type="number"
						inputmode="decimal"
						min="0"
						step="0.5"
						class="tabular-nums"
						bind:value={rowHours}
					/>
				</div>
			{/if}

			<div class="col-span-2 @2xl:col-span-4">
				<DayRuler
					date={rowDate}
					{logged}
					{beside}
					{block}
					onchange={(times) => {
						rowStart = times.start;
						rowEnd = times.end;
					}}
				>
					{#snippet action()}
						<!-- Only the end: the start is already past. -->
						<div class="grid grid-cols-2 gap-2">
							{#each [false, true] as later (later)}
								{@const Icon = later ? Plus : Minus}
								<Button
									variant="secondary"
									size="sm"
									class="relative min-h-7 py-0 text-xs font-bold tracking-wide text-muted-foreground [font-variation-settings:'opsz'_8] after:absolute after:inset-x-0 after:-inset-y-1.5 hover:text-foreground pointer-coarse:min-h-7"
									disabled={!timed || (!later && rowStart === rowEnd)}
									onclick={() => (rowEnd = nudgeEnd({ start: rowStart, end: rowEnd, later }))}
								>
									<Icon class="size-3" />
									<span aria-hidden="true">30 min</span>
									<span class="sr-only">End 30 minutes {later ? 'later' : 'earlier'}</span>
								</Button>
							{/each}
						</div>
					{/snippet}
				</DayRuler>
			</div>

			<div class="col-span-2 space-y-1.5 @2xl:col-span-4">
				<Label for="{id}-item">What you worked on</Label>
				<div class="flex gap-2">
					<SuggestInput
						id="{id}-item"
						bind:value={itemText}
						suggestions={tasks.filter(
							(task) => !items.some((item) => item.kind === 'task' && item.text === task)
						)}
						onpick={(task) => {
							itemText = task;
							addItem();
						}}
						onremove={onhidetask}
						spellcheck={false}
						aria-describedby="{id}-item-hint"
						aria-invalid={itemText.trim() !== '' && !parsed}
						onkeydown={(event) => {
							// Enter adds the item; saving the entry is its own button.
							if (event.key === 'Enter' && !event.defaultPrevented && itemText.trim()) {
								event.preventDefault();
								addItem();
							}
						}}
					/>
					<Button type="button" variant="outline" onclick={addItem} disabled={!parsed}>
						<Plus /> <span class="@max-sm:sr-only">Add item</span>
					</Button>
				</div>
			</div>

			<!-- Always a line of text, so typing a task never takes the hint away and moves the form. -->
			<p
				id="{id}-item-hint"
				class="col-span-2 min-h-lh text-xs text-muted-foreground @2xl:col-span-4"
				aria-live="polite"
			>
				{#if !timesValid}
					<span class="text-destructive">Enter both a start and an end, or neither.</span>
				{:else if itemText.trim() && !parsed}
					<span class="text-destructive">
						That GitHub URL is missing the pull request or issue number.
					</span>
				{:else if parsed && parsed.kind !== 'task'}
					{describeRef(parsed)}
				{:else}
					<!-- The lit row says it to the eye. -->
					{#if alreadyThere}<span class="sr-only">This entry already has that item.</span>{/if}
					A GitHub URL, or a task like a meeting.
				{/if}
			</p>

			{#if items.length > 0}
				<!-- One item a row, so a long list reads down one edge rather than wherever each tag fits. -->
				<ul
					bind:this={itemList}
					class={[
						'col-span-2 divide-y rounded-md border bg-background @2xl:col-span-4',
						// Never squeezed below two rows and part of a third, which shows there is more. On a
						// screen too short for the rest of the form, the list keeps its height and the whole
						// form scrolls instead, as a list scrolling inside a scrolling form is hard to move.
						// The remove buttons' tap areas reach 4px past the rows, so the list is padded below
						// and cut at its sides, or it scrolled both ways by that much with every row in view.
						fill &&
							items.length > 2 &&
							'[@media(min-height:41rem)]:min-h-22 [@media(min-height:41rem)]:overflow-x-hidden [@media(min-height:41rem)]:overflow-y-auto [@media(min-height:41rem)]:overscroll-contain [@media(min-height:41rem)]:pb-1'
					]}
				>
					{#each items as item, index (refKey(item))}
						<li class="flex min-w-0 items-center justify-between gap-2 py-1 pr-1 pl-3 text-sm">
							<WorkItem ref={item} {organization} />
							<Button
								type="button"
								variant="ghost"
								size="icon"
								class="relative size-6 after:absolute after:-inset-2 pointer-coarse:size-6"
								onclick={() => items.splice(index, 1)}
							>
								<Trash2 size={12} />
								<span class="sr-only">Remove {describeRef(item)}</span>
							</Button>
						</li>
					{/each}
				</ul>
			{/if}
		</div>

		<!--
			With Cancel beside it, the buttons take the full width in a narrow form, as in shadcn's form
			blocks, with the main one first, and sit together at the end of the row in a wide one. Alone,
			Log it always takes the full width, as at the end of an empty row it looked left behind. In a
			drawer they share a row at every width, as they stay in view and stacked they hid a field.
		-->
		<div
			class={[
				'flex shrink-0 gap-2',
				fill ? 'items-center justify-end' : 'flex-col-reverse',
				oncancel && '@sm:flex-row @sm:items-center @sm:justify-end'
			]}
		>
			{#if oncancel}
				<Button type="button" variant="ghost" onclick={oncancel}>Cancel</Button>
			{/if}
			<Button type="submit" disabled={!canSave}>{entry ? 'Save' : 'Log it'}</Button>
		</div>
	</form>
</div>
