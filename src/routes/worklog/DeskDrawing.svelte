<!-- A quiet desk, for the space under a list too short to fill its card. Decoration only. -->
<svg
	viewBox="0 0 220 120"
	class="h-28 w-auto fill-none stroke-muted-foreground/45 stroke-[1.5]"
	stroke-linecap="round"
	stroke-linejoin="round"
	aria-hidden="true"
>
	<path d="M8 110H212" />

	<!-- A mug, with steam. -->
	<path d="M34 84H60V102A8 8 0 0 1 52 110H42A8 8 0 0 1 34 102Z" class="fill-muted" />
	<path d="M60 89H64A6 6 0 0 1 64 101H60" />
	<path d="M42 76C38 71 46 67 42 61M52 76C48 71 56 67 52 61" class="stroke-muted-foreground/25" />

	<!-- A desk calendar. -->
	<path d="M80 34H138L146 110H72Z" class="fill-muted" />
	<rect x="78" y="30" width="62" height="70" rx="5" class="fill-card" />
	<path d="M78 48H140" />
	<path d="M94 24V35M124 24V35" />
	<g class="fill-muted-foreground/25 stroke-none">
		{#each [58, 70, 82] as y (y)}
			{#each [87, 99, 111, 123] as x (x)}
				<rect {x} {y} width="8" height="8" rx="2" />
			{/each}
		{/each}
	</g>

	<!-- A plant. -->
	<path d="M174 86C174 72 173 62 176 50" />
	<path d="M175 72C162 72 156 64 156 54C168 54 175 61 175 72Z" class="fill-muted" />
	<path d="M175 64C175 52 182 44 194 43C195 55 188 63 175 64Z" class="fill-muted" />
	<path d="M176 50C170 44 170 35 176 28C182 35 182 44 176 50Z" class="fill-muted" />
	<path d="M160 86H190L186 106A5 5 0 0 1 181 110H169A5 5 0 0 1 164 106Z" class="fill-card" />
</svg>
