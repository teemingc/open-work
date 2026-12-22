<script lang="ts">
	import { updated } from '$app/state';
	import { fade } from 'svelte/transition';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { X } from '@lucide/svelte';

	let dismissed = $state(false);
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

{#if updated.current && !dismissed}
	<!--
		Over the page rather than in it, so what you are reading or typing does not move when it appears,
		and above the work log's month control (--floating-control), which it otherwise covered.
	-->
	<div
		role="status"
		out:fade={{ duration: 150 }}
		class="pointer-events-none fixed inset-x-0 bottom-[calc(1rem+var(--floating-control,0px)+env(safe-area-inset-bottom))] z-40 flex justify-center px-4"
	>
		<div
			class="pointer-events-auto flex animate-in items-center gap-2 rounded-xl border bg-card py-2.5 pr-2.5 pl-4 text-sm shadow-raised duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] fade-in-0 slide-in-from-bottom-2"
		>
			<span class="mr-1">A new version is available.</span>
			<!-- Both buttons are drawn 28px tall, quiet beside the page's own, and reach 40px to the touch. -->
			<Button
				variant="outline"
				size="sm"
				class="relative min-h-7 px-2.5 py-0.5 after:absolute after:-inset-x-1 after:-inset-y-2 pointer-coarse:min-h-7"
				disabled={updating}
				onclick={update}
			>
				<!-- Over the label rather than beside it, so the button keeps its width and the notice its place. -->
				{#if updating}<Spinner class="absolute inset-0 m-auto" />{/if}
				<span class={[updating && 'invisible']}>Reload to update</span>
			</Button>
			<!-- Not once it is updating: the page would still reload after the notice had gone. -->
			<Button
				variant="ghost"
				size="icon-sm"
				class="relative size-7 text-muted-foreground after:absolute after:-inset-x-1.5 after:-inset-y-2 pointer-coarse:size-7"
				disabled={updating}
				onclick={() => (dismissed = true)}
			>
				<X />
				<span class="sr-only">Dismiss</span>
			</Button>
		</div>
	</div>
{/if}
