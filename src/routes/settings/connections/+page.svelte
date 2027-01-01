<script lang="ts">
	import SettingsSkeleton from '#lib/components/SettingsSkeleton.svelte';
	import { openWorkLogWithSettings } from '#lib/open-work-log.js';
	import ConnectionsSettings from './ConnectionsSettings.svelte';
</script>

<svelte:head>
	<title>Connections · Settings · Open Work</title>
	<meta property="og:title" content="Connections · Settings · Open Work" />
	<meta name="description" content="Connect Open Collective, Google Drive and GitHub." />
	<meta property="og:description" content="Connect Open Collective, Google Drive and GitHub." />
</svelte:head>

<!-- The settings live with the work log in this browser's IndexedDB, so the server sends skeletons in their place. -->
<svelte:boundary>
	<ConnectionsSettings data={await openWorkLogWithSettings()} />

	{#snippet pending()}
		<SettingsSkeleton
			label="Loading connections"
			heights={['h-18 @lg/settings:h-14', 'h-23', 'h-64']}
		/>
	{/snippet}
</svelte:boundary>
