<script lang="ts">
	import { Badge, badgeVariants } from '#lib/components/ui/badge/index.js';
	import { cn } from '#lib/utils.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import { Asterisk, ExternalLink, Users } from '@lucide/svelte';
	import { periodPhrase } from '#lib/chart-format.js';
	import type { IncomeSources } from '#lib/collective-stats.remote.js';
	import { backerStatus, contributionsUrl, type SizeTier } from '#lib/financials.js';

	let {
		backers,
		total,
		stoppedEverywhere,
		now,
		slug,
		money,
		months,
		showShares
	}: {
		/** The top backers, and everyone else together. */
		backers: IncomeSources['backers']['all'];
		/** All that was contributed in these months. */
		total: number;
		/** Whether a top backer who stopped giving here no longer gives to anyone on Open Collective. */
		stoppedEverywhere: (backer: string) => boolean;
		/** When the contributions were fetched, which a backer's status is judged against. */
		now: Date;
		/** The collective. */
		slug: string;
		money: Intl.NumberFormat;
		months: string[];
		/** Says each one's share, for a page with no share panel. */
		showShares: boolean;
	} = $props();

	/** The others' size tiers as recurring and one-off giving, recurring first, each with its totals. */
	function givingGroups(tiers: SizeTier[]) {
		return [true, false]
			.map((recurring) => {
				const group = tiers.filter((tier) => tier.recurring === recurring);
				return {
					recurring,
					tiers: group,
					count: group.reduce((sum, tier) => sum + tier.count, 0),
					amount: group.reduce((sum, tier) => sum + tier.amount, 0)
				};
			})
			.filter((group) => group.tiers.length);
	}

	const percent = new Intl.NumberFormat('en-US', { style: 'percent' });
	const monthYear = new Intl.DateTimeFormat('en', {
		month: 'short',
		year: 'numeric',
		timeZone: 'UTC'
	});

	/**
	 * The top backers, with everyone else as two rows rather than one: the others who gave regularly
	 * and those who gave once or now and then, each in its place by size, so neither hides in a tooltip.
	 */
	const rows = $derived(
		backers
			.flatMap((backer) =>
				backer.slug || !backer.tiers?.length
					? [{ ...backer, recurring: undefined as boolean | undefined }]
					: givingGroups(backer.tiers).map((group) => ({
							...backer,
							name: `${group.count} other ${group.recurring ? 'recurring' : 'one-off'} ${group.count === 1 ? 'contributor' : 'contributors'}`,
							amount: group.amount,
							tiers: group.tiers,
							recurring: group.recurring
						}))
			)
			.sort((a, b) => b.amount - a.amount)
	);
	/** A backer's share of everything contributed in the range: rounded, but never down to a misleading 0%. */
	const shareLabel = (amount: number) => {
		const share = total ? amount / total : 0;
		return amount > 0 && share < 0.01 ? '<1%' : percent.format(share);
	};
	/** The biggest single backer: not the others together, nor a platform passing on many gifts. */
	const biggest = $derived(rows.find((backer) => backer.slug && !backer.channel));
	const topShare = $derived(total && biggest ? biggest.amount / total : 0);

	/** What the asterisk on a Stopped badge means. */
	const STOPPED_EVERYWHERE = 'No longer contributes to anyone on Open Collective';
</script>

<!-- At its own height: stretched to the charts beside it, it ended in blank card. -->
<Card.Root class="@container self-start">
	<Card.Header>
		<Card.Title>Contribution frequency</Card.Title>
		<Card.Description>
			<!-- Says the period first, as every figure below, the others' split included, covers it. -->
			Totals {periodPhrase(months)}.
			<!-- On a collective the share panel shows this, beside the shares it is about. -->
			{#if topShare && showShares}
				The biggest contributed {percent.format(topShare)} of the total.
			{/if}
		</Card.Description>
	</Card.Header>
	<Card.Content>
		<!--
			Two columns on a wide card, still ranked top to bottom, as in the share panel's legend:
			in one, each amount sat a card's width away from its name.
		-->
		<ol class="flex flex-col gap-5 text-sm @3xl:block @3xl:columns-2 @3xl:gap-x-12">
			{#each rows as backer (backer.slug || backer.name)}
				<!--
					A ledger entry: the logo beside the name, which may take as many lines as it needs, and
					the amount at the top right whatever the name does. Shares are left to the share panel,
					except on a fund, which has none.
				-->
				<li
					class="grid break-inside-avoid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-0.5 @3xl:not-last:mb-5"
				>
					{#if backer.slug}
						<!-- Their avatar or logo, as in "Expenses by recipient", or a blank disc without one. The link's `before` reaches back over it and 24px below the name, over the details, so the logo opens the same page and the whole is at least 44px tall to tap. Not above the name: at the top of the second column that part is drawn at the foot of the first, over its last badge. -->
						{#if backer.imageUrl}
							<img
								src={backer.imageUrl}
								alt=""
								class="row-span-2 size-8 rounded-full border bg-card object-cover"
								loading="lazy"
							/>
						{:else}
							<span class="row-span-2 size-8 rounded-full border bg-muted"></span>
						{/if}
						<!-- eslint-disable svelte/no-navigation-without-resolve -- external site -->
						<a
							href={contributionsUrl({ slug, account: backer.slug })}
							target="_blank"
							rel="noreferrer"
							class="relative justify-self-start font-medium text-pretty wrap-break-word before:absolute before:top-0 before:right-0 before:-bottom-6 before:-left-11 hover:underline @xl/main:text-base"
						>
							{backer.name}<!-- Within the text and joined to its last word, so the icon never wraps alone. -->&#8288;<ExternalLink
								class="ml-1.5 inline size-3 align-baseline text-muted-foreground"
							/>
							<span class="sr-only">(opens in a new tab)</span>
						</a>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					{:else}
						<span
							class="row-span-2 flex size-8 items-center justify-center rounded-full bg-muted text-muted-foreground"
						>
							<Users class="size-4" aria-hidden="true" />
						</span>
						<!-- Everyone outside the top backers. The page cannot leave those out, so it lists every contribution in these months. -->
						<!-- eslint-disable svelte/no-navigation-without-resolve -- external site -->
						<a
							href={contributionsUrl({
								slug,
								between: { from: months[0], to: months[months.length - 1] }
							})}
							target="_blank"
							rel="noreferrer"
							class="relative justify-self-start font-medium text-pretty text-muted-foreground before:absolute before:top-0 before:right-0 before:-bottom-6 before:-left-11 hover:text-foreground hover:underline @xl/main:text-base"
						>
							{backer.name}&#8288;<ExternalLink class="ml-1.5 inline size-3 align-baseline" />
							<span class="sr-only">(opens in a new tab)</span>
						</a>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					{/if}
					<span class="flex items-baseline gap-2 tabular-nums">
						<!-- A fund has no share panel, so each entry says its own share. -->
						{#if showShares}
							<span class="text-muted-foreground">{shareLabel(backer.amount)}</span>
						{/if}
						<span class="font-display font-medium text-(--heading) @xl/main:text-base">
							{money.format(backer.amount)}
						</span>
					</span>
					{#if backer.tiers?.length}
						<!-- How many gave how much, and for those who give regularly, what that averages a month. -->
						<div
							class="col-span-2 col-start-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm text-muted-foreground @3xl/main:text-xs"
						>
							<span>
								{backer.tiers
									.map(
										(tier) =>
											`${tier.count} ${
												tier.max === null
													? `contributed ${money.format(tier.min)}+`
													: tier.min === 0
														? `contributed under ${money.format(tier.max)}`
														: `contributed ${money.format(tier.min)}–${money.format(tier.max - 1)}`
											}`
									)
									.join(', ')}
							</span>
							{#if backer.recurring}
								<span class="basis-full">
									<Badge variant="secondary">
										{money.format(backer.amount / months.length)} a month on average
									</Badge>
								</span>
							{/if}
						</div>
					{/if}
					{#if backer.history}
						{const status = $derived(backerStatus({ ...backer.history, now }))}
						{const per = $derived(
							backer.history.frequency === 'MONTHLY'
								? 'month'
								: backer.history.frequency === 'YEARLY'
									? 'year'
									: undefined
						)}
						{const first = $derived(backer.history.first.slice(0, 7))}
						{const active = $derived(months.filter((month) => month >= first).length)}
						<div
							class="col-span-2 col-start-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm text-muted-foreground @3xl/main:text-xs"
						>
							<!-- Shortens to "Oct 2026" or "Mar – May 2026" when the ends share a month or year. -->
							<span>
								{monthYear.formatRange(
									new Date(backer.history.first),
									new Date(backer.history.last)
								)},
							</span>
							<span>
								{backer.history.contributions}
								{backer.history.contributions === 1 ? 'contribution' : 'contributions'}
							</span>
							<!--
								A platform passes on many people's money in batches that Open Collective records as
								one-off, whatever each person chose, so it gets an average per month instead of a
								frequency, counted from its first contribution in these months.
							-->
							<!-- Always on its own line under the dates and the count it describes, so the badges start in one column instead of wherever that text stops. -->
							<span
								class={[
									'flex basis-full flex-wrap items-center gap-x-2 gap-y-1',
									// A platform with no month to average over has no badge, and an empty line would still take its gap.
									backer.channel && !active && 'hidden'
								]}
							>
								{#if backer.channel}
									{#if active}
										<Badge variant="secondary">
											{money.format(backer.amount / active)} a month on average
										</Badge>
									{/if}
								{:else if status === 'Stopped'}
									<!--
										An asterisk when it stopped all its regular giving on Open Collective, not only
										here, which hovering with a mouse or a tap on a phone explains. A plain "Stopped"
										already means here.
									-->
									{#if stoppedEverywhere(backer.slug)}
										<Popover.Root>
											<Popover.Trigger
												openOnHover
												openDelay={200}
												class={cn(badgeVariants({ variant: 'outline' }), 'hover:bg-muted')}
											>
												Stopped<Asterisk class="-ml-0.5 size-2.5!" aria-hidden="true" />
												<span class="sr-only">: {STOPPED_EVERYWHERE}</span>
											</Popover.Trigger>
											<Popover.Content class="w-64 p-3 text-sm" align="start">
												{STOPPED_EVERYWHERE}
											</Popover.Content>
										</Popover.Root>
									{:else}
										<Badge variant="outline">Stopped</Badge>
									{/if}
									{#if per}
										<span class="whitespace-nowrap">
											was {money.format(backer.history.lastAmount)} a {per}
										</span>
									{/if}
								{:else if per}
									<Badge variant="secondary">
										{money.format(backer.history.lastAmount)} a {per}
									</Badge>
								{:else}
									<Badge variant="secondary">
										{backer.history.lastTransfer ? 'Balance transfer' : status}
									</Badge>
								{/if}
							</span>
						</div>
					{/if}
				</li>
			{/each}
		</ol>
	</Card.Content>
</Card.Root>
