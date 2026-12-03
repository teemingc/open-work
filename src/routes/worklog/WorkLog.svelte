<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { fetchActivity, GitHubError } from '#lib/github.js';
	import CardFooterLink from '#lib/components/CardFooterLink.svelte';
	import DriveSyncStatus from '#lib/components/DriveSyncStatus.svelte';
	import { driveSync } from '#lib/drive-sync.svelte.js';
	import {
		activeClients,
		monthDates,
		monthOf,
		monthPace,
		monthProjection,
		summarizeMonth,
		taskNames,
		unloggedItems
	} from '#lib/worklog.js';
	import {
		CircleAlert,
		CircleCheck,
		GitPullRequest,
		TriangleAlert,
		UserRoundPlus
	} from '@lucide/svelte';
	import type { Settings } from '#lib/settings.js';
	import { keepReloadScroll } from '#lib/reload-scroll.js';
	import type { WorkLogStore } from '#lib/worklog-store.svelte.js';
	import { onMount, untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import * as Drawer from '#lib/components/ui/drawer/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import { formatHours } from '#lib/format.js';
	import { today as currentDay } from './today.js';
	import DayList from './DayList.svelte';
	import MonthCharts from './MonthCharts.svelte';
	import MonthPace from './MonthPace.svelte';
	import TakeHome from './TakeHome.svelte';
	import EntryForm from '#lib/components/EntryForm.svelte';
	import MonthPicker from '#lib/components/MonthPicker.svelte';

	let { data }: { data: { settings: Settings; store: WorkLogStore } } = $props();

	const settings = $derived(data.settings);
	// The same store for the page's whole life, so it is read once, not tracked.
	const store = untrack(() => data.store);
	const sync = driveSync(store);

	const today = $derived(currentDay());
	const month = $derived.by(() => {
		const requested = page.url.searchParams.get('month');
		return requested && /^\d{4}-(0[1-9]|1[0-2])$/.test(requested) ? requested : monthOf(today);
	});
	const summary = $derived(summarizeMonth({ data: store.data, month, today }));
	const current = $derived(month === monthOf(today));
	/** Whether the month has a take-home card to sit beside its pace. */
	const hasTakeHome = $derived(monthProjection({ data: store.data, summary, today }) !== undefined);
	const monthName = $derived(
		new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(
			new Date(`${month}-01T00:00:00`)
		)
	);
	/** New entries default to today in this month, else its first day. */
	const defaultDate = $derived(current ? today : `${month}-01`);
	const clients = $derived(activeClients(store.data.clients));
	/** Whether the month has entries, which it can with no client left to log for. */
	const hasEntries = $derived(store.data.entries.some((entry) => monthOf(entry.date) === month));
	const githubClient = $derived(clients.find((client) => client.openCollective) ?? clients[0]);

	/** The entry just saved from the form, which the list tints until the tint fades. */
	let justAdded = $state<string>();

	let fetching = $state(false);
	let message = $state<{ tone: 'ok' | 'warn' | 'error'; text: string } | undefined>();

	async function importFromGitHub() {
		if (!settings.githubUsername || !githubClient) return;
		fetching = true;
		message = undefined;
		try {
			const dates = monthDates(month);
			const { entries, coversPeriod } = await fetchActivity({
				username: settings.githubUsername,
				token: settings.githubToken,
				organization: settings.organization,
				repositories: settings.repositories,
				startDate: dates[0],
				endDate: dates.at(-1)!
			});

			const added = unloggedItems({ entries: store.data.entries, found: entries });
			for (const { date, ref } of added) {
				store.addItems({ date, clientId: githubClient.id, items: [ref] });
			}

			const summaryText =
				added.length === 0
					? 'Everything GitHub found is already logged.'
					: `Added ${added.length} ${added.length === 1 ? 'item' : 'items'} for ${githubClient.name}, without times. Edit an entry to add its hours.`;
			message = coversPeriod
				? { tone: 'ok', text: summaryText }
				: {
						tone: 'warn',
						text: `${summaryText} GitHub only keeps your latest 300 events, so the start of the month may be missing.`
					};
		} catch (error) {
			message = {
				tone: 'error',
				text: error instanceof GitHubError ? error.message : 'Could not reach GitHub.'
			};
		} finally {
			fetching = false;
		}
	}

	/**
	 * Days shown where the page is one column: the newest two, so the month's charts are a short
	 * scroll away. Beside the form, the list shows the days that fit its height. The rest of the
	 * month opens in a sheet.
	 */
	const RECENT_DAYS = 2;

	/** A bottom drawer on phones and a side panel from `md`, as a detail view opens. */
	const wide = new MediaQuery('min-width: 48rem');

	/**
	 * Where the phone's drawer rests, as parts of the window's height: most of it, with a strip of the
	 * page left above to show what it opened over, then all of it. At 0.6 it showed three days of
	 * November on a split-view phone, too few to read a month by.
	 */
	const DRAWER_SNAPS = [0.85, 1];
	let drawerSnap = $state<number | string | null>(DRAWER_SNAPS[0]);

	/**
	 * The sheet opens as an entry in the history, without leaving the page, so going back closes
	 * it, as a swipe back on a phone would expect.
	 */
	function showAllDays(event: MouseEvent) {
		event.preventDefault();
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved path plus a query string
		void goto(`${resolve('/worklog')}?month=${month}`, { shallow: true, state: { allDays: true } });
	}

	onMount(() => {
		const scroll = keepReloadScroll();
		scroll.restore();
		return scroll.stop;
	});

	const { neededPerDay } = $derived(monthPace({ data: store.data, summary, today }));
	/** What the rest of the month asks of each working day, beside the pace chart's title. */
	const paceNote = $derived(
		!current || summary.remaining === 0 || summary.workingDaysLeft === 0
			? undefined
			: `${formatHours(neededPerDay)} h a day, ${summary.workingDaysLeft} working ${summary.workingDaysLeft === 1 ? 'day' : 'days'} left`
	);
</script>

<div class="flex flex-col gap-4 md:gap-6">
	<!--
		The month control sits at the right edge of the title's row, and where the log is kept on a row
		of its own under the title: it is true of the whole log, the form and every month, not of the
		days listed. Where the row is too narrow or the text too large for title and control, the
		control wraps under the title and fills the row.

		On a phone held upright the control floats at the foot of the window instead, so the month can
		be changed from anywhere down the page: wrapped under the title at 359px, it parted the title
		from the status. The status then takes the control's place at the end of the title's row, on
		two lines where one does not fit, because under the title it left the right half of both rows
		empty. Where even that does not fit, it goes under the title. Sideways, at 368px of height, the control stays in the title's row, where a floating bar
		would take a ninth of the window.
	-->
	<header class="flex flex-wrap items-center gap-x-3 gap-y-2">
		<h1 class="grow-9999">Work log</h1>
		<div class="month-control flex grow">
			<MonthPicker path="/worklog" {month} current={monthOf(today)} label={monthName} />
		</div>
		<div class="kept basis-full">
			<DriveSyncStatus {sync} />
		</div>
	</header>

	{#if store.saveError}
		<Alert.Root variant="destructive">
			<CircleAlert />
			<Alert.Title>Your latest change was not saved</Alert.Title>
			<Alert.Description>
				{store.saveError} Download a backup from Settings, under Data, before closing this tab.
			</Alert.Description>
		</Alert.Root>
	{/if}

	{#if message}
		<p
			role={message.tone === 'error' ? 'alert' : 'status'}
			class="flex items-start gap-1.5 text-sm {message.tone === 'error'
				? 'text-destructive'
				: message.tone === 'warn'
					? 'text-warning'
					: 'text-status-paid'}"
		>
			{#if message.tone === 'error'}<CircleAlert
					size={15}
					class="mt-0.5 shrink-0"
				/>{:else if message.tone === 'warn'}<TriangleAlert
					size={15}
					class="mt-0.5 shrink-0"
				/>{:else}<CircleCheck size={15} class="mt-0.5 shrink-0" />{/if}
			{message.text}
		</p>
	{/if}

	<!--
		With no client there is nothing to log for, so the page is the one step that starts it, at the
		page's width like the year's empty page. The paragraph that said so sat over a Days logged card
		20rem wide, in the corner of a page 1460px wide. Days logged for clients since archived follow.
	-->
	{#if clients.length === 0}
		<Card.Root>
			<Empty.Root class="p-6 md:p-10">
				<Empty.Header>
					<Empty.Media variant="icon" class="size-12 bg-accent text-accent-foreground">
						<UserRoundPlus class="size-6" aria-hidden="true" />
					</Empty.Media>
					<h2 class="font-display text-2xl font-medium text-(--heading)">
						Add a client to start logging
					</h2>
					<Empty.Description>
						Who you work for and what an hour costs them, so your hours count towards earnings.
					</Empty.Description>
				</Empty.Header>
				<Empty.Content>
					<Button href={resolve('/settings/clients')}>Add a client</Button>
				</Empty.Content>
			</Empty.Root>
		</Card.Root>
	{/if}

	<!--
		Logging comes first, so the form is in reach as the page opens, with what you log showing up just
		below it. Where there is room the form takes a column of its own beside the days, and scrolls
		with the page: held in view, it rode over the charts under it. The month's pace sits above both, short enough to stay in view with the
		form on a folded phone.

		A page with room for a third column sets the month in it, beside the form and the days: its
		pace card, then its pace chart and take-home. Under them at 1800px, the chart and the table were
		cut off by the window's end while a third of the window stood empty at each side.
	-->
	<div
		class={[
			'grid grid-cols-1 items-start gap-4 md:gap-6',
			clients.length > 0 &&
				'@4xl/main:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] @5xl/main:grid-cols-[minmax(0,24rem)_minmax(0,1fr)] @7xl/main:grid-cols-[minmax(0,20rem)_minmax(0,1fr)_minmax(0,24rem)] @7xl/main:grid-rows-[auto_1fr]'
		]}
	>
		{#if clients.length > 0}
			<div class="min-w-0 @4xl/main:col-span-2 @7xl/main:col-span-1 @7xl/main:col-start-3">
				<MonthPace {summary} data={store.data} {today} {current} />
			</div>
		{/if}
		{#if clients.length > 0}
			<Card.Root class="@7xl/main:col-start-1 @7xl/main:row-span-2 @7xl/main:row-start-1">
				<Card.Header>
					<Card.Title>Log time</Card.Title>
				</Card.Header>
				<Card.Content>
					<EntryForm
						{clients}
						organization={settings.organization}
						tasks={taskNames(store.data)}
						onhidetask={(text) => store.hideTask(text)}
						entries={store.data.entries}
						date={defaultDate}
						clientId={githubClient?.id}
						onsave={(entry) => (justAdded = store.addEntry(entry).id)}
					/>
				</Card.Content>
			</Card.Root>
		{/if}
		<!--
			The days logged. Beside the form they take its height and no more, so the column ends level
			with the form: the card shows the days that fit, with the rest a link away, and the charts
			stay a short scroll away.
		-->
		{#if clients.length > 0 || hasEntries}<div
				class={[
					'min-w-0',
					clients.length > 0 &&
						'@4xl/main:relative @4xl/main:self-stretch @7xl/main:col-start-2 @7xl/main:row-span-2 @7xl/main:row-start-1'
				]}
			>
				<div
					class={[
						'flex flex-col gap-4 md:gap-6',
						clients.length > 0 && '@4xl/main:absolute @4xl/main:inset-0'
					]}
				>
					<DayList
						{store}
						{summary}
						{today}
						organization={settings.organization}
						limit={RECENT_DAYS}
						bind:justAdded
					>
						{#snippet actions()}
							<!--
							Without a username there is nothing to add from; it is set in Settings, under Connections.
							Left off phones, where it would be a bare icon.
						-->
							{#if settings.githubUsername}
								<Button
									variant="outline"
									size="sm"
									class="max-sm:hidden"
									onclick={importFromGitHub}
									disabled={fetching || !githubClient}
								>
									{#if fetching}<Spinner />{:else}<GitPullRequest />{/if}
									Add from GitHub
								</Button>
							{/if}
						{/snippet}
						{#snippet footer(when)}
							<CardFooterLink
								href="{resolve('/worklog')}?month={month}"
								onclick={showAllDays}
								class={when}
							>
								View full work log
							</CardFooterLink>
						{/snippet}
					</DayList>
				</div>
			</div>{/if}
		<!--
			Pace and take-home share a row, so their cards end level, or stack in the month's column.
		-->
		{#if summary.logged > 0}
			<div
				class={[
					'grid min-w-0 grid-cols-1 gap-4 md:gap-6',
					hasTakeHome && '@4xl/main:grid-cols-[3fr_2fr]',
					// Beside the form and the days; with no client there is no form, and the row stays a row.
					clients.length > 0 &&
						'@4xl/main:col-span-2 @7xl/main:col-span-1 @7xl/main:col-start-3 @7xl/main:grid-cols-1'
				]}
			>
				<MonthCharts chart="pace" {summary} clients={store.data.clients} {today} note={paceNote} />
				<TakeHome data={store.data} {summary} {today} />
			</div>
		{/if}
	</div>

	<!-- The hours each day take the full width, which their thirty bars need, with each client's share beside the chart. -->
	{#if summary.logged > 0}
		<MonthCharts chart="daily" {summary} clients={store.data.clients} {today} />
	{/if}
</div>

{#snippet allDays()}
	<!-- The list runs edge to edge under the month's name: the drawer or panel is its frame. -->
	<div class="min-h-0 flex-1 overflow-y-auto">
		<DayList {store} {summary} {today} organization={settings.organization} bare />
	</div>
{/snippet}

<!--
	Every day of the month, where the page shows only the newest: a side panel from `md`, and on a
	phone a drawer that opens partway up, leaving the page's figures in view, and is dragged up to
	the full height or down to close. Closing either goes back in the history, which is what opened it.
-->
{#if wide.current}
	<Sheet.Root bind:open={() => !!page.state.allDays, (open) => !open && history.back()}>
		<Sheet.Content side="right" class="w-full gap-0 sm:max-w-xl">
			<Sheet.Header>
				<Sheet.Title>{monthName}</Sheet.Title>
				<Sheet.Description class="sr-only">Every day logged this month</Sheet.Description>
			</Sheet.Header>
			{@render allDays()}
		</Sheet.Content>
	</Sheet.Root>
{:else}
	<Drawer.Root
		bind:open={() => !!page.state.allDays, (open) => !open && history.back()}
		snapPoints={DRAWER_SNAPS}
		bind:activeSnapPoint={drawerSnap}
		onOpenChange={(open) => open && (drawerSnap = DRAWER_SNAPS[0])}
	>
		<Drawer.Content class="h-full data-[vaul-drawer-direction=bottom]:max-h-[97%]">
			<Drawer.Header>
				<Drawer.Title>{monthName}</Drawer.Title>
				<Drawer.Description class="sr-only">Every day logged this month</Drawer.Description>
			</Drawer.Header>
			{@render allDays()}
		</Drawer.Content>
	</Drawer.Root>
{/if}

<style>
	@media (max-width: 39.99rem) and (min-height: 30rem) {
		/*
			The status shares the title's row as a note of two lines at most, 10.5rem wide whatever it
			says, so it does not move between rows as its words change. Where the row has no room for
			that beside the title it goes under it, at the row's width: squeezed beside the title in a
			row of 222px, it broke into three lines of a word each.

			The status takes the room the title leaves, not the title, and sits at the end of it, so it
			is on one line where the row has room for one: held to 10.5rem in a row of 513px, it took
			two lines beside 190px of empty row.
		*/
		header h1 {
			flex-grow: 0;
		}
		.kept {
			display: flex;
			flex: 1 1 10.5rem;
			text-wrap: balance;
		}
		/*
			Under the title it starts where the title does, so only beside it does it go to the end:
			from 19.75rem of row, which is the title's 8.5rem, the gap and the note's 10.5rem.
		*/
		@container main (min-width: 19.75rem) {
			.kept {
				justify-content: flex-end;
			}
		}
		.month-control {
			position: fixed;
			inset-inline: 0;
			bottom: calc(1rem + env(safe-area-inset-bottom));
			z-index: 30;
			margin-inline: auto;
			width: fit-content;
			border-radius: var(--radius-md);
			/* Heavier than a raised card's, so the control reads as over the fields it passes. */
			box-shadow:
				0 10px 24px -8px rgb(12 39 100 / 0.32),
				0 2px 6px -2px rgb(12 39 100 / 0.16);
		}
		/*
			The page ends a floating control's height below its footer, so the footer's links scroll
			clear of the control: at the end of the page it lay over Privacy and GitHub.
		*/
		:global {
			#main:has(.month-control) + footer {
				padding-bottom: calc(4rem + env(safe-area-inset-bottom));
			}
		}
	}
</style>
