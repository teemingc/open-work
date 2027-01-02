<script lang="ts">
	import { resolve } from '$app/paths';
	import { cn } from '#lib/utils.js';
	import { onDestroy, untrack, type Snippet } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { parseIsoDate } from '#lib/format.js';
	import type { WorkLogStore } from '#lib/worklog-store.svelte.js';
	import {
		addMonths,
		monthOf,
		summarizeMonth,
		type DaySummary,
		type MonthSummary
	} from '#lib/calendar.js';
	import { dropDays, inDayOrder } from '#lib/worklog.js';
	import { CalendarArrowUp, ChevronRight, X } from '@lucide/svelte';
	import { DragDropManager } from '@dnd-kit/dom';
	import { DragDropProvider } from '@dnd-kit/svelte';
	import MoveEntriesForm from './MoveEntriesForm.svelte';
	import DayGap from './DayGap.svelte';
	import DeskDrawing from './DeskDrawing.svelte';
	import EditEntry from './EditEntry.svelte';
	import LoggedDay from './LoggedDay.svelte';
	import { dragPlugins, isKeyboardDrag, keepFocus, moveToDay, sensors } from './day-drag.js';
	import { fitDays, type ListCut } from './fit-days.js';

	let {
		store,
		summary,
		organization,
		today,
		bare = false,
		justAdded = $bindable(),
		onkeyboarddrag,
		actions,
		footer
	}: {
		store: WorkLogStore;
		summary: MonthSummary;
		today: string;
		organization?: string;
		/** The entry just saved, tinted once and then cleared, so it does not tint again later. */
		justAdded?: string;
		/** As an entry is picked up with the keyboard, for a drawer to open all the way. */
		onkeyboarddrag?: () => void;
		/** Beside the title while nothing is selected, like adding from GitHub. */
		actions?: Snippet;
		/**
		 * Under the days while some are cut, like a way to the rest of the month. A card footer link,
		 * given the classes that say when it shows and how many entries it leads to.
		 */
		footer?: Snippet<[string, number]>;
		/**
		 * Without the card around it or its title, for a drawer or panel that already frames and
		 * names the list. The header then shows only while entries are ticked, for moving them.
		 */
		bare?: boolean;
	} = $props();

	/** The entry in the edit form. */
	let editing = $state<string | undefined>();
	/** Apart from `editing`, so the form keeps its entry while the panel slides shut. */
	let editOpen = $state(false);

	function edit(id: string) {
		editing = id;
		editOpen = true;
	}
	/** The entry waiting for you to confirm its deletion. */
	let removing = $state<string | undefined>();
	/** Entries ticked for moving together. */
	const selected = $state<string[]>([]);
	/** The entries being moved, while the dialog asks where to. */
	let moving = $state<string[] | undefined>();

	/** The entry being dragged, and the drop zone it is over. */
	let dragging = $state<string | undefined>();
	let over = $state<string | undefined>();
	const draggingEntry = $derived(store.data.entries.find((entry) => entry.id === dragging));

	/** Every entry by its date, in one pass over the log rather than one a day. */
	const byDate = $derived(Map.groupBy(store.data.entries, (entry) => entry.date));

	const lastMonth = $derived(addMonths(summary.month, -1));
	const hasEntries = $derived(summary.days.some((day) => byDate.has(day.date)));
	/** This month follows one with work in it, which the list can carry on into. */
	const follows = $derived(
		!bare && store.data.entries.some((entry) => monthOf(entry.date) === lastMonth)
	);

	/** Whether the days logged leave room for the month before, or for a drawing, under them. */
	let carry = $state(false);

	/** A day with its work, newest first, and the entries without times at the end. */
	function withEntries(day: DaySummary) {
		const worked = inDayOrder(byDate.get(day.date) ?? []);
		return {
			...day,
			worked,
			entries: [
				...worked.filter((entry) => entry.start).reverse(),
				...worked.filter((entry) => !entry.start)
			]
		};
	}

	/**
	 * Days with something logged, newest first so today's work is at the top, so the whole list runs
	 * back in time. A public holiday with nothing logged is not one of them: the month's holidays are
	 * lines on its pace chart.
	 */
	const monthDays = $derived(
		summary.days
			.filter((day) => byDate.has(day.date))
			.map(withEntries)
			.reverse()
	);
	/** The days logged in the month before, under this month's while those do not fill the card. */
	const carried = $derived(
		carry && follows
			? summarizeMonth({ data: store.data, month: lastMonth, today })
					.days.filter((day) => byDate.has(day.date))
					.map(withEntries)
					.reverse()
			: []
	);
	const days = $derived([...monthDays, ...carried]);

	/** "November", or "December 2026" from January. */
	const lastMonthName = $derived(
		new Intl.DateTimeFormat('en', {
			month: 'long',
			year: lastMonth.slice(0, 4) === summary.month.slice(0, 4) ? undefined : 'numeric'
		}).format(parseIsoDate(`${lastMonth}-01`))
	);
	/**
	 * While dragging, the days up to today with nothing logged, each under the line between shown days
	 * where it goes: keyed by the shown day above it, or by "" above the first.
	 */
	const gaps = $derived.by(() => {
		if (!dragging) return {};
		const shownDays = new Set(days.map((day) => day.date));
		return Object.groupBy(
			summary.days.filter((day) => day.date <= today && !shownDays.has(day.date)).toReversed(),
			(day) => days.findLast((shownDay) => shownDay.date > day.date)?.date ?? ''
		);
	});

	/** Where the list is cut, unset where every day fits. */
	let cut = $state<ListCut>();

	/** Finds where the list is cut, again whenever the list, a day in it or the room for them changes. */
	function watchFit(list: HTMLOListElement) {
		// Read so the count is taken again as days come and go.
		void days;
		const observer = new ResizeObserver(() => ({ carry, cut } = fitDays(list)));
		observer.observe(list);
		for (const row of list.querySelectorAll(':scope > [data-day]')) observer.observe(row);
		return () => observer.disconnect();
	}

	/** A day under the cut shows through the fade or not at all, so nothing in it can be used. */
	const dayCut = (index: number) => cut !== undefined && index > cut.day;

	const shown = $derived(new Set(days.flatMap((day) => day.entries.map((entry) => entry.id))));
	/** Ticked entries in this month; others stay ticked for when you come back to theirs. */
	const selectedHere = $derived(selected.filter((id) => shown.has(id)));
	const movingEntries = $derived(store.data.entries.filter((entry) => moving?.includes(entry.id)));

	function select(ids: string[], checked: boolean) {
		for (const id of ids) {
			const index = selected.indexOf(id);
			if (checked && index === -1) selected.push(id);
			else if (!checked && index !== -1) selected.splice(index, 1);
		}
	}

	/** The day a drop zone stands for: a band with only one day in it stands for that day. */
	function dropDate(id: string) {
		if (!id.startsWith('gap:')) return id;
		const empty = gaps[id.slice('gap:'.length)];
		return empty?.length === 1 ? empty[0].date : undefined;
	}
	/** The day the dragged entry would land on. */
	const target = $derived(over && dropDate(over));

	/** Takes the entry in hand to the next day down or up the list that it can be dropped on. */
	function step(down: boolean) {
		const from = target ?? draggingEntry?.date;
		if (!from) return;
		const stops = [
			...(gaps[''] ?? []),
			...days.flatMap((day, index) => (dayCut(index) ? [] : [day, ...(gaps[day.date] ?? [])]))
		]
			.map((day) => day.date)
			.filter((date) => date !== draggingEntry?.date);
		const next = down ? stops.find((date) => date < from) : stops.findLast((date) => date > from);
		if (next) void moveToDay(manager, next);
	}

	/** Dragging a ticked entry takes the others ticked with it. */
	function dragGroup(id: string) {
		return selected.includes(id) ? selectedHere : [id];
	}
	/** Everything going with the drag, so the rest of the group can fade where it is. */
	const draggedIds = $derived(dragging ? dragGroup(dragging) : []);

	const plugins = dragPlugins({
		contained: untrack(() => bare),
		count: (id) => dragGroup(id).length,
		dropDate
	});
	// Made here, as the provider makes its own with dnd-kit's announcements and keeps those, so a
	// screen reader would hear "draggable item" and an id rather than the day.
	const manager = new DragDropManager({ plugins, sensors });
	onDestroy(() => manager.destroy());

	/**
	 * Dropped on the night before the day it was worked on, or back on that day, an entry keeps its
	 * date and only changes the day it counts toward. Anywhere else, its date changes.
	 */
	function drop(id: string, date: string) {
		const entries = store.data.entries.filter((entry) => dragGroup(id).includes(entry.id));
		const ids = (keep: (days: string[]) => boolean) =>
			entries.filter((entry) => keep(dropDays(entry))).map((entry) => entry.id);
		const before = ids((days) => days[0] === date);
		const back = ids((days) => days[1] === date);
		const moved = ids((days) => !days.includes(date));
		if (before.length > 0) store.countTowardDayBefore({ ids: before, dayBefore: true });
		if (back.length > 0) store.countTowardDayBefore({ ids: back, dayBefore: false });
		if (moved.length > 0) store.moveEntries({ ids: moved, date });
	}

	function clearSelection() {
		selected.splice(0, selected.length);
	}
</script>

<svelte:document
	onkeydowncapture={(event) => {
		if (!dragging) return;
		if (event.key === 'Escape') {
			// It puts the entry back, and would also close the panel the full log is in.
			manager.actions.stop({ event, canceled: true });
			event.stopPropagation();
		} else if (event.key.startsWith('Arrow') && isKeyboardDrag(manager)) {
			event.preventDefault();
			// Before dnd-kit's own listener, which would move the entry a few pixels.
			event.stopImmediatePropagation();
			if (event.key === 'ArrowDown') step(true);
			else if (event.key === 'ArrowUp') step(false);
		}
	}}
/>

<Card.Root
	class={[
		'@container/entries min-h-0 gap-0 py-0',
		// Not clipped when bare, so the selection's row can stick to the top of what scrolls it.
		// The card takes the whole height it is given, so a short list ends level with the form beside it.
		bare ? 'rounded-none border-x-0 border-b-0 bg-transparent' : 'flex-1 overflow-hidden'
	]}
>
	<!--
		The title, then the actions at the end of its row. The selection's actions take the place of
		the others, at the same height, so the list never moves.
	-->
	{#if !bare || selectedHere.length > 0}
		<!--
			In the card, as tall as the card's padding on either side of its title, so the title is level
			with the form's beside it, as the footers are.
		-->
		<Card.Header
			class={[
				'flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b px-4 py-3 [.border-b]:pb-3',
				bare
					? 'sticky top-0 z-10 min-h-14 justify-end bg-popover'
					: 'min-h-[calc(2*var(--card-padding)+1rem)]'
			]}
		>
			{#if !bare}
				<Card.Title class="grow-9999 whitespace-nowrap">Days logged</Card.Title>
			{/if}
			{#if selectedHere.length > 0}
				<!-- Centred in the row, where Card.Action would sit at its top. -->
				<Card.Action class="flex items-center gap-2 self-center">
					<!-- On a narrow card the count moves into the button, so neither wraps. -->
					<span
						class="hidden text-sm whitespace-nowrap text-muted-foreground tabular-nums @xs/card-header:inline"
					>
						{selectedHere.length} selected
					</span>
					<Button variant="outline" size="sm" onclick={() => (moving = [...selectedHere])}>
						<CalendarArrowUp />Move<span class="tabular-nums @xs/card-header:hidden">
							{selectedHere.length}<span class="sr-only"> selected</span>
						</span>
					</Button>
					<Button variant="ghost" size="icon-sm" onclick={clearSelection}>
						<X />
						<span class="sr-only">Clear selection</span>
					</Button>
				</Card.Action>
			{:else if actions}
				<div class="shrink-0 self-center empty:hidden">{@render actions()}</div>
			{/if}
		</Card.Header>
	{/if}
	{#if !hasEntries}
		<!-- In the middle of a card given a height, where it would hang under the title of an empty one. -->
		<div
			class={[
				'flex flex-col items-center justify-center gap-4 p-6 text-center text-sm text-muted-foreground',
				follows ? 'border-b' : 'flex-1'
			]}
		>
			{#if !follows}<DeskDrawing />{/if}
			<p>Nothing logged this month yet.</p>
		</div>
	{/if}
	{#if hasEntries || follows}
		<DragDropProvider
			{manager}
			{sensors}
			{plugins}
			onDragStart={({ operation: { source } }) => {
				dragging = source ? String(source.id) : undefined;
				if (isKeyboardDrag(manager)) onkeyboarddrag?.();
			}}
			onCollision={(event) => {
				// The arrows say which day it is over, not what it overlaps.
				if (isKeyboardDrag(manager)) event.preventDefault();
			}}
			onDragOver={({ operation: { target } }) => (over = target ? String(target.id) : undefined)}
			onDragEnd={({ operation: { source, target }, canceled }) => {
				const date = target && dropDate(String(target.id));
				if (!canceled && source && date) drop(String(source.id), date);
				dragging = undefined;
				over = undefined;
				if (source && isKeyboardDrag(manager)) {
					void keepFocus(manager, String(source.id));
				}
			}}
		>
			<!--
				Given less height than its days need, as beside the form, the list is cut at the card's
				edge and fades into the link to the rest: with the entry that did not fit whole left out,
				one long entry left most of the card empty, as if nothing had been logged before it.
				Clipped rather than hidden, so tabbing to a link in the cut part of an entry cannot scroll it.
				While an entry is dragged it scrolls: the days with nothing logged open between the others
				as it passes, and pushed those under them out of a list that could not follow.
			-->
			<ol
				{@attach watchFit}
				class={[
					'flex min-h-0 flex-1 flex-col *:shrink-0',
					dragging ? 'overflow-y-auto' : 'overflow-clip'
				]}
				style:mask-image={cut && !dragging
					? `linear-gradient(to bottom, black calc(100% - ${cut.fade}px), transparent)`
					: undefined}
			>
				{#if gaps['']}
					<DayGap band="gap:" empty={gaps['']} {over} {target} />
				{/if}
				{#each days as day, index (day.date)}
					{#if index === monthDays.length}
						<li class="border-b bg-muted text-muted-foreground">
							<h3>
								<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved path plus a query string -->
								<a
									href="{resolve('/worklog')}?month={lastMonth}"
									class="flex h-11 items-center justify-between gap-3 pr-5 pl-4 font-medium transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
								>
									{lastMonthName}
									<ChevronRight class="size-4" aria-hidden="true" />
								</a>
								<!-- eslint-enable svelte/no-navigation-without-resolve -->
							</h3>
						</li>
					{/if}
					<LoggedDay
						{store}
						{day}
						{organization}
						carried={index >= monthDays.length}
						droppable={draggingEntry !== undefined && day.date !== draggingEntry.date}
						cut={dayCut(index)}
						usable={index === cut?.day ? cut.entries : Infinity}
						{selected}
						{draggedIds}
						{justAdded}
						onselect={select}
						onedit={edit}
						onmove={(id) => (moving = [id])}
						onremove={(id) => (removing = id)}
						onanimationend={() => (justAdded = undefined)}
					/>
					{#if gaps[day.date]}
						<DayGap
							band="gap:{day.date}"
							empty={gaps[day.date]!}
							{over}
							{target}
							hidden={dayCut(index)}
						/>
					{/if}
				{/each}
				{#if !bare && carry && !follows}
					<li class="flex flex-1 items-center justify-center" role="presentation">
						<DeskDrawing />
					</li>
				{/if}
			</ol>
		</DragDropProvider>
	{/if}
	<!--
		Shown only while days are cut. The card pads no bottom for the row to reach past, and its
		rows are inset less than a card's content.
	-->
	{@render footer?.(
		// Kept from the month before while there are no days to measure.
		cn('mb-0 [--footer-inset:--spacing(4)]', !cut?.more && 'hidden'),
		cut?.more ?? 0
	)}
</Card.Root>

<EditEntry {store} {organization} id={editing} bind:open={editOpen} nested={bare} />

<Dialog.Root bind:open={() => moving !== undefined, (open) => !open && (moving = undefined)}>
	<Dialog.Content>
		{#if moving && movingEntries.length > 0}
			<Dialog.Header>
				<Dialog.Title>
					Move {moving.length === 1 ? 'this entry' : `${moving.length} entries`}
				</Dialog.Title>
			</Dialog.Header>
			<MoveEntriesForm
				entries={movingEntries}
				onmove={(date) => {
					store.moveEntries({ date, ids: moving! });
					select(moving!, false);
					moving = undefined;
				}}
				oncancel={() => (moving = undefined)}
			/>
		{/if}
	</Dialog.Content>
</Dialog.Root>

<!-- Asks in the page rather than with confirm(), which some browsers suppress. -->
<Dialog.Root bind:open={() => removing !== undefined, (open) => !open && (removing = undefined)}>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>Delete this entry?</Dialog.Title>
		</Dialog.Header>
		<Dialog.Footer>
			<Button variant="outline" onclick={() => (removing = undefined)}>Keep it</Button>
			<Button
				variant="destructive"
				onclick={() => {
					if (removing) store.removeEntry(removing);
					removing = undefined;
				}}
			>
				Delete
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
