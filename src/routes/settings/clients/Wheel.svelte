<script lang="ts">
	import { untrack } from 'svelte';

	let {
		id,
		label,
		options,
		value,
		onchange
	}: {
		id: string;
		/** What the wheel sets, for screen readers. */
		label: string;
		/** The name of each option, by its value. */
		options: Record<string, string>;
		value: string;
		onchange: (value: string) => void;
	} = $props();

	const values = $derived(Object.keys(options));

	/** Three rows show, so a row is a third of the wheel at any text size. */
	const rowOf = (wheel: HTMLElement) => wheel.clientHeight / 3;

	/** The wheel's position is what sets the value, however it got there, so this only places it. */
	const turnTo = (wheel: HTMLElement, option: string, behavior: ScrollBehavior) =>
		wheel.scrollTo({ top: values.indexOf(option) * rowOf(wheel), behavior });

	/** Whether the last press was a tap, which turns the wheel. Keys move it at once. */
	let tapped = false;

	function read(wheel: HTMLElement) {
		const option = values[Math.round(wheel.scrollTop / rowOf(wheel))];
		if (option && option !== value) onchange(option);
	}
</script>

<!--
	A wheel like the iOS picker's. It is an ordinary scroll area that snaps to its rows, so a flick
	feels as it does everywhere else on the device. `data-vaul-no-drag` keeps a swipe down on it from
	closing the drawer it is in. With a mouse a row is clicked, as scrolling down the panel over a
	wheel would turn it.
-->
<div
	role="radiogroup"
	tabindex="-1"
	aria-labelledby="{id}-label"
	data-vaul-no-drag
	class="relative h-24 snap-y snap-mandatory [scrollbar-width:none] overflow-y-auto rounded-md [mask-image:linear-gradient(rgb(0_0_0/0.5),black_35%,black_65%,rgb(0_0_0/0.5))] py-8 text-center select-none has-focus-visible:mask-none has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50 has-focus-visible:ring-inset pointer-coarse:h-30 pointer-coarse:overscroll-contain pointer-coarse:py-10 pointer-fine:overflow-y-hidden"
	onscroll={(event) => read(event.currentTarget)}
	onpointerdown={() => (tapped = true)}
	onkeydown={() => (tapped = false)}
	{@attach (wheel) => untrack(() => turnTo(wheel, value, 'instant'))}
>
	<span id="{id}-label" class="sr-only">{label}</span>
	{#each values as option (option)}
		<label
			class="relative flex h-8 cursor-pointer snap-center items-center justify-center font-medium pointer-coarse:h-10"
		>
			<input
				type="radio"
				name={id}
				class="sr-only"
				checked={option === value}
				onchange={(event) => {
					const wheel = event.currentTarget.closest<HTMLElement>('[role=radiogroup]');
					const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
					if (wheel) turnTo(wheel, option, tapped && !still ? 'smooth' : 'instant');
				}}
			/>
			<span class="row">{options[option]}</span>
		</label>
	{/each}
</div>

<style>
	/* Rows tip away from the middle as they scroll, which is what makes it a wheel. */
	@supports (animation-timeline: view()) {
		@media (prefers-reduced-motion: no-preference) {
			.row {
				animation: tip linear both;
				animation-timeline: view(y);
			}
		}
	}
	@keyframes tip {
		from {
			transform: perspective(12rem) rotateX(-65deg) scale(0.85);
		}
		50% {
			transform: none;
		}
		to {
			transform: perspective(12rem) rotateX(65deg) scale(0.85);
		}
	}
</style>
