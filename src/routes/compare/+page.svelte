<script lang="ts">
	import { page } from '$app/state';
	import Comparison from './Comparison.svelte';
	import { getCompared } from './compare.remote';
	import { parseSlugs } from './comparison';

	const slugs = $derived(parseSlugs(page.url.searchParams.get('c')));
</script>

<!--
	Awaited here, as derived values after a component's top-level `await` stop caching once it
	resolves. One query per collective, so adding one leaves the others as they are.
-->
<Comparison results={await Promise.all(slugs.map((slug) => getCompared(slug)))} />
