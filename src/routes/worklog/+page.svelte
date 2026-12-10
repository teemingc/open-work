<script lang="ts">
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { openedWorkLog, openWorkLogWithSettings } from '#lib/open-work-log.js';
	import WorkLog from './WorkLog.svelte';

	const opened = openedWorkLog();
</script>

<svelte:head>
	<title>Work log · Open Work</title>
	<meta property="og:title" content="Work log · Open Work" />
	<meta name="description" content="Log your hours and keep track of your pace for the month." />
	<meta
		property="og:description"
		content="Log your hours and keep track of your pace for the month."
	/>
</svelte:head>

<!--
	The log lives in this browser's IndexedDB, and the month shown depends on your time zone, so the
	server sends these skeletons and the browser fills them in. A log this tab has already opened is
	drawn without waiting: awaiting it left the navigation open while SvelteKit announced the page,
	and Svelte then worked the month out again on every read, some 345 times for a log of 711 entries.
-->
{#if opened}
	<WorkLog data={opened} />
{:else}
	<svelte:boundary>
		<WorkLog data={await openWorkLogWithSettings()} />

		{#snippet pending()}
			<!-- The page's shape, so it does not jump when the log arrives. -->
			<div class="flex flex-col gap-4 md:gap-6" aria-busy="true">
				<p class="sr-only">Loading your work log</p>
				<!-- As tall as the month name or its buttons, whichever is taller. -->
				<div
					class="flex h-[1.2em] min-h-9.5 items-center justify-between gap-3 text-(length:--h1-size) pointer-coarse:min-h-10.5"
				>
					<Skeleton class="h-9 w-36" />
					<Skeleton class="h-9.5 w-48 sm:w-58 pointer-coarse:h-10.5" />
				</div>
				<!--
					The month's pace, then the form and the days side by side where the page is wide enough,
					and the month in a third column where it has one.
				-->
				<div
					class="grid grid-cols-1 items-start gap-4 md:gap-6 @2xl/main:grid-cols-[clamp(20rem,37.5%,24rem)_minmax(0,1fr)] @7xl/main:grid-cols-[minmax(0,20rem)_minmax(0,1fr)_minmax(0,24rem)]"
				>
					<!-- Its bar over its figures, or beside them where the card is wide. -->
					<Skeleton
						class="h-33.5 w-full rounded-xl @2xl/main:col-span-2 @5xl/main:h-20.5 @7xl/main:col-span-1 @7xl/main:col-start-3 @7xl/main:h-33.5"
					/>
					<!-- The form with its footer, shorter where its fields share rows, and never taller than the window beside the days. -->
					<Skeleton
						class="h-143 w-full rounded-xl @lg/main:h-133 @lg/main:max-sm:h-125 @2xl/main:h-146 @7xl/main:col-start-1 @7xl/main:row-start-1"
					/>
					<!-- The days, at the height their card keeps on a page of one column. -->
					<Skeleton class="h-128 w-full rounded-xl @7xl/main:col-start-2 @7xl/main:row-start-1" />
				</div>
			</div>
		{/snippet}
	</svelte:boundary>
{/if}
