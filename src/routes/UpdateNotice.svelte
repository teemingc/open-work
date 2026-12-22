<script lang="ts">
	import { updated } from '$app/state';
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
	<!--
		A tab at the foot of the window, like the Work tab at the head: it stands on the screen's edge,
		or on the work log's month control, so it covers no more of the page than its own label and
		needs no way to dismiss it.
	-->
	<div class="update-tab">
		<p class="sr-only" role="status">A new version is available.</p>
		<div class="tab">
			<button
				type="button"
				class="relative flex h-9 items-center rounded-t-lg px-4 text-sm font-medium text-accent-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none pointer-coarse:h-10"
				disabled={updating}
				onclick={update}
			>
				<!-- Over the label rather than beside it, so the tab keeps its width. -->
				{#if updating}<Spinner class="absolute inset-0 m-auto" />{/if}
				<span class={['flex items-center gap-2', updating && 'invisible']}>
					<!-- The dot that marks Settings when it needs you. -->
					<span class="size-2 rounded-full bg-attention" aria-hidden="true"></span>
					<span class="label">Reload to update</span>
				</span>
			</button>
		</div>
	</div>
{/if}

<style>
	.update-tab {
		position: fixed;
		inset-inline: 0;
		/* Under the month control, so the tab rises from behind it. */
		z-index: 20;
		display: flex;
		justify-content: center;
		pointer-events: none;
		/* Where the control cannot be an anchor, the work log gives its height. */
		bottom: var(--update-tab-lift, 0px);
	}
	@supports (bottom: anchor(top)) {
		.update-tab {
			bottom: anchor(--month-control top, 0px);
		}
	}

	.tab {
		position: relative;
		pointer-events: auto;
		border-radius: var(--radius-lg) var(--radius-lg) 0 0;
		background: var(--color-accent);
		/* On the screen's edge the tab runs down behind the home indicator. */
		padding-bottom: var(--update-tab-foot, env(safe-area-inset-bottom));
		animation: rise 250ms cubic-bezier(0.23, 1, 0.32, 1) backwards;
	}

	/* Curves where the tab meets what it stands on, as under the header's Work tab. */
	.tab::before,
	.tab::after {
		content: '';
		position: absolute;
		bottom: 0;
		width: 0.5rem;
		height: 0.5rem;
	}
	.tab::before {
		left: -0.5rem;
		background: radial-gradient(
			circle at 0 0,
			transparent 0.5rem,
			var(--color-accent) calc(0.5rem + 0.5px)
		);
	}
	.tab::after {
		right: -0.5rem;
		background: radial-gradient(
			circle at 100% 0,
			transparent 0.5rem,
			var(--color-accent) calc(0.5rem + 0.5px)
		);
	}

	@media (hover: hover) {
		button:hover .label {
			text-decoration: underline;
			text-underline-offset: 3px;
		}
	}

	@keyframes rise {
		from {
			translate: 0 100%;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.tab {
			animation-name: appear;
		}
		@keyframes appear {
			from {
				opacity: 0;
			}
		}
	}

	/* The footer's links scroll clear of the tab, which otherwise lay over Privacy and GitHub. */
	:global(:root:has(.update-tab) #main + footer) {
		margin-bottom: 2.5rem;
	}
</style>
