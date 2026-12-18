<script lang="ts">
	import { refCells, refKey, refUrl, type WorkRef } from '#lib/worklog.js';
	import { CircleDot, GitPullRequest, ShieldAlert } from '@lucide/svelte';

	let {
		refs,
		organization
	}: {
		/** Everything worked on in one repository. */
		refs: Exclude<WorkRef, { kind: 'task' }>[];
		organization?: string;
	} = $props();

	const ICONS = { pr: GitPullRequest, issue: CircleDot, advisory: ShieldAlert };

	/** Each kind together, in the order the kinds were first logged. */
	const sorted = $derived([...Map.groupBy(refs, (ref) => ref.kind).values()].flat());
	const repository = $derived(refCells({ ref: refs[0], organization })[0]);
</script>

<!--
	Two cells of the entry's grid: the repository once, then everything worked on in it, straight
	after the longest repository name in the entry. Each has its icon and a column of one width, as
	many columns as the room allows: one on a phone, so each is on a line of its own, and several in
	a wide list, where they line up as a table.
-->
<span class="min-w-0 wrap-break-word text-muted-foreground">{repository}</span>
<span class="grid min-w-0 grid-cols-[repeat(auto-fill,5rem)] gap-x-3 gap-y-1 @lg/entries:gap-y-0.5">
	{#each sorted as ref (refKey(ref))}
		{const Icon = $derived(ICONS[ref.kind])}
		<!-- "PR" and "#19548" of "PR #19548": the icon says the first, which screen readers still read. -->
		{const [name, label] = $derived(refCells({ ref, organization })[1].split(' '))}
		<!-- An advisory's id is as long as three numbers, and takes a line. -->
		<span class={['flex min-w-0 items-start gap-1.5', ref.kind === 'advisory' && 'col-span-full']}>
			<span class="flex h-lh w-3.5 shrink-0 items-center justify-center">
				<Icon size={14} class="text-muted-foreground" aria-hidden="true" />
			</span>
			<!-- eslint-disable svelte/no-navigation-without-resolve -- external site -->
			<a
				href={refUrl(ref)}
				target="_blank"
				rel="noreferrer"
				class="min-w-0 wrap-break-word tabular-nums hover:underline"
			>
				<span class="sr-only">{name} </span>{label}<span class="sr-only">
					(opens in a new tab)
				</span>
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		</span>
	{/each}
</span>
