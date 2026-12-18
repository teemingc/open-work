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
	Two cells of the entry's grid: the repository, then its numbers straight after the longest
	repository name in the entry, so the numbers of every repository start at one edge. Each kind
	of work has a line of numbers behind its icon.
-->
<span class="min-w-0 wrap-break-word text-muted-foreground">{repository}</span>
<span class="flex min-w-0 flex-col">
	{#each kinds as [kind, items] (kind)}
		{const Icon = $derived(ICONS[kind])}
		<span class="flex min-w-0 items-start gap-1.5">
			<span class="flex h-lh w-3.5 shrink-0 items-center justify-center">
				<Icon size={14} class="text-muted-foreground" aria-hidden="true" />
			</span>
			<span class="flex min-w-0 flex-wrap gap-x-2.5 tabular-nums">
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
		</span>
	{/each}
</span>
