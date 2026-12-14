<script lang="ts">
	import { cubicOut } from 'svelte/easing';
	import type { TransitionConfig } from 'svelte/transition';
	import type { Contributor } from './contributors';

	let {
		contributors,
		roomFor,
		years,
		ranks,
		otherRanks,
		running,
		partialYear,
		highlighted = $bindable()
	}: {
		/** In order of place, the first drawn darkest. */
		contributors: Contributor[];
		/** Room is kept for these too, so the chart keeps its height when they replace the others. */
		roomFor: Contributor[];
		years: number[];
		/** Each slug's place in each of `years`, `null` in years it contributed nothing. */
		ranks: Map<string, (number | null)[]>;
		/** The places under the other ranking, which room is kept for too. */
		otherRanks: Map<string, (number | null)[]>;
		/** Whether a place is by all given up to each year, rather than in that year alone. */
		running: boolean;
		/** The year still in progress, labelled as such. */
		partialYear: number;
		/** The slug followed, from a line here or a row in the table. */
		highlighted: string | null;
	} = $props();

	/*
	 * Nothing here is measured. Years sit at percentages across the plot and each curve stretches to
	 * fit between two of them, so the chart is drawn right on the server, at any width. Phones get
	 * their own layout of the last five years, which CSS picks by the chart's width.
	 */

	const ROW = 26;
	/** Room above the first place for the years. */
	const TOP = 40;
	/** The lowest place drawn. A line below it leaves the chart until it climbs back. */
	const MAX_PLACE = 20;
	/** Rows a line dips as it fades out of the ranking, or rises as it fades in. */
	const DIP = 2;
	/** Years shown on phones, so each still has room. */
	const PHONE_YEARS = 5;

	const y = (rank: number) => TOP + (rank - 0.5) * ROW;

	/**
	 * Open Collective's navy for the first place, through its bright blue, to a pale blue for the last
	 * drawn, so the eye goes to the top of the table first. Passing through the bright blue keeps
	 * neighbouring places apart: straight from navy to pale blue, the top half all reads as dark.
	 */
	function tint(index: number): string {
		const t = index / Math.max(1, contributors.length - 1);
		if (t <= 0.4)
			return `color-mix(in oklab, var(--primary) ${100 - (t / 0.4) * 100}%, var(--ring))`;
		return `color-mix(in oklab, var(--ring) ${100 - ((t - 0.4) / 0.6) * 100}%, #b3cdfa)`;
	}

	/** The first place drawn thickest, the last thinnest, as a second cue to the order. */
	function weight(index: number): number {
		return 3 - (index / Math.max(1, contributors.length - 1)) * 1.75;
	}

	interface Point {
		/** Across the plot, as a percentage. */
		x: number;
		rank: number;
	}

	interface Line {
		contributor: Contributor;
		color: string;
		weight: number;
		points: Point[];
		/** A smooth step between each pair of years both ranked, broken over years with nothing. */
		steps: { from: Point; to: Point }[];
		/** Where it joins the ranking after a year without a place, rising in from below. */
		entries: Point[];
		/** Where it leaves the ranking before a year without a place, falling out below. */
		exits: Point[];
		/** Its last point: on the last year when ranked then. */
		end: Point | undefined;
		/** Ranked last year and not yet this year, so dashed on to its name as the year runs on. */
		trails: boolean;
		/**
		 * Where its name sits on the last year when unranked then: the free row nearest its place in the
		 * table, so every name lines up in the one column.
		 */
		rest: Point | undefined;
		current: boolean;
	}

	interface Layout {
		name: 'wide' | 'phone';
		years: number[];
		x: (i: number) => number;
		rows: number;
		height: number;
		lines: Line[];
	}

	function layout(name: Layout['name'], shown: number): Layout {
		const visible = years.slice(shown);
		const x = (i: number) => (visible.length > 1 ? (i / (visible.length - 1)) * 100 : 50);
		const lines = contributors
			.map((contributor, index): Line => {
				const all = (ranks.get(contributor.slug)?.slice(shown) ?? []).map((rank) =>
					rank !== null && rank <= MAX_PLACE ? rank : null
				);
				const points = all.flatMap((rank, i) => (rank === null ? [] : [{ x: x(i), rank }]));
				const steps = all.flatMap((rank, i) => {
					const before = all[i - 1];
					return rank === null || before === null || before === undefined
						? []
						: [{ from: { x: x(i - 1), rank: before }, to: { x: x(i), rank } }];
				});
				// A year without a place before this one; this year still has time to give.
				const entries = all.flatMap((rank, i) =>
					rank !== null && all[i - 1] === null ? [{ x: x(i), rank }] : []
				);
				const exits = all.flatMap((rank, i) =>
					rank !== null && all[i + 1] === null && i + 1 < all.length - 1 ? [{ x: x(i), rank }] : []
				);
				const current = all.at(-1) !== null && all.at(-1) !== undefined;
				return {
					contributor,
					color: tint(index),
					weight: weight(index),
					points,
					steps,
					entries,
					exits,
					end: points.at(-1),
					trails: !current && all.length > 1 && all.at(-2) !== null,
					rest: undefined,
					current
				};
			})
			.filter((line) => line.points.length);
		let rows = Math.max(
			1,
			...[...contributors, ...roomFor].flatMap((contributor) =>
				[ranks, otherRanks]
					.flatMap((either) => either.get(contributor.slug)?.slice(shown) ?? [])
					.filter((rank): rank is number => rank !== null && rank <= MAX_PLACE)
			)
		);
		const last = x(visible.length - 1);
		const taken = lines.filter((line) => line.current).map((line) => line.end?.rank);
		for (const line of lines) {
			if (line.current || !line.end) continue;
			// Below before above at the same distance, as those ranked this year come first.
			const place = contributors.indexOf(line.contributor) + 1;
			let rank = place;
			for (let d = 1; taken.includes(rank); d++) {
				rank = [place + d, place - d].find((r) => r >= 1 && !taken.includes(r)) ?? rank;
			}
			taken.push(rank);
			line.rest = { x: last, rank };
			rows = Math.max(rows, rank);
		}
		return { name, years: visible, x, rows, height: TOP + rows * ROW + 8, lines };
	}

	const layouts = $derived([
		layout('wide', 0),
		layout('phone', Math.max(0, years.length - PHONE_YEARS))
	]);

	/**
	 * Follows a line under a mouse or pen. Touch is followed by `scrub` instead: a tap would only flash
	 * the highlight on and off, as it enters and leaves at once.
	 */
	function follow(event: PointerEvent, slug: string) {
		if (event.pointerType !== 'touch') highlighted = slug;
	}
	function unfollow(event: PointerEvent) {
		if (event.pointerType === 'touch') return;
		// Straight onto another line or name, which follows that one: letting go first would flash every
		// line back on in between.
		if (event.relatedTarget instanceof Element && event.relatedTarget.closest('.line, .label'))
			return;
		highlighted = null;
	}

	/** What was followed before a touch, put back if the touch turns out to scroll the page. */
	let beforeTouch: string | null = null;

	/** The line or name under a touch, or `null` for the chart around them. */
	function slugAt(event: PointerEvent): string | null {
		const under = document.elementFromPoint(event.clientX, event.clientY);
		return under?.closest<HTMLElement | SVGElement>('[data-slug]')?.dataset.slug ?? null;
	}

	/**
	 * Follows whatever line or name is under a finger as it slides across the chart, and keeps
	 * following it once the finger lifts, so its places can be read. A touch captures the pointer, so
	 * what is under it is looked up rather than left to `pointerenter`.
	 */
	function scrub(event: PointerEvent) {
		if (event.pointerType !== 'touch') return;
		if (event.type === 'pointerdown') {
			beforeTouch = highlighted;
			const slug = slugAt(event);
			// A second tap on the line followed lets it go.
			highlighted = slug === highlighted ? null : slug;
			return;
		}
		const slug = slugAt(event);
		if (slug) highlighted = slug;
	}

	/** A touch that scrolls the page instead leaves the chart as it was. */
	function cancelScrub(event: PointerEvent) {
		if (event.pointerType === 'touch') highlighted = beforeTouch;
	}

	/**
	 * Until the lines finish opening on the first load. The names wait for them then, and only then:
	 * names that appear when the ranking changes fade in straight away.
	 */
	let intro = $state(true);

	/**
	 * A quick fade for what joins the chart. Kept when motion is reduced: it moves nothing, and without
	 * it lines and names would flash in.
	 */
	const JOIN = 200;

	/**
	 * Fades in what joins the chart. A line fades through the opacity its marks inherit: opacity on
	 * the group would have Chrome paint the stretched curves small and scale them up, blurred.
	 */
	function join(_node: Element, what: 'line' | 'name'): TransitionConfig {
		return {
			duration: JOIN,
			easing: cubicOut,
			css: (t) => (what === 'line' ? `stroke-opacity: ${t}; fill-opacity: ${t}` : `opacity: ${t}`)
		};
	}

	/**
	 * Fades out a line or name that leaves, in half the time one takes to join. Under the other
	 * ranking every line takes another shape, so the old ones fade out as the new fade in, rather
	 * than the chart cutting while the table's rows slide. One on its way out is not followed: a
	 * finger sliding over the chart would otherwise find it above the line taking its place.
	 */
	function leave(node: Element, what: 'line' | 'name'): TransitionConfig {
		const fade = join(node, what);
		return {
			...fade,
			duration: JOIN / 2,
			css: (t, u) => `${fade.css?.(t, u)}; pointer-events: none`
		};
	}

	/** The lines with a name to show, each with where it sits. */
	function named(lines: Line[]): { line: Line; at: Point }[] {
		return lines.flatMap((line) => {
			const at = line.rest ?? line.end;
			return at ? [{ line, at }] : [];
		});
	}

	/**
	 * Fades in a logo that arrives after its name, as it does on a slow connection or for a contributor
	 * new to the chart, rather than letting it pop into the disc. One already loaded shows at once.
	 */
	function fadeInOnLoad(img: HTMLImageElement) {
		if (img.complete) return;
		// `cubicOut`, as the names fade in.
		const fade = () =>
			img.animate([{ opacity: 0 }, {}], {
				duration: JOIN,
				easing: 'cubic-bezier(0.33, 1, 0.68, 1)'
			});
		img.addEventListener('load', fade, { once: true });
		return () => img.removeEventListener('load', fade);
	}

	/** The followed line last, so it is drawn over the others. */
	function inDrawingOrder(lines: Line[]): Line[] {
		return lines.toSorted(
			(a, b) =>
				Number(a.contributor.slug === highlighted) - Number(b.contributor.slug === highlighted)
		);
	}
</script>

<!-- Read in place of the chart, which is hidden from screen readers. -->
<p class="sr-only">
	Each top contributor's place by {running ? 'all given up to each year' : 'the year'}, from {years[0]}
	to {partialYear}. The table below has the figures.
</p>
<div
	class={['race', { intro }]}
	style:--row="{ROW}px"
	aria-hidden="true"
	onpointerdown={scrub}
	onpointermove={scrub}
	onpointercancel={cancelScrub}
>
	{#each layouts as { name, years: shownYears, x, rows, height, lines } (name)}
		<div class={['layout', name, { following: highlighted !== null }]} style:height="{height}px">
			<div class="places">
				{#each { length: rows }, r (r)}
					<span class="place" style:top="{y(r + 1)}px">{r + 1}</span>
				{/each}
			</div>

			<div class="plot">
				{#each shownYears as year, i (year)}
					<span class="year" style:left="{x(i)}%">
						{year}
						{#if year === partialYear}<span class="note">so far</span>{/if}
					</span>
				{/each}

				<svg
					class="lines"
					width="100%"
					{height}
					aria-hidden="true"
					onanimationend={(event) => {
						if (event.target === event.currentTarget) intro = false;
					}}
				>
					{const half = $derived((x(1) - x(0)) / 2)}
					<!--
						Where a line leaves or joins the ranking: a short way below its place, as all the way to
						the bottom would be a spike between two years.
					-->
					{const below = (rank: number) => Math.min(y(rank) + DIP * ROW, height - 8)}
					<!-- Stretched across the gap between two years; the stroke keeps its width. -->
					{#snippet curve({
						from,
						to,
						paint,
						dashed = false
					}: {
						from: [number, number];
						to: [number, number];
						paint?: string;
						dashed?: boolean;
					})}
						<svg
							x="{from[0]}%"
							width="{to[0] - from[0]}%"
							{height}
							viewBox="0 0 1 {height}"
							preserveAspectRatio="none"
							overflow="visible"
						>
							{#each ['hit', 'stroke'] as kind (kind)}
								<path
									d="M0,{from[1]} C0.5,{from[1]} 0.5,{to[1]} 1,{to[1]}"
									class={[kind, { trail: dashed && kind === 'stroke' }]}
									style:stroke={kind === 'stroke' ? paint : undefined}
								/>
							{/each}
						</svg>
					{/snippet}
					{#each shownYears as year, i (year)}
						<line x1="{x(i)}%" x2="{x(i)}%" y1={TOP - 4} y2={height - 8} class="grid" />
					{/each}
					{#each inDrawingOrder(lines) as line (`${running}:${line.contributor.slug}`)}
						{const slug = line.contributor.slug}
						<g
							in:join={'line'}
							out:leave={'line'}
							role="presentation"
							class={['line', { followed: highlighted === slug }]}
							data-slug={slug}
							style:--tint={line.color}
							style:--weight="{line.weight}px"
							onpointerenter={(event) => follow(event, slug)}
							onpointerleave={unfollow}
						>
							<defs>
								<linearGradient id="{name}-{slug}-in">
									<stop offset="0" stop-opacity="0" /><stop offset="1" />
								</linearGradient>
								<linearGradient id="{name}-{slug}-out">
									<stop offset="0" /><stop offset="1" stop-opacity="0" />
								</linearGradient>
							</defs>
							{#each line.steps as { from, to } (from.x)}
								{@render curve({ from: [from.x, y(from.rank)], to: [to.x, y(to.rank)] })}
							{/each}
							<!-- Halfway to the year either side, as LayerChart's bump charts do. -->
							{#each line.entries as point (point.x)}
								{@render curve({
									from: [point.x - half, below(point.rank)],
									to: [point.x, y(point.rank)],
									paint: `url(#${name}-${slug}-in)`
								})}
							{/each}
							{#each line.exits as point (point.x)}
								{@render curve({
									from: [point.x, y(point.rank)],
									to: [point.x + half, below(point.rank)],
									paint: `url(#${name}-${slug}-out)`
								})}
							{/each}
							{#if line.trails && line.end && line.rest}
								<!-- Dashed on to its name, as it has no place yet this year. -->
								{@render curve({
									from: [line.end.x, y(line.end.rank)],
									to: [line.rest.x, y(line.rest.rank)],
									dashed: true
								})}
							{/if}
							{#each line.points as point (point.x)}
								<!-- Sized by attribute, as Safari ignores `r` in CSS. -->
								<circle
									cx="{point.x}%"
									cy={y(point.rank)}
									r={highlighted === slug ? 9 : 3.5}
									class="dot"
								/>
								<text
									x="{point.x}%"
									y={y(point.rank)}
									text-anchor="middle"
									dominant-baseline="central"
									class="dot-rank"
								>
									{point.rank}
								</text>
							{/each}
						</g>
					{/each}
				</svg>

				<!--
					A name stays through a change of ranking and slides to its new place, as its row does in
					the table, so its logo is not loaded again.
				-->
				{#each named(lines) as { line, at } (line.contributor.slug)}
					{const slug = line.contributor.slug}
					<span
						in:join={'name'}
						out:leave={'name'}
						role="presentation"
						class={[
							'label',
							{
								current: line.current,
								followed: highlighted === slug,
								faded: highlighted !== null && highlighted !== slug
							}
						]}
						style:left="{at.x}%"
						style:top="{y(at.rank)}px"
						style:--tint={line.color}
						data-slug={slug}
						onpointerenter={(event) => follow(event, slug)}
						onpointerleave={unfollow}
					>
						<!--
								Its logo where the line reaches this year, a disc in its colour without one. Not lazy:
								the chart opens the page, and a lazy logo waits for layout, so it lands after its name.
							-->
						<span class="logo">
							{#if line.contributor.imageUrl}
								<img src={line.contributor.imageUrl} alt="" {@attach fadeInOnLoad} />
							{/if}
						</span>
						<span class="name">{line.contributor.name}</span>
					</span>
				{/each}
			</div>
		</div>
	{/each}
</div>

<style>
	/* The chart's own width picks the layout, whatever the page around it does. */
	.race {
		container-type: inline-size;
		font-variant-numeric: tabular-nums lining-nums;
		/*
		 * A finger sliding across scrubs the lines, and one sliding up or down still scrolls the page.
		 * Holding a name selects nothing, as it would otherwise on iOS.
		 */
		touch-action: pan-y;
		user-select: none;
		-webkit-touch-callout: none;
	}
	.layout {
		--places: 28px;
		/* Room for names at the end of the lines. */
		--names: 140px;
		position: relative;
		display: grid;
		grid-template-columns: var(--places) 1fr var(--names);
		column-gap: 12px;
	}
	.layout.phone {
		--names: 116px;
		display: none;
	}
	@container (width < 520px) {
		.layout.wide {
			display: none;
		}
		.layout.phone {
			display: grid;
		}
	}
	/*
	 * Narrower than any phone, as in a narrow window, names would leave the plot no room, so only the
	 * logos are kept. The table below names them.
	 */
	@container (width < 240px) {
		.layout.phone {
			--names: 10px;
		}
		.name {
			display: none;
		}
	}

	.places,
	.plot {
		position: relative;
	}
	.place,
	.year,
	.label {
		position: absolute;
		white-space: nowrap;
	}
	.place {
		right: 6px;
		translate: 0 -50%;
		font-family: var(--font-display);
		font-size: 0.6875rem;
		color: var(--muted-foreground);
	}
	.year {
		top: 6px;
		translate: -50% 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		font-family: var(--font-display);
		font-size: 0.8125rem;
		line-height: 1.1;
		color: var(--heading);
	}
	.note {
		font-family: var(--font-serif);
		font-size: 0.6875rem;
		color: var(--muted-foreground);
	}

	.lines {
		position: absolute;
		inset: 0;
		overflow: visible;
	}
	.grid {
		stroke: var(--border);
		stroke-dasharray: 2 3;
	}

	/* Following a line changes at once, with no transition: it tracks the pointer across lines. */
	.line {
		cursor: default;
	}
	.hit,
	.stroke {
		fill: none;
		vector-effect: non-scaling-stroke;
	}
	.hit {
		stroke: transparent;
		stroke-width: 12;
	}
	.stroke {
		stroke: var(--tint);
		stroke-width: var(--weight);
	}
	.dot {
		fill: var(--tint);
		stroke: var(--card);
		stroke-width: 1.5;
	}
	.dot-rank {
		font-family: var(--font-display);
		font-size: 0.625rem;
		fill: var(--primary-foreground);
		opacity: 0;
		pointer-events: none;
	}

	/* Following one line fades the rest, and labels its dots with its place. */
	/*
	 * Faded through each mark's own opacity, not the line's: opacity on the group has Chrome paint a
	 * stretched curve at its tiny internal size and scale it up, blurred.
	 */
	.following .line:not(.followed) .stroke {
		stroke-opacity: 0.25;
	}
	.following .line:not(.followed) .dot {
		fill-opacity: 0.25;
		stroke-opacity: 0.25;
	}
	.followed .stroke {
		stroke-width: 4;
	}
	.followed .dot-rank {
		opacity: 1;
	}

	/* Fades in from, and out to, nothing where a line joins or leaves the ranking. */
	stop {
		stop-color: var(--tint);
	}

	/* Its line dashed on from its last place, fainter than a line still ranked. */
	.trail {
		stroke-width: 1.5;
		stroke-dasharray: 3 4;
		stroke-opacity: 0.6;
	}
	.following .line:not(.followed) .trail {
		stroke-opacity: 0.15;
	}
	.followed .trail {
		stroke-width: 2;
		stroke-opacity: 1;
	}

	/*
	 * Every name sits in the column beside the last year, its logo on the point. One unranked this year
	 * is muted, as it has no place in the race yet.
	 */
	.label {
		display: flex;
		align-items: center;
		gap: 8px;
		/* Centres the logo on the point, and lets the name run into the room kept for it. */
		translate: -10.5px -50%;
		/* Its whole row, so the pointer passes from one name straight to the next without a gap between. */
		height: var(--row);
		max-width: calc(var(--names) + 22px);
		font-size: 0.75rem;
		color: var(--muted-foreground);
	}
	.label.current,
	.label.followed {
		color: var(--foreground);
	}
	.label:not(.current) .logo {
		border-style: dashed;
	}
	.label:not(.current):not(.followed) .logo img {
		opacity: 0.5;
		filter: grayscale(1);
	}
	.label.followed {
		max-width: none;
		font-weight: 600;
	}
	.label.faded {
		opacity: 0.35;
	}
	.name {
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.logo {
		flex: none;
		width: 21px;
		height: 21px;
		overflow: hidden;
		border: 2px solid var(--tint);
		border-radius: 50%;
		background: var(--tint);
	}
	.logo:has(img) {
		background: var(--card);
	}
	.logo img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	/*
	 * The lines open left to right as the page loads, so the years play out in order, and the names
	 * ease in off the end of their lines as the reveal reaches the last column: slow enough to read as
	 * arriving with the lines, where a quick fade reads as a pop once the lines have settled. Only while
	 * the page loads: CSS animations replay whenever an element moves, and lines and names move as the
	 * ranking or the followed line changes. After that, lines and names that join fade in through `in:`
	 * transitions, which play only when they are added, and lines that stay ease to their new colour.
	 */
	@media (prefers-reduced-motion: no-preference) {
		.lines {
			/* Ease in and out, so the years pass at an even pace rather than rushing out and crawling in. */
			animation: reveal 1200ms cubic-bezier(0.45, 0, 0.25, 1) both;
		}
		/* A little before the reveal reaches the last column, about 820ms in at any width. */
		.intro .label {
			animation: appear 450ms cubic-bezier(0.33, 1, 0.68, 1) 740ms backwards;
		}
		/* In and out when the ranking changes, in the time its line takes to fade in under it. */
		.label {
			transition:
				left 200ms cubic-bezier(0.645, 0.045, 0.355, 1),
				top 200ms cubic-bezier(0.645, 0.045, 0.355, 1);
		}
	}
	/*
	 * With motion reduced, the lines and names fade in together, with no wipe or slide. The lines still
	 * end an animation, which ends the intro.
	 */
	@media (prefers-reduced-motion: reduce) {
		.lines,
		.intro .label {
			animation: fade 200ms cubic-bezier(0.33, 1, 0.68, 1) both;
		}
	}
	/* Colours ease whatever the motion setting, as nothing moves. */
	.stroke,
	.dot {
		transition:
			stroke 200ms ease,
			fill 200ms ease;
	}
	.logo {
		transition:
			border-color 200ms ease,
			background-color 200ms ease;
	}
	/*
	 * Past the plot either side, so dots on the first and last years are not cut. The overshoot on the
	 * right is a share of the plot, not a fixed width, so the reveal reaches the last column at the same
	 * moment however wide the plot is, and the names can be timed to it.
	 */
	@keyframes reveal {
		from {
			clip-path: inset(-20px 110% -20px -20px);
		}
		to {
			clip-path: inset(-20px -10% -20px -20px);
		}
	}
	@keyframes fade {
		from {
			opacity: 0;
		}
	}
	/* `transform` rather than `translate`, which places the label. */
	@keyframes appear {
		from {
			opacity: 0;
			transform: translateX(-6px);
		}
	}
</style>
