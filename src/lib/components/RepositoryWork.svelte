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

	const kinds = $derived(Map.groupBy(refs, (ref) => ref.kind));
	const repository = $derived(refCells({ ref: refs[0], organization })[0]);
</script>

<!--
	A ledger line: the repository at the left, a dotted leader, and its numbers at the right, beside
	the entry's hours. Each kind of work has a line of numbers behind its icon, and numbers that do
	not fit the line carry on under it, still at the right.
-->
<span class="flex min-w-0 flex-1 items-baseline gap-x-2">
	<span class="max-w-[60%] min-w-0 shrink-0 wrap-break-word text-muted-foreground">
		{repository}
	</span>
	<span
		class="min-w-3 flex-1 -translate-y-1 border-b border-dotted border-muted-foreground/50"
		aria-hidden="true"
	></span>
	<span class="flex min-w-0 flex-col items-end">
		{#each kinds as [kind, items] (kind)}
			{const Icon = $derived(ICONS[kind])}
			<span class="flex flex-wrap items-center justify-end gap-x-2.5 tabular-nums">
				<Icon size={14} class="-mr-1 text-muted-foreground" aria-hidden="true" />
				{#each items as ref (refKey(ref))}
					<!-- "PR" and "#19548" of "PR #19548": the icon says the first, which screen readers still read. -->
					{const [name, label] = $derived(refCells({ ref, organization })[1].split(' '))}
					<!-- eslint-disable svelte/no-navigation-without-resolve -- external site -->
					<a
						href={refUrl(ref)}
						target="_blank"
						rel="noreferrer"
						class="whitespace-nowrap hover:underline"
					>
						<span class="sr-only">{name} </span>{label}<span class="sr-only">
							(opens in a new tab)
						</span>
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				{/each}
			</span>
		{/each}
	</span>
</span>
