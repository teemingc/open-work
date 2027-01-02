<script lang="ts">
	import * as Drawer from '#lib/components/ui/drawer/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import EntryForm from '#lib/components/EntryForm.svelte';
	import { clientColorIn } from '#lib/client-colors.js';
	import type { WorkLogStore } from '#lib/worklog-store.svelte.js';
	import { clientChoices, taskNames } from '#lib/worklog.js';
	import { MediaQuery } from 'svelte/reactivity';
	import { formatDay } from './DayName.svelte';

	let {
		store,
		id,
		open = $bindable(),
		organization,
		nested
	}: {
		store: WorkLogStore;
		/** The entry to edit, kept while the panel slides shut. */
		id?: string;
		open: boolean;
		organization?: string;
		/** Opened from inside the full log's own drawer. */
		nested: boolean;
	} = $props();

	const entry = $derived(store.data.entries.find((entry) => entry.id === id));
	const wide = new MediaQuery('min-width: 48rem');
</script>

<!--
	Opens over the page: a side panel from `md` and a bottom drawer on a phone, as a detail view
	opens. The list under it stays as it was, so nothing in the page moves or scrolls to make room.
-->
{#snippet editForm()}
	<!--
		Not dragged with the drawer: the form's time bar is dragged itself. The form fills the drawer
		and scrolls its own fields. The drawer already pads its foot; the side panel does not.
	-->
	<div class={['flex min-h-0 flex-1 flex-col px-4', wide.current && 'pb-4']} data-vaul-no-drag>
		{#if entry}
			<EntryForm
				clients={clientChoices({
					clients: store.data.clients,
					clientId: entry.clientId
				})}
				colorOf={(client) => clientColorIn(store.data.clients, client)}
				{organization}
				{entry}
				fill
				entries={store.data.entries}
				tasks={taskNames(store.data)}
				onhidetask={(text) => store.hideTask(text)}
				date={entry.date}
				onsave={(changes) => {
					if (id) store.updateEntry({ ...changes, id });
					open = false;
				}}
				oncancel={() => (open = false)}
			/>
		{/if}
	</div>
{/snippet}

{#if wide.current}
	<Sheet.Root bind:open>
		<Sheet.Content side="right" class="w-full gap-0 sm:max-w-md">
			<Sheet.Header>
				<Sheet.Title>Edit entry</Sheet.Title>
				<Sheet.Description>
					{entry ? formatDay(entry.date) : ''}
				</Sheet.Description>
			</Sheet.Header>
			{@render editForm()}
		</Sheet.Content>
	</Sheet.Root>
{:else}
	<!-- Inside the full log's drawer it is a drawer nested in that one. -->
	{const DrawerRoot = $derived(nested ? Drawer.NestedRoot : Drawer.Root)}
	<DrawerRoot bind:open>
		<Drawer.Content class="data-[vaul-drawer-direction=bottom]:max-h-[97%]">
			<!-- One line, as a second pushed Save off an installed iPhone Duo's folded screen. -->
			<Drawer.Header class="flex-row items-baseline gap-2.5">
				<Drawer.Title class="text-lg leading-6 font-semibold">Edit entry</Drawer.Title>
				<Drawer.Description>
					{entry ? formatDay(entry.date) : ''}
				</Drawer.Description>
			</Drawer.Header>
			{@render editForm()}
		</Drawer.Content>
	</DrawerRoot>
{/if}
