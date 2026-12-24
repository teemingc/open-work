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
	import { keepHiddenScroll, restoreReloadScroll, saveScroll } from '#lib/reload-scroll.js';
	import type { WorkLogStore } from '#lib/worklog-store.svelte.js';
	import { clientColorIn } from '#lib/client-colors.js';
	import { onMount, untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import * as Drawer from '#lib/components/ui/drawer/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import { formatHours, toIsoDate } from '#lib/format.js';
	import { today as currentDay } from '#lib/today.js';
	import DayList from './DayList.svelte';
	import MonthCharts from './MonthCharts.svelte';
	import MonthGrid from './MonthGrid.svelte';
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
	// The month the page opened in is shown when the address names none. Following the clock here
	// swapped a month being read for an empty new one at midnight on its last day.
	const openedIn = monthOf(toIsoDate(new Date()));
	const month = $derived.by(() => {
		const requested = page.url.searchParams.get('month');
		return requested && /^\d{4}-(0[1-9]|1[0-2])$/.test(requested) ? requested : openedIn;
	});
	const summary = $derived(summarizeMonth({ data: store.data, month, today }));
	const current = $derived(month === monthOf(today));
	const monthName = $derived(
		new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(
			new Date(`${month}-01T00:00:00`)
		)
	);
	/** New entries default to today in this month, else its first day. */
	const defaultDate = $derived(current ? today : `${month}-01`);
	const clients = $derived(activeClients(store.data.clients));
	/**
	 * Whether there is a log to show: a client to log for, or entries left from clients since
	 * archived. Every month then has the same cards, whatever it holds, so the page is as tall in
	 * one month as the next and stays where it is scrolled to when the month changes.
	 */
	const started = $derived(clients.length > 0 || store.data.entries.length > 0);
	/** The clients with time anywhere in the log. */
	const loggedFor = $derived(new Set(store.data.entries.map((entry) => entry.clientId)));
	/**
	 * Whether anything has been logged, in any month. The month's charts wait for it: under a log
	 * with a client and no entry yet, they were four empty cards, with every working day gone by
	 * drawn red.
	 */
	const hasLog = $derived(loggedFor.size > 0);
	/**
	 * Whether the days' chart splits its hours between clients: with more than one still worked for,
	 * or archived with time in the log, whatever the month, so its card is as tall in each.
	 */
	const split = $derived(
		store.data.clients.filter((client) => !client.archived || loggedFor.has(client.id)).length > 1
	);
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

	let entryForm = $state<EntryForm>();
	/** The day chosen in the full log, for the form once the drawer or panel over it has closed. */
	let logNext: string | undefined;

	function logOn(date: string) {
		if (page.state.allDays) {
			logNext = date;
			history.back();
		} else entryForm?.logOn(date);
	}

	/** Goes to the form when a day was chosen, where closing otherwise returns to the link. */
	function afterAllDays(event: Event) {
		if (!logNext) return;
		event.preventDefault();
		entryForm?.logOn(logNext);
		logNext = undefined;
	}

	onMount(restoreReloadScroll);

	const pace = $derived(monthPace({ data: store.data, summary, today }));
	/**
	 * Under the pace chart's title: what the rest of the month asks of each working day, what a
	 * month that is over averaged on one, or the working days of one still to come. None repeats the
	 * hours in the card above. Every month has a line, so the chart under it is no higher in one
	 * month than in another.
	 */
	const paceNote = $derived.by(() => {
		const working = (days: number) => `${days} working ${days === 1 ? 'day' : 'days'}`;
		const aDay = (hours: number) => `${formatHours(Math.round(hours * 10) / 10)} h`;
		const days = Math.max(1, summary.workingDays);
		if (month > monthOf(today)) {
			return `${working(summary.workingDays)} of ${aDay(summary.expected / days)}`;
		}
		if (!current) {
			return `${aDay(summary.logged / days)} a working day, over ${working(summary.workingDays)}`;
		}
		if (pace.remaining > 0 && pace.workingDaysLeft > 0) {
			return (
				`${formatHours(pace.neededPerDay)} h a day, ${working(pace.workingDaysLeft)} left` +
				(pace.daysOffToTake > 0 ? ' after days off' : '')
			);
		}
		// Nothing is left to ask of a day: the hours are in or days off cover them, or the days are gone.
		return pace.remaining === 0 ? "The month's hours are covered" : 'No working days left';
	});
</script>

<svelte:window onpagehide={saveScroll} />
<svelte:document onvisibilitychange={keepHiddenScroll} />

<!--
	Where the log is kept is the foot of the page's first card, under the button that adds to it: Log
	it, or Add a client before there is one. It is one place at every width. After the page title it
	went beside the title or under it by the room in the row, four ways between a phone and a desktop.
-->
{#snippet kept()}
	<!--
		A row as tall as the card footer link and down to the card's bottom edge as it is, so its rule
		and text line up with View full work log in the card beside it.
	-->
	<Card.Footer class="-mb-(--card-padding) min-h-[calc(3.5rem+1px)] border-t py-2 [.border-t]:pt-2">
		<DriveSyncStatus {sync} />
	</Card.Footer>
{/snippet}

<div class="flex flex-col gap-4 md:gap-6">
	<!--
		The month control floats at the foot of the window at every width, so the month can be changed
		from anywhere down the page and the control is where it was after the change, however short
		the month it changed to. On a desktop it was in the title's row, with a second one docked
		beside the Work row once the title had scrolled away: a change to a month with no entries
		brought the title back, and the control went from one side of the window to the other.

		On a window as short as a phone held sideways, at 368px of height, it stays at the end of the
		title's row, where a floating bar would take a ninth of the window, and wraps under the title
		and fills the row where the text is too large.
	-->
	<header class="flex flex-wrap items-center gap-x-3 gap-y-2">
		<h1 class="min-w-0 flex-[9999_1_12rem]">Work log</h1>
		<div class="month-control flex grow">
			<MonthPicker path="/worklog" {month} current={monthOf(today)} label={monthName} />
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
				</Empty.Header>
				<Empty.Content>
					<Button href={resolve('/settings/clients')}>Add a client</Button>
				</Empty.Content>
			</Empty.Root>
			{@render kept()}
		</Card.Root>
	{/if}

	<!--
		Logging comes first, so the form is in reach as the page opens, with what you log showing up just
		below it. Where there is room the form takes a column of its own beside the days, which widens
		with the page from 20rem to 24rem rather than stepping from one to the other, and scrolls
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
				'@2xl/main:grid-cols-[clamp(20rem,37.5%,24rem)_minmax(0,1fr)] @7xl/main:grid-cols-[minmax(0,20rem)_minmax(0,1fr)_minmax(0,24rem)] @7xl/main:grid-rows-[auto_1fr]'
		]}
	>
		{#if clients.length > 0}
			<div class="min-w-0 @2xl/main:col-span-2 @7xl/main:col-span-1 @7xl/main:col-start-3">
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
						bind:this={entryForm}
						{clients}
						colorOf={(client) => clientColorIn(store.data.clients, client)}
						organization={settings.organization}
						tasks={taskNames(store.data)}
						onhidetask={(text) => store.hideTask(text)}
						entries={store.data.entries}
						date={defaultDate}
						clientId={githubClient?.id}
						onsave={(entry) => (justAdded = store.addEntry(entry).id)}
					/>
				</Card.Content>
				{@render kept()}
			</Card.Root>
		{/if}
		<!--
			The days logged. Beside the form they take its height and no more, so the column ends level
			with the form: the card shows the days that fit and fades at its edge, with the rest a link away, and the charts
			stay a short scroll away. Where the page is one column the card has a height of its own, the
			same in every month: as tall as its newest two days, it was 640px in one month and 495px in
			the next, and the charts under it moved by the difference when the month changed.
		-->
		{#if started}<div
				class={[
					'relative h-128 min-w-0',
					clients.length > 0 &&
						'@2xl/main:h-auto @2xl/main:self-stretch @7xl/main:col-start-2 @7xl/main:row-span-2 @7xl/main:row-start-1'
				]}
			>
				<div class="absolute inset-0 flex flex-col gap-4 md:gap-6">
					<DayList
						{store}
						{summary}
						{today}
						organization={settings.organization}
						bind:justAdded
						onlog={clients.length > 0 ? logOn : undefined}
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
						{#snippet footer(when, more)}
							<CardFooterLink
								href="{resolve('/worklog')}?month={month}"
								onclick={showAllDays}
								class={when}
							>
								<span class="flex min-w-0 flex-wrap items-baseline gap-x-2">
									View full work log
									{#if more > 0}
										<span class="font-normal text-muted-foreground tabular-nums">
											{more} more {more === 1 ? 'entry' : 'entries'}
										</span>
									{/if}
								</span>
							</CardFooterLink>
						{/snippet}
					</DayList>
				</div>
			</div>{/if}
		<!--
			Pace and take-home share a row, so their cards end level, or stack in the month's column.
			A month with nothing logged keeps them, and the two charts under them, once the log has an
			entry in any month: left out, the page was 1400px shorter in such a month, and the window was
			scrolled back up it.
		-->
		{#if hasLog}
			<div
				class={[
					'grid min-w-0 grid-cols-1 gap-4 md:gap-6 @4xl/main:grid-cols-[3fr_2fr]',
					// Beside the form and the days; with no client there is no form, and the row stays a row.
					clients.length > 0 &&
						'@2xl/main:col-span-2 @7xl/main:col-span-1 @7xl/main:col-start-3 @7xl/main:grid-cols-1'
				]}
			>
				<MonthCharts chart="pace" {summary} clients={store.data.clients} {today} note={paceNote} />
				<TakeHome data={store.data} {summary} {today} />
			</div>
		{/if}
	</div>

	<!--
		The hours each day take the width their thirty bars need, with each client's share beside the
		chart. The same days by week are a card of their own, beside the bars only where
		that leaves their card the 720px that sets the split beside the chart, and under them otherwise.
	-->
	{#if hasLog}
		<div
			class="grid min-w-0 grid-cols-1 gap-4 md:gap-6 @[68.5rem]/main:grid-cols-[minmax(0,1fr)_21.5rem]"
		>
			<MonthCharts chart="daily" {summary} clients={store.data.clients} {today} {split} />
			<MonthGrid {summary} hoursPerDay={store.data.hoursPerDay} {today} />
		</div>
	{/if}
</div>

{#snippet allDays()}
	<!-- The list runs edge to edge under the month's name: the drawer or panel is its frame. -->
	<div class="min-h-0 flex-1 overflow-y-auto">
		<DayList
			{store}
			{summary}
			{today}
			organization={settings.organization}
			onlog={clients.length > 0 ? logOn : undefined}
			bare
		/>
	</div>
{/snippet}

<!--
	Every day of the month, where the page shows only the newest: a side panel from `md`, and on a
	phone a drawer that opens partway up, leaving the page's figures in view, and is dragged up to
	the full height or down to close. Closing either goes back in the history, which is what opened it.
-->
{#if wide.current}
	<Sheet.Root bind:open={() => !!page.state.allDays, (open) => !open && history.back()}>
		<Sheet.Content side="right" class="w-full gap-0 sm:max-w-xl" onCloseAutoFocus={afterAllDays}>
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
		fadeFromIndex={0}
		bind:activeSnapPoint={drawerSnap}
		onOpenChange={(open) => open && (drawerSnap = DRAWER_SNAPS[0])}
	>
		<Drawer.Content
			class="h-full data-[vaul-drawer-direction=bottom]:max-h-[97%]"
			onCloseAutoFocus={afterAllDays}
		>
			<Drawer.Header>
				<Drawer.Title>{monthName}</Drawer.Title>
				<Drawer.Description class="sr-only">Every day logged this month</Drawer.Description>
			</Drawer.Header>
			{@render allDays()}
		</Drawer.Content>
	</Drawer.Root>
{/if}

<style>
	@media (min-height: 30rem) {
		.month-control {
			position: fixed;
			inset-inline: 0;
			bottom: calc(1rem + env(safe-area-inset-bottom));
			z-index: 30;
			anchor-name: --month-control;
			margin-inline: auto;
			width: fit-content;
			/* As wide as its longest month, so the arrows stay under the pointer from month to month. */
			min-width: 12.25rem;
			border-radius: var(--radius-md);
			/* Heavier than a raised card's, so the control reads as over the fields it passes. */
			box-shadow:
				0 10px 24px -8px rgb(12 39 100 / 0.32),
				0 2px 6px -2px rgb(12 39 100 / 0.16);
		}
		/* From where the month is written out in full. */
		@media (min-width: 40rem) {
			.month-control {
				min-width: 15.5rem;
			}
		}
		/*
			The page ends a floating control's height below its footer, so the footer's links scroll
			clear of the control: at the end of the page it lay over Privacy and GitHub.
		*/
		:global {
			/* At the screen's foot the grid of months opens upwards, so the caret points up. */
			.month-control [data-month-caret] {
				rotate: 180deg;
			}
			/* The update tab stands on the control: at its height where it cannot be an anchor. */
			:root:has(.month-control) {
				--update-tab-lift: calc(3.625rem + env(safe-area-inset-bottom));
				--update-tab-foot: 0px;
			}
			#main:has(.month-control) + footer {
				/* The body already keeps the home indicator's room below it. */
				padding-bottom: 4rem;
			}
		}
	}
</style>
