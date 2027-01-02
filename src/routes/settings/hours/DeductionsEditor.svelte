<script lang="ts">
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import type { WorkLogStore } from '#lib/worklog-store.svelte.js';
	import { coversYear, deductionChains, yearsToChangeFrom } from '#lib/take-home.js';
	import type { Band, Deduction, DeductionKind } from '#lib/worklog.js';
	import NewBand from './NewBand.svelte';
	import { ArrowDown, ArrowUp, CircleAlert, Trash2 } from '@lucide/svelte';

	let { store, currency }: { store: WorkLogStore; currency: string } = $props();

	const KINDS: Record<DeductionKind, string> = {
		percent: 'Percentage',
		fixed: 'Fixed amount',
		bands: 'Income bands'
	};
	/** What a new year changes in each kind. */
	const TAKES: Record<DeductionKind, string> = {
		percent: 'rate',
		fixed: 'amount',
		bands: 'bands'
	};
	const BASES: Record<Deduction['base'], string> = {
		gross: 'Gross pay',
		remaining: 'What the ones above leave'
	};

	const chains = $derived(deductionChains(store.data.deductions));

	const thisYear = new Date().getFullYear();

	/** The year's version you chose to see, by the id of its chain's first. */
	const chosen = $state<Record<string, string>>({});

	/** The version on show: the one you chose, or else this year's. */
	function shown(chain: Deduction[]): Deduction {
		return (
			chain.find((deduction) => deduction.id === chosen[chain[0].id]) ??
			chain.find((deduction) => coversYear(deduction, thisYear)) ??
			chain[chain.length - 1]
		);
	}

	/** A version just added, whose card is brought into view once the menu that made it has closed. */
	let added = false;

	/** The deduction as stored right now, so quick edits in a row build on each other. */
	function change(deduction: Deduction, patch: Partial<Deduction>) {
		const latest = store.data.deductions.find((other) => other.id === deduction.id) ?? deduction;
		store.updateDeduction({ ...$state.snapshot(latest), ...patch });
	}

	function changeBands(deduction: Deduction, edit: (bands: Band[]) => void) {
		const bands = $state.snapshot(deduction.bands ?? []);
		edit(bands);
		change(deduction, { bands });
	}

	/** A number typed into a field, or `undefined` when it is empty or not a number. */
	function number(event: Event & { currentTarget: HTMLInputElement }): number | undefined {
		const text = event.currentTarget.value.trim();
		const value = Number(text);
		return text && Number.isFinite(value) && value >= 0 ? value : undefined;
	}

	/** The years a deduction is for, or `undefined` when it is for all of them. */
	function yearsLabel({ fromYear, toYear }: Deduction): string | undefined {
		if (fromYear === undefined) return toYear === undefined ? undefined : `${toYear} and earlier`;
		if (toYear === undefined) return `${fromYear} and later`;
		return fromYear === toYear ? `${fromYear} only` : `${fromYear} to ${toYear}`;
	}

	/** What is wrong with a band's top: each has to be above the one before, and only the last can be empty. */
	function bandError({ bands, index }: { bands: Band[]; index: number }): string | undefined {
		const { upTo } = bands[index];
		if (upTo === undefined) {
			return index < bands.length - 1 ? 'Only the last band can be empty.' : undefined;
		}
		const from = index === 0 ? 0 : bands[index - 1].upTo;
		if (from === undefined || upTo > from) return undefined;
		return `Enter more than ${from.toLocaleString('en')}.`;
	}

	/** A version's years in short, to choose it by: the first has no start, so it goes by its end. */
	function shortYears({ fromYear, toYear }: Deduction): string {
		if (fromYear === undefined || toYear === undefined || fromYear === toYear) {
			return String(fromYear ?? toYear);
		}
		return `${fromYear}–${toYear}`;
	}

	/** A percentage typed into a field, kept to at most 100. */
	function percent(event: Event & { currentTarget: HTMLInputElement }): number | undefined {
		const value = number(event);
		return value === undefined ? undefined : Math.min(value, 100);
	}
</script>

{#if chains.length > 0}
	<ul class="space-y-3">
		{#each chains as chain, index (chain[0].id)}
			{const current = $derived(shown(chain))}
			{const label = $derived(yearsLabel(current))}
			<li
				id="{chain[0].id}-deduction"
				tabindex="-1"
				class="@container/card scroll-mt-20 space-y-3 rounded-lg border bg-card p-3"
			>
				{#if chain.length > 1}
					<span id="{chain[0].id}-years" class="sr-only">Year</span>
					<ToggleGroup.Root
						type="single"
						variant="outline"
						size="sm"
						class="flex-wrap"
						aria-labelledby="{chain[0].id}-years"
						bind:value={() => current.id, (id) => id && (chosen[chain[0].id] = id)}
					>
						{#each chain as version (version.id)}
							<ToggleGroup.Item value={version.id}>{shortYears(version)}</ToggleGroup.Item>
						{/each}
					</ToggleGroup.Root>
				{:else if label}
					<Badge variant="secondary">{label}</Badge>
				{/if}
				<!--
					Every year's fields share one place, as tall as the year with the most bands, so nothing on
					the page moves when you choose another.
				-->
				<div class="grid">
					{#each chain as deduction (deduction.id)}
						<div
							class={[
								'col-start-1 row-start-1 min-w-0 space-y-3',
								deduction.id !== current.id && 'invisible'
							]}
						>
							<!-- Every row is the same two halves, so the fields line up down the card. -->
							<div class="grid gap-3 @xl/card:grid-cols-2 @xl/card:items-end">
								<div class="space-y-1.5">
									<Label for="{deduction.id}-name">Name</Label>
									<Input
										id="{deduction.id}-name"
										autocomplete="off"
										value={deduction.name}
										onchange={(event) =>
											store.renameDeduction({
												id: deduction.id,
												name: event.currentTarget.value.trim()
											})}
									/>
								</div>
								<div class="flex flex-wrap items-end gap-1">
									<div class="min-w-36 flex-1 space-y-1.5">
										<Label for="{deduction.id}-kind">Kind</Label>
										<Select.Root
											type="single"
											value={deduction.kind}
											onValueChange={(kind) => change(deduction, { kind: kind as DeductionKind })}
										>
											<Select.Trigger id="{deduction.id}-kind" class="w-full">
												{KINDS[deduction.kind]}
											</Select.Trigger>
											<Select.Content>
												{#each Object.entries(KINDS) as [value, label] (value)}
													<Select.Item {value}>{label}</Select.Item>
												{/each}
											</Select.Content>
										</Select.Root>
									</div>
									<div class="flex">
										<Button
											variant="ghost"
											size="icon"
											disabled={index === 0}
											onclick={() => store.moveDeduction({ id: deduction.id, by: -1 })}
										>
											<ArrowUp size={16} />
											<span class="sr-only">Take {deduction.name || 'this deduction'} earlier</span>
										</Button>
										<Button
											variant="ghost"
											size="icon"
											disabled={index === chains.length - 1}
											onclick={() => store.moveDeduction({ id: deduction.id, by: 1 })}
										>
											<ArrowDown size={16} />
											<span class="sr-only">Take {deduction.name || 'this deduction'} later</span>
										</Button>
										<Button
											variant="ghost"
											size="icon"
											onclick={() => store.removeDeduction(deduction.id)}
										>
											<Trash2 size={16} />
											<span class="sr-only">Remove {deduction.name || 'this deduction'}</span>
										</Button>
									</div>
								</div>
							</div>

							{#if deduction.kind !== 'bands' || index > 0}
								<div class="grid gap-3 @md/card:grid-cols-2 @md/card:items-end">
									{#if deduction.kind === 'percent'}
										<div class="space-y-1.5">
											<Label for="{deduction.id}-rate">Rate (%)</Label>
											<Input
												id="{deduction.id}-rate"
												type="number"
												inputmode="decimal"
												min="0"
												max="100"
												step="0.1"
												class="tabular-nums"
												value={deduction.rate ?? ''}
												onchange={(event) => change(deduction, { rate: percent(event) })}
											/>
										</div>
									{:else if deduction.kind === 'fixed'}
										<div class="space-y-1.5">
											<Label for="{deduction.id}-amount">Each month ({currency})</Label>
											<Input
												id="{deduction.id}-amount"
												type="number"
												inputmode="decimal"
												min="0"
												step="0.01"
												class="tabular-nums"
												value={deduction.amount ?? ''}
												onchange={(event) => change(deduction, { amount: number(event) })}
											/>
										</div>
									{/if}
									{#if index > 0}
										<div class="space-y-1.5">
											<Label for="{deduction.id}-base">Worked out on</Label>
											<Select.Root
												type="single"
												value={deduction.base}
												onValueChange={(base) =>
													change(deduction, { base: base as Deduction['base'] })}
											>
												<Select.Trigger id="{deduction.id}-base" class="w-full">
													{BASES[deduction.base]}
												</Select.Trigger>
												<Select.Content>
													{#each Object.entries(BASES) as [value, label] (value)}
														<Select.Item {value}>{label}</Select.Item>
													{/each}
												</Select.Content>
											</Select.Root>
										</div>
									{/if}
								</div>
							{/if}

							{#if deduction.kind === 'bands'}
								{const bands = $derived(deduction.bands ?? [])}
								<fieldset class="space-y-2">
									<legend class="text-sm font-medium">Bands ({currency})</legend>
									<p id="{deduction.id}-bands-hint" class="text-xs text-muted-foreground">
										Leave the last band's top empty for any amount.
									</p>
									{#each bands as band, bandIndex (bandIndex)}
										{const from = $derived(bandIndex === 0 ? 0 : (bands[bandIndex - 1].upTo ?? 0))}
										{const error = $derived(bandError({ bands, index: bandIndex }))}
										<div
											class="grid grid-cols-[minmax(0,1fr)_4.5rem_auto] items-end gap-2 @md/card:grid-cols-[minmax(0,1fr)_6rem_auto]"
										>
											<div class="space-y-1.5">
												<Label for="{deduction.id}-band-{bandIndex}-up-to" class="font-normal">
													From {from.toLocaleString('en')} up to
												</Label>
												<Input
													id="{deduction.id}-band-{bandIndex}-up-to"
													type="number"
													inputmode="decimal"
													min="0"
													aria-describedby={error
														? `${deduction.id}-band-${bandIndex}-error`
														: `${deduction.id}-bands-hint`}
													aria-invalid={error ? true : undefined}
													class="tabular-nums"
													value={band.upTo ?? ''}
													onchange={(event) => {
														const upTo = number(event);
														changeBands(deduction, (list) => (list[bandIndex].upTo = upTo));
													}}
												/>
											</div>
											<div class="space-y-1.5">
												<Label for="{deduction.id}-band-{bandIndex}-rate" class="font-normal">
													Rate (%)
												</Label>
												<Input
													id="{deduction.id}-band-{bandIndex}-rate"
													type="number"
													inputmode="decimal"
													min="0"
													max="100"
													step="0.1"
													class="tabular-nums"
													value={band.rate}
													onchange={(event) => {
														const rate = percent(event) ?? 0;
														changeBands(deduction, (list) => (list[bandIndex].rate = rate));
													}}
												/>
											</div>
											<Button
												variant="ghost"
												size="icon"
												onclick={() => changeBands(deduction, (list) => list.splice(bandIndex, 1))}
											>
												<Trash2 size={16} />
												<span class="sr-only">
													Remove the band from {from.toLocaleString('en')}
												</span>
											</Button>
											{#if error}
												<p
													id="{deduction.id}-band-{bandIndex}-error"
													class="col-span-full flex items-start gap-1.5 text-sm text-destructive"
													role="alert"
												>
													<CircleAlert size={15} class="mt-0.5 shrink-0" />{error}
												</p>
											{/if}
										</div>
									{/each}
									<!-- A band with no top is the last; another after it would never be reached. -->
									{#if bands.length === 0 || bands.at(-1)?.upTo !== undefined}
										<NewBand
											id="{deduction.id}-new-band"
											hint="{deduction.id}-bands-hint"
											from={bands.at(-1)?.upTo ?? 0}
											onadd={(band) => changeBands(deduction, (list) => list.push(band))}
										/>
									{/if}
									<div class="flex items-start gap-2 pt-1">
										<Checkbox
											id="{deduction.id}-yearly"
											class="mt-0.5"
											checked={deduction.yearly ?? false}
											onCheckedChange={(yearly) => change(deduction, { yearly })}
										/>
										<Label for="{deduction.id}-yearly" class="leading-5 font-normal">
											The bands are for a year’s income
										</Label>
									</div>
								</fieldset>
							{/if}

							{#if deduction === chain.at(-1)}
								<DropdownMenu.Root>
									<DropdownMenu.Trigger>
										{#snippet child({ props })}
											<Button {...props} variant="outline" size="sm">
												Add another year’s {TAKES[deduction.kind]}
											</Button>
										{/snippet}
									</DropdownMenu.Trigger>
									<DropdownMenu.Content
										align="start"
										onCloseAutoFocus={(event) => {
											if (!added) return;
											event.preventDefault();
											document.getElementById(`${chain[0].id}-deduction`)?.focus();
											added = false;
										}}
									>
										{#each yearsToChangeFrom({ last: deduction, thisYear }) as from (from)}
											<DropdownMenu.Item
												onclick={() => {
													const later = store.changeDeductionFrom({ id: deduction.id, year: from });
													if (!later) return;
													chosen[chain[0].id] = later.id;
													added = true;
												}}
											>
												{from}
											</DropdownMenu.Item>
										{/each}
									</DropdownMenu.Content>
								</DropdownMenu.Root>
							{/if}
						</div>
					{/each}
				</div>
			</li>
		{/each}
	</ul>
{/if}
