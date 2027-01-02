<script lang="ts">
	import { resolve } from '$app/paths';
	import { cn } from '#lib/utils.js';
	import type { Snippet } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Drawer from '#lib/components/ui/drawer/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import EntryRow from '#lib/components/EntryRow.svelte';
	import { formatHours, formatMoney, parseIsoDate } from '#lib/format.js';
	import type { WorkLogStore } from '#lib/worklog-store.svelte.js';
	import {
		addMonths,
		monthOf,
		summarizeMonth,
		type DaySummary,
		type MonthSummary
	} from '#lib/calendar.js';
	import {
		clientChoices,
		dropDays,
		inDayOrder,
		startsPastMidnight,
		taskNames
	} from '#lib/worklog.js';
	import { clientColor, clientColorIn } from '#lib/client-colors.js';
	import EntryForm from '#lib/components/EntryForm.svelte';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { CalendarArrowUp, ChevronRight, GripVertical, X } from '@lucide/svelte';
	import {
		DragDropProvider,
		KeyboardSensor,
		PointerSensor,
		type DragDropEventHandlers
	} from '@dnd-kit/svelte';
	import { Accessibility, AutoScroller, Feedback } from '@dnd-kit/dom';
	import type { ComponentProps } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import type { ClassValue } from 'svelte/elements';
	import MoveEntriesForm from './MoveEntriesForm.svelte';
	import EntryDrag from './EntryDrag.svelte';
	import DeskDrawing from './DeskDrawing.svelte';
	import DayDrop from './DayDrop.svelte';
	import { ContainedAutoScroller } from './contained-auto-scroller.js';

	let {
		store,
		summary,
		organization,
		today,
		bare = false,
		justAdded = $bindable(),
		actions,
		footer
	}: {
		store: WorkLogStore;
		summary: MonthSummary;
		today: string;
		organization?: string;
		/** The entry just saved, tinted once and then cleared, so it does not tint again later. */
		justAdded?: string;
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

	/**
	 * The entry in the edit form, which opens over the page: a side panel from `md` and a bottom
	 * drawer on a phone, as a detail view opens. The list under it stays as it was, so nothing in the
	 * page moves or scrolls to make room for the form.
	 */
	let editing = $state<string | undefined>();
	/** Apart from `editing`, so the form keeps its entry while the panel slides shut. */
	let editOpen = $state(false);
	const editingEntry = $derived(store.data.entries.find((entry) => entry.id === editing));
	const wide = new MediaQuery('min-width: 48rem');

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

	const dayFormat = new Intl.DateTimeFormat('en', {
		weekday: 'short',
		day: 'numeric',
		month: 'short'
	});

	/** The entry being dragged, and the drop zone it is over. */
	let dragging = $state<string | undefined>();
	let over = $state<string | undefined>();
	const draggingEntry = $derived(store.data.entries.find((entry) => entry.id === dragging));

	const sensors = [
		// Only the handle starts a drag, so it can start at once rather than after a long press.
		PointerSensor.configure({ activationConstraints: () => undefined }),
		KeyboardSensor
	];

	const clientIndex = $derived(new Map(store.data.clients.map((client, i) => [client.id, i])));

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

	/**
	 * Where the list stops in the height it is given, beside the form or on a page of one column:
	 * the last day with its heading in view, how many of its entries can be used, how many of the
	 * month's entries are cut or out of view, and the height of the fade over the cut one. Unset where every day fits.
	 */
	let cut = $state<{ day: number; entries: number; more: number; fade: number }>();

	/** Finds where the list is cut, again whenever the list, a day in it or the room for them changes. */
	function countFitting(list: HTMLOListElement) {
		// Read so the count is taken again as days come and go.
		void days;
		const rows = [...list.querySelectorAll<HTMLElement>(':scope > [data-day]')];
		function count() {
			const top = list.getBoundingClientRect().top;
			const end = (element: HTMLElement) => element.getBoundingClientRect().bottom - top;
			// The footer shows only while days are cut, so its height is room the days could have.
			const footer = list.parentElement?.querySelector<HTMLElement>('[data-slot="card-footer"]');
			const room = list.clientHeight + 0.5;
			const left = rows
				.filter((row) => !row.matches('[data-carried]'))
				.reduce((left, row) => left - row.offsetHeight, room + (footer?.offsetHeight ?? 0));
			const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
			// Room for the month's name, a day's heading and the first lines of its work.
			carry = left >= 8 * rem;
			if (rows.every((row) => end(row) <= room + (footer?.offsetHeight ?? 0))) {
				cut = undefined;
				return;
			}
			// Each day's heading, then its entries, in the order they are read.
			const pieces = rows.flatMap((row, day) =>
				[...row.querySelectorAll<HTMLElement>(':scope > div, :scope > ul > li')].map(
					(element, index) => ({ element, day, entry: index - 1 })
				)
			);
			const first = pieces.findIndex((piece) => end(piece.element) > room);
			if (first === -1) {
				cut = undefined;
				return;
			}
			const { element, day, entry } = pieces[first];
			const start = end(element) - element.offsetHeight;
			// A cut entry stays in use while its first line, with its handle and menu, is in view.
			const inUse = entry !== -1 && start + 36 <= room ? 1 : 0;
			cut = {
				day: entry === -1 ? day - 1 : day,
				entries: entry === -1 ? Infinity : entry + inUse,
				more: pieces
					.slice(first)
					.filter((piece) => piece.entry !== -1 && !rows[piece.day].hasAttribute('data-carried'))
					.length,
				fade: Math.min(96, Math.max(40, room - start))
			};
		}
		const observer = new ResizeObserver(count);
		observer.observe(list);
		for (const row of rows) observer.observe(row);
		return () => observer.disconnect();
	}

	/** A day under the cut shows through the fade or not at all, so nothing in it can be used. */
	const dayCut = (index: number) => cut !== undefined && index > cut.day;
	/** The same for the entries of the last day in view whose first line is cut or out of view. */
	const entryCut = (day: number, entry: number) => day === cut?.day && entry >= cut.entries;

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

	/** A day's drop zone, rather than the band that opens the days between two others. */
	const isDay = (id: unknown) => !String(id).startsWith('gap:');

	/** The day a drop zone stands for: a band with only one day in it stands for that day. */
	function dropDate(id: string) {
		if (isDay(id)) return id;
		const empty = gaps[id.slice('gap:'.length)];
		return empty?.length === 1 ? empty[0].date : undefined;
	}

	const formatDay = (date: string) => dayFormat.format(parseIsoDate(date));

	/** A day without its month, like "Wed 18", for a list too narrow for the date beside the total. */
	function shortDay(date: string) {
		const parts = dayFormat.formatToParts(parseIsoDate(date));
		const part = (type: string) => parts.find((p) => p.type === type)?.value;
		return `${part('weekday')} ${part('day')}`;
	}

	type DragEvent<K extends keyof DragDropEventHandlers> = Parameters<
		Required<DragDropEventHandlers>[K]
	>[0];

	/** Dragging a ticked entry takes the others ticked with it. */
	function dragGroup(id: string) {
		return selected.includes(id) ? selectedHere : [id];
	}
	/** Everything going with the drag, so the rest of the group can fade where it is. */
	const draggedIds = $derived(dragging ? dragGroup(dragging) : []);

	const plugins: ComponentProps<typeof DragDropProvider>['plugins'] = (defaults) => [
		...defaults
			.filter((plugin) => plugin !== Accessibility && plugin !== Feedback)
			// In a drawer or panel, holding an entry at an edge scrolls the list and not the page behind.
			.map((plugin) => (bare && plugin === AutoScroller ? ContainedAutoScroller : plugin)),
		// The list sorts the entry into its new day as it lands, so it never flies back to where it was.
		Feedback.configure({ dropAnimation: null }),
		Accessibility.configure({
			screenReaderInstructions: {
				draggable:
					'To move this entry to another day, press space, then the arrow keys to move it there, and space again to drop it. Press escape to cancel.'
			},
			announcements: {
				dragstart: () =>
					draggedIds.length > 1 ? `Picked up ${draggedIds.length} entries.` : 'Picked up.',
				dragover: ({ operation: { target } }: DragEvent<'onDragOver'>) => {
					const date = target && dropDate(String(target.id));
					return date ? `Over ${formatDay(date)}.` : undefined;
				},
				dragend: ({ operation: { target }, canceled }: DragEvent<'onDragEnd'>) => {
					const date = target && dropDate(String(target.id));
					return canceled || !date ? 'Put back.' : `Dropped on ${formatDay(date)}.`;
				}
			}
		})
	];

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

<!--
	A day's date on one line. In a list under 15rem, where "Wed, Nov 18" does not fit beside the day's
	total, it drops the month, which the month control above the list names. Screen readers still read
	the whole date.
-->
{#snippet dayName(date: string)}
	<span class="font-medium whitespace-nowrap tabular-nums">
		<span class="@max-[15rem]/entries:sr-only">{formatDay(date)}</span>
		<span class="@min-[15rem]/entries:hidden" aria-hidden="true">{shortDay(date)}</span>
	</span>
{/snippet}

{#snippet gap(above: string, empty: DaySummary[], hidden: ClassValue = '')}
	{const band = $derived(`gap:${above}`)}
	{const open = $derived(over === band || empty.some((day) => day.date === over))}
	<DayDrop date={band} disabled={false} priority={3} pointer>
		{#snippet children(bandZone)}
			<li class={['relative', hidden]}>
				<!--
					A band over the line between two days, reaching into the rows on either side. Dragging
					onto it opens the days with nothing logged that go there, and it grows with them.
				-->
				<div {@attach bandZone.attach} class="absolute inset-x-0 -top-5 -bottom-5"></div>
				<div
					class={[
						'grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none',
						open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
					]}
				>
					<ol class="overflow-hidden">
						{#each empty as day (day.date)}
							<DayDrop date={day.date} disabled={false} priority={4} pointer>
								{#snippet children(dayZone)}
									<li
										{@attach dayZone.attach}
										class={[
											'flex items-baseline justify-between gap-3 border-b bg-muted/50 py-2.5 pr-14 pl-16 text-sm transition-colors @max-[20rem]/entries:pr-4',
											(dayZone.isDropTarget || dropDate(over ?? '') === day.date) &&
												'bg-primary/10 outline-2 -outline-offset-2 outline-primary outline-dashed'
										]}
									>
										<h3>{@render dayName(day.date)}</h3>
										<span class="whitespace-nowrap tabular-nums">
											<span class="font-semibold">0</span>{#if day.expected}<span
													class="text-muted-foreground"
												>
													{` / ${formatHours(day.expected)}`}
												</span>{/if}
											h
										</span>
									</li>
								{/snippet}
							</DayDrop>
						{/each}
					</ol>
				</div>
			</li>
		{/snippet}
	</DayDrop>
{/snippet}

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
			{sensors}
			{plugins}
			onDragStart={({ operation: { source } }) =>
				(dragging = source ? String(source.id) : undefined)}
			onDragOver={({ operation: { target } }) => (over = target ? String(target.id) : undefined)}
			onDragEnd={({ operation: { source, target }, canceled }) => {
				const date = target && dropDate(String(target.id));
				if (!canceled && source && date) drop(String(source.id), date);
				dragging = undefined;
				over = undefined;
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
				{@attach countFitting}
				class={[
					'flex min-h-0 flex-1 flex-col *:shrink-0',
					dragging ? 'overflow-y-auto' : 'overflow-clip'
				]}
				style:mask-image={cut && !dragging
					? `linear-gradient(to bottom, black calc(100% - ${cut.fade}px), transparent)`
					: undefined}
			>
				{#if gaps['']}
					{@render gap('', gaps[''])}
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
					<DayDrop
						date={day.date}
						disabled={!draggingEntry || day.date === draggingEntry.date || dayCut(index)}
					>
						{#snippet children(dropZone)}
							{const isCarried = $derived(index >= monthDays.length)}
							<li
								{@attach dropZone.attach}
								data-day={day.date}
								data-carried={isCarried ? '' : undefined}
								inert={dayCut(index)}
								class={[
									'relative border-b transition-colors last:border-b-0',
									isCarried && 'text-muted-foreground',
									dropZone.isDropTarget
										? 'bg-primary/5 outline-2 -outline-offset-2 outline-primary'
										: isCarried && 'bg-muted'
								]}
							>
								<!--
										The day's total lines up with each entry's hours, as their sum: in a list under
										20rem, that is the column under the entries' menus.
									-->
								<div
									class={[
										'relative flex items-baseline justify-between gap-3 py-1.5 pr-14 pl-16 text-sm @max-[20rem]/entries:pr-4',
										!isCarried && 'border-b bg-muted/50'
									]}
								>
									{const ids = $derived(day.entries.map((entry) => entry.id))}
									{const count = $derived(ids.filter((id) => selected.includes(id)).length)}
									<Checkbox
										class="absolute top-1/2 left-10 -translate-y-1/2"
										checked={count === ids.length}
										indeterminate={count > 0 && count < ids.length}
										onCheckedChange={(checked) => select(ids, checked)}
										aria-label="Select every entry on {dayFormat.format(parseIsoDate(day.date))}"
									/>
									<div class="flex min-w-0 items-baseline gap-2">
										<h3 class="min-w-0">
											{@render dayName(day.date)}
											{#if day.kind === 'holiday'}
												<!--
														Only that it is one, which is why the day has no hours to reach. Its name
														can run to a dozen words, and wrapped the heading onto a second line.
													-->
												<span class="ml-1.5 text-muted-foreground">
													Holiday{#if day.name}<span class="sr-only">: {day.name}</span>{/if}
												</span>
											{/if}
										</h3>
									</div>
									<span class="whitespace-nowrap tabular-nums">
										<span class="font-semibold">
											{formatHours(day.logged)}
										</span>{#if day.expected}<span class="text-muted-foreground">
												{` / ${formatHours(day.expected)}`}
											</span>{/if}
										h
									</span>
								</div>

								<ul class="divide-y divide-border/60">
									{#each day.entries as entry, entryIndex (entry.id)}
										{const client = $derived(store.client(entry.clientId))}
										<EntryDrag id={entry.id}>
											{#snippet children(drag)}
												<EntryRow
													{@attach drag.attach}
													{entry}
													{organization}
													client={{
														name: client?.name ?? 'Unknown client',
														color: clientColor(client, clientIndex.get(entry.clientId) ?? 0),
														logo: client?.logo
													}}
													rate={entry.rate !== undefined && client
														? formatMoney(entry.rate, client.currency)
														: undefined}
													pastMidnight={startsPastMidnight({ day: day.worked, entry })}
													inert={entryCut(index, entryIndex)}
													class={[
														entry.id === justAdded && 'just-added',
														drag.isDragging && 'rounded-md bg-card ring-1 ring-border',
														drag.isDragging &&
															(draggedIds.length > 1
																? // Cards stacked behind the one in hand, for the others going with it.
																	'shadow-[5px_5px_0_-1px_var(--card),5px_5px_0_0_var(--border),10px_10px_0_-1px_var(--card),10px_10px_0_0_var(--border),0_10px_15px_-3px_rgb(0_0_0/0.1)]'
																: 'shadow-lg'),
														!drag.isDragging &&
															draggedIds.includes(entry.id) &&
															'opacity-40 transition-opacity'
													]}
													onanimationend={() => (justAdded = undefined)}
													selected={selected.includes(entry.id)}
													onselectedchange={(checked) => select([entry.id], checked)}
													onedit={() => edit(entry.id)}
													onmove={() => (moving = [entry.id])}
													onremove={() => (removing = entry.id)}
												>
													{#snippet handle()}
														<Button
															variant="ghost"
															size="icon"
															{@attach drag.attachHandle}
															data-vaul-no-drag
															class="relative size-7 cursor-grab touch-none text-muted-foreground after:absolute after:-inset-y-1.5 after:-right-1 after:-left-2 hover:bg-transparent hover:text-foreground active:cursor-grabbing"
														>
															<GripVertical aria-hidden="true" />
															<span class="sr-only">Drag to another day</span>
														</Button>
														{#if drag.isDragging && draggedIds.length > 1}
															<span
																class="absolute -top-2.5 -left-1.5 rounded-full bg-primary px-1.5 text-xs leading-5 font-semibold text-primary-foreground tabular-nums"
																aria-hidden="true"
															>
																{draggedIds.length}
															</span>
														{/if}
													{/snippet}
												</EntryRow>
											{/snippet}
										</EntryDrag>
									{/each}
								</ul>
							</li>
						{/snippet}
					</DayDrop>
					{#if gaps[day.date]}
						{@render gap(day.date, gaps[day.date]!, dayCut(index) ? 'invisible' : '')}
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

{#snippet editForm()}
	<!--
		Not dragged with the drawer: the form's time bar is dragged itself. The form fills the drawer
		and scrolls its own fields. The drawer already pads its foot; the side panel does not.
	-->
	<div class={['flex min-h-0 flex-1 flex-col px-4', wide.current && 'pb-4']} data-vaul-no-drag>
		{#if editingEntry}
			<EntryForm
				clients={clientChoices({
					clients: store.data.clients,
					clientId: editingEntry.clientId
				})}
				colorOf={(client) => clientColorIn(store.data.clients, client)}
				{organization}
				entry={editingEntry}
				fill
				entries={store.data.entries}
				tasks={taskNames(store.data)}
				onhidetask={(text) => store.hideTask(text)}
				date={editingEntry.date}
				onsave={(changes) => {
					if (editing) store.updateEntry({ ...changes, id: editing });
					editOpen = false;
				}}
				oncancel={() => (editOpen = false)}
			/>
		{/if}
	</div>
{/snippet}

{#if wide.current}
	<Sheet.Root bind:open={editOpen}>
		<Sheet.Content side="right" class="w-full gap-0 sm:max-w-md">
			<Sheet.Header>
				<Sheet.Title>Edit entry</Sheet.Title>
				<Sheet.Description>
					{editingEntry ? formatDay(editingEntry.date) : ''}
				</Sheet.Description>
			</Sheet.Header>
			{@render editForm()}
		</Sheet.Content>
	</Sheet.Root>
{:else}
	<!-- Inside the full log's drawer it is a drawer nested in that one. -->
	{const DrawerRoot = $derived(bare ? Drawer.NestedRoot : Drawer.Root)}
	<DrawerRoot bind:open={editOpen}>
		<Drawer.Content class="data-[vaul-drawer-direction=bottom]:max-h-[97%]">
			<!-- One line, as a second pushed Save off an installed iPhone Duo's folded screen. -->
			<Drawer.Header class="flex-row items-baseline gap-2.5">
				<Drawer.Title class="text-lg leading-6 font-semibold">Edit entry</Drawer.Title>
				<Drawer.Description>
					{editingEntry ? formatDay(editingEntry.date) : ''}
				</Drawer.Description>
			</Drawer.Header>
			{@render editForm()}
		</Drawer.Content>
	</DrawerRoot>
{/if}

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
