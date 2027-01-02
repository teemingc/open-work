<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import EntryRow from '#lib/components/EntryRow.svelte';
	import type { DaySummary } from '#lib/calendar.js';
	import { clientColor, clientColorIn } from '#lib/client-colors.js';
	import { formatHours, formatMoney } from '#lib/format.js';
	import type { WorkLogStore } from '#lib/worklog-store.svelte.js';
	import { startsPastMidnight, type WorkLogEntry } from '#lib/worklog.js';
	import { GripVertical } from '@lucide/svelte';
	import DayDrop from './DayDrop.svelte';
	import DayName, { formatDay } from './DayName.svelte';
	import EntryDrag from './EntryDrag.svelte';

	let {
		store,
		day,
		organization,
		carried,
		droppable,
		cut,
		usable,
		selected,
		draggedIds,
		justAdded,
		onselect,
		onedit,
		onmove,
		onremove,
		onanimationend
	}: {
		store: WorkLogStore;
		/** The day, with its work in the order done and its entries in the order shown. */
		day: DaySummary & { worked: WorkLogEntry[]; entries: WorkLogEntry[] };
		organization?: string;
		/** From the month before, listed under this month's days. */
		carried: boolean;
		/** Whether the entry being dragged can land here. */
		droppable: boolean;
		/** Under where the list is cut: shows through the fade or not at all, so nothing in it can be used. */
		cut: boolean;
		/** How many of its entries can be used, the rest having their first line cut or out of view. */
		usable: number;
		/** Entries ticked for moving together. */
		selected: string[];
		/** Everything going with the drag, so the rest of the group can fade where it is. */
		draggedIds: string[];
		/** The entry to tint once. */
		justAdded?: string;
		onselect: (ids: string[], checked: boolean) => void;
		onedit: (id: string) => void;
		onmove: (id: string) => void;
		onremove: (id: string) => void;
		onanimationend: () => void;
	} = $props();

	const ids = $derived(day.entries.map((entry) => entry.id));
	const count = $derived(ids.filter((id) => selected.includes(id)).length);
</script>

<DayDrop date={day.date} disabled={!droppable || cut}>
	{#snippet children(dropZone)}
		<li
			{@attach dropZone.attach}
			data-day={day.date}
			data-carried={carried ? '' : undefined}
			inert={cut}
			class={[
				'relative border-b transition-colors last:border-b-0',
				carried && 'text-muted-foreground',
				dropZone.isDropTarget
					? 'bg-primary/5 outline-2 -outline-offset-2 outline-primary'
					: carried && 'bg-muted'
			]}
		>
			<!--
				The day's total lines up with each entry's hours, as their sum: in a list under
				20rem, that is the column under the entries' menus.
			-->
			<div
				class={[
					'relative flex items-baseline justify-between gap-3 py-1.5 pr-14 pl-16 text-sm @max-[20rem]/entries:pr-4',
					!carried && 'border-b bg-muted/50'
				]}
			>
				<Checkbox
					class="absolute top-1/2 left-10 -translate-y-1/2"
					checked={count === ids.length}
					indeterminate={count > 0 && count < ids.length}
					onCheckedChange={(checked) => onselect(ids, checked)}
					aria-label="Select every entry on {formatDay(day.date)}"
				/>
				<div class="flex min-w-0 items-baseline gap-2">
					<h3 class="min-w-0">
						<DayName date={day.date} />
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
									color: client
										? clientColorIn(store.data.clients, client)
										: clientColor(undefined, 0),
									logo: client?.logo
								}}
								rate={entry.rate !== undefined && client
									? formatMoney(entry.rate, client.currency)
									: undefined}
								pastMidnight={startsPastMidnight({ day: day.worked, entry })}
								inert={entryIndex >= usable}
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
								{onanimationend}
								selected={selected.includes(entry.id)}
								onselectedchange={(checked) => onselect([entry.id], checked)}
								onedit={() => onedit(entry.id)}
								onmove={() => onmove(entry.id)}
								onremove={() => onremove(entry.id)}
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
