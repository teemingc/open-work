<script lang="ts">
	import { updated } from '$app/state';
	import { RefreshCw } from '@lucide/svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';

	let updating = $state(false);

	/** How long the button waits for the new service worker before reloading without it. */
	const HAND_OVER_LIMIT = 10_000;

	/**
	 * Tells a new service worker to take over once it has installed, and waits until it has, or
	 * until it answers that it stays waiting because another window is open.
	 */
	function takeOver(worker: ServiceWorker) {
		return new Promise<void>((resolve) => {
			const { port1, port2 } = new MessageChannel();
			port1.onmessage = () => resolve();
			function next() {
				if (worker.state === 'installed') worker.postMessage('skip-waiting', [port2]);
				if (worker.state === 'activated' || worker.state === 'redundant') resolve();
			}
			worker.addEventListener('statechange', next);
			next();
		});
	}

	async function handOver() {
		const registration = await navigator.serviceWorker.getRegistration();
		await registration?.update();
		const worker = registration?.installing ?? registration?.waiting;
		if (worker) await takeOver(worker);
	}

	/**
	 * Hands over to the new version's service worker before reloading. A reload alone leaves it
	 * waiting, and the work log opened offline would still be the old version's.
	 */
	async function update() {
		updating = true;
		// With no service worker, or one slow to arrive, the reload still brings the new version.
		await Promise.race([
			handOver().catch(() => {}),
			new Promise((resolve) => setTimeout(resolve, HAND_OVER_LIMIT))
		]);
		location.reload();
	}
</script>

{#if updated.current}
	<p class="sr-only" role="status">A new version is available.</p>
	<!-- Smaller than the app's name beside it, with a touch area of over 40px. -->
	<Button
		class="relative min-h-7 px-2.5 py-0 after:absolute after:-inset-2 pointer-coarse:min-h-7"
		disabled={updating}
		onclick={update}
	>
		<!-- Over the label rather than beside it, so the button keeps its width. -->
		{#if updating}<Spinner class="absolute inset-0 m-auto" />{/if}
		<span class="sr-only">Reload to update</span>
		<span class={updating ? 'invisible' : undefined} aria-hidden="true">
			<span class="@max-[17rem]/header:hidden">Update</span>
			<RefreshCw class="size-3.5 @min-[17rem]/header:hidden" />
		</span>
	</Button>
{/if}
