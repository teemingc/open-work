import { query } from '$app/server';
import { error, isHttpError } from '@sveltejs/kit';
import * as v from 'valibot';
import { cached, kvStore, type Cached, type Entry } from '#lib/server/cache.js';
import { graphql, publicGraphql, toHttpError } from '#lib/server/opencollective.js';
import {
	isFunded,
	rankMatches,
	searchTerms,
	slugFor,
	type CollectiveMatch,
	type SearchMatch
} from '#lib/collective-search.js';
import { getToken } from '#lib/server/session.js';
import { iconData } from '#lib/server/icon-data.js';
import {
	backerHistory,
	lastMonthKeys,
	mergeContributions,
	recurringChanges,
	oneOffSummary,
	toContributions,
	toMonths,
	othersBySize,
	topAccounts,
	toPayouts,
	accountImages,
	type ContributionNode,
	type PayoutNode,
	type TimeSeriesNode,
	type Unpaid
} from './financials';
import {
	inCurrency,
	giftToGrant,
	isGift,
	findOwnFunds,
	isFundGift,
	toCommitments,
	toGrants,
	type CommitmentNode,
	type GrantNode,
	type OwnFund
} from './grants';

/**
 * The collective in the address, like "svelte". Any text is let through and checked with `slug`, so
 * an address no collective could have shows that it does not exist rather than "Bad Request".
 */
const Slug = v.pipe(v.string(), v.trim(), v.toLowerCase(), v.maxLength(100));

/** `handle` if it can be an Open Collective slug, else a not-found page that names it. */
function slug(handle: string): string {
	return /^[a-z0-9][a-z0-9-]*$/.test(handle) ? handle : missing(handle);
}

const MAX_CACHED = 50;

/** Sends a query to Open Collective, either the shared way or with a visitor's own token. */
type Ask = <R>(request: { query: string; variables?: Record<string, unknown> }) => Promise<R>;

const askPublicly: Ask = <R>(request: Parameters<Ask>[0]) => publicGraphql<R>(request);

/**
 * One cached loader per key, like a collective's slug or a search term. Capped, oldest dropped
 * first, so looking up many collectives cannot grow the server's memory without end.
 *
 * Results are shared by every visitor, so they are never fetched with a visitor's own token, which
 * could see what only that visitor is allowed to. When the shared way is rate-limited, a connected
 * visitor's token, which has its own limit, fetches the result for them alone, without caching it.
 */
function perKey<T>({
	cacheKey,
	maxAgeMs,
	maxStaleMs,
	store,
	load
}: {
	cacheKey: (key: string) => string;
	maxAgeMs: number;
	/** How old a stored result can be before a visitor waits for its refresh, if ever. */
	maxStaleMs?: number;
	store?: 'kv' | 'edge';
	/** Given the stored result when refreshing it, to fetch only what changed. */
	load: (key: string, ask: Ask, previous?: T) => Promise<T>;
}) {
	const loaders = new Map<string, Cached<T>>();
	const loader = (key: string) => {
		let cachedLoad = loaders.get(key);
		if (!cachedLoad) {
			if (loaders.size >= MAX_CACHED) loaders.delete(loaders.keys().next().value!);
			cachedLoad = cached({
				key: cacheKey(key),
				maxAgeMs,
				maxStaleMs,
				store,
				load: (previous) => load(key, askPublicly, previous)
			});
			loaders.set(key, cachedLoad);
		}
		return cachedLoad;
	};
	/** The result with when it was fetched, which is now for one fetched with a visitor's token. */
	async function entry(key: string): Promise<Entry<T>> {
		try {
			return await loader(key).entry();
		} catch (err) {
			const token = getToken();
			if (!token || !isHttpError(err, 429)) throw err;
			try {
				const value = await load(key, <R>(request: Parameters<Ask>[0]) =>
					graphql<R>({ ...request, token })
				);
				return { at: Date.now(), value };
			} catch (own) {
				// Your token lacks the scope for this, so there is no point suggesting you connect.
				if (isHttpError(own, 403)) error(429, { ...err.body, connect: undefined });
				throw own;
			}
		}
	}
	return Object.assign(async (key: string) => (await entry(key)).value, {
		entry,
		peek: (key: string) => loader(key).peek(),
		peekEntry: (key: string) => loader(key).peekEntry()
	});
}

/** Open Collective rate-limits public requests, so each result is refreshed at most hourly. */
const CACHE_MS = 60 * 60 * 1000;

const PAGE_SIZE = 1000;

/** Every page after the first, a few at a time to stay under Open Collective's rate limit. */
async function remainingPages<T>({
	total,
	fetchPage
}: {
	total: number;
	fetchPage: (offset: number) => Promise<T[]>;
}): Promise<T[]> {
	const offsets: number[] = [];
	for (let offset = PAGE_SIZE; offset < total; offset += PAGE_SIZE) offsets.push(offset);
	const pages: T[][] = [];
	for (let i = 0; i < offsets.length; i += 3) {
		pages.push(...(await Promise.all(offsets.slice(i, i + 3).map(fetchPage))));
	}
	return pages.flat();
}

const PAYOUT_NODES = /* GraphQL */ `
	nodes {
		createdAt
		isRefunded
		netAmount {
			value
			currency
		}
		netAmountInHostCurrency {
			value
			currency
		}
		oppositeAccount {
			slug
			name
			type
			imageUrl(height: 64)
			currency
			stats {
				totalAmountSpent(periodInMonths: 12) {
					value
				}
			}
		}
		expense {
			type
			tags
			accountingCategory {
				name
			}
		}
	}
`;

const PAYOUTS_QUERY = /* GraphQL */ `
	query Payouts($slug: String!, $from: DateTime!, $limit: Int!, $offset: Int!) {
		transactions(
			account: [{ slug: $slug }]
			type: DEBIT
			kind: [EXPENSE]
			dateFrom: $from
			limit: $limit
			offset: $offset
		) {
			${PAYOUT_NODES}
		}
	}
`;

const GRANT_FIELDS = /* GraphQL */ `
	createdAt
	isRefunded
	netAmount {
		value
		currency
	}
	netAmountInHostCurrency {
		value
		currency
	}
	oppositeAccount {
		slug
		name
		imageUrl(height: 192)
		currency
		type
		... on AccountWithParent {
			parent {
				slug
				type
			}
		}
		stats {
			totalAmountSpent(periodInMonths: 12) {
				value
			}
			totalAmountReceived {
				value
			}
		}
	}
	order {
		frequency
	}
`;

const GRANT_NODES = /* GraphQL */ `
	nodes {
		${GRANT_FIELDS}
	}
`;

/**
 * What the collective gave other accounts, as a fund that passes its money on does. The kinds are
 * `GIVING_KINDS`, here and in the first page asked with the stats.
 */
const GRANTS_QUERY = /* GraphQL */ `
	query Grants($slug: String!, $from: DateTime!, $limit: Int!, $offset: Int!) {
		transactions(
			account: [{ slug: $slug }]
			type: DEBIT
			kind: [CONTRIBUTION, ADDED_FUNDS]
			isRefund: false
			dateFrom: $from
			limit: $limit
			offset: $offset
		) {
			${GRANT_NODES}
		}
	}
`;

/** What one of the collective's own funds paid out: a contribution, or an expense that may be a gift. */
interface FundGivingNode extends GrantNode {
	id: string;
	netAmount: { value: number; currency: string };
	/** The fund, or its project, that paid. */
	account: { slug: string; name: string };
	expense: PayoutNode['expense'];
}

/** Everything `$funds` and their projects gave or paid out, contributions and expenses alike. */
const FUND_GIVING_QUERY = /* GraphQL */ `
	query FundGiving($funds: [AccountReferenceInput!], $from: DateTime!, $limit: Int!, $offset: Int!) {
		transactions(
			account: $funds
			includeChildrenTransactions: true
			type: DEBIT
			kind: [CONTRIBUTION, ADDED_FUNDS, EXPENSE]
			isRefund: false
			dateFrom: $from
			limit: $limit
			offset: $offset
		) {
			totalCount
			nodes {
				id
				account {
					slug
					name
				}
				expense {
					type
					tags
					accountingCategory {
						name
					}
				}
				${GRANT_FIELDS}
			}
		}
	}
`;

/** How many funds deep the money is followed: a company's fund, its projects, and theirs. */
const FUND_DEPTH = 3;

/** What the collective moved into one of its own funds. */
export interface Funded extends OwnFund {
	amount: number;
}

/**
 * What the collective gave, with what it moved into its own funds replaced by what those funds gave
 * on, each gift marked with the fund it came through. Google's contributions are mostly money moved
 * into Chrome's fund, Season of Docs and its other funds, which is not given to anyone until they
 * give it. A fund moves money to its own projects in turn, so those are followed as well.
 *
 * `funded` is what it moved into each of its funds, and `uncounted` how many gifts are left out as
 * there is no amount for them in the collective's currency.
 */
async function throughOwnFunds({
	slug,
	currency,
	grants,
	from,
	ask
}: {
	slug: string;
	currency: string;
	grants: GrantNode[];
	from: string;
	ask: Ask;
}): Promise<{ grants: GrantNode[]; funded: Funded[]; uncounted: number }> {
	/** Every account whose giving is the collective's own: itself, then its funds as they are found. */
	const family = new Set([slug]);
	const known = { slugs: family, admins: new Set<string>() };
	const seen = new Set<string>();
	const direct = inCurrency(grants, currency);
	const given = [...direct.gifts];
	let { uncounted } = direct;
	let funds = await findOwnFunds({ nodes: direct.gifts, ask, family: known });
	for (let depth = 0; funds.length; depth++) {
		for (const fund of funds) family.add(fund.slug);
		if (depth === FUND_DEPTH) break;
		const variables = { funds: funds.map(({ slug }) => ({ slug })), from, limit: PAGE_SIZE };
		const fetchPage = async (offset: number) =>
			(
				await ask<{ transactions: { totalCount: number; nodes: FundGivingNode[] } }>({
					query: FUND_GIVING_QUERY,
					variables: { ...variables, offset }
				})
			).transactions;
		const first = await fetchPage(0);
		const paid = [
			...first.nodes,
			...(await remainingPages({
				total: first.totalCount,
				fetchPage: async (offset) => (await fetchPage(offset)).nodes
			}))
		].filter((node) => !seen.has(node.id));
		// A fund's projects pay from the fund's money, so are the collective's own as well.
		for (const node of paid) {
			seen.add(node.id);
			family.add(node.account.slug);
		}
		const counted = inCurrency(
			paid.filter((node) => !node.expense || isFundGift(node)),
			currency
		);
		const { gifts } = counted;
		uncounted += counted.uncounted;
		given.push(
			...gifts.map((node) => ({
				...node,
				toPerson: !!node.expense && node.oppositeAccount?.type === 'INDIVIDUAL',
				via: node.account
			}))
		);
		funds = (await findOwnFunds({ nodes: gifts, ask, family: known })).filter(
			(fund) => !family.has(fund.slug)
		);
	}
	// Decided last, once every fund is known: a project of Chrome's fund that Google also paid
	// directly is only found to be its own when the fund's payments are read.
	const moved = new Map<string, Funded>();
	for (const { oppositeAccount: to, netAmount, via } of given) {
		if (via || !to || !family.has(to.slug)) continue;
		const fund = moved.get(to.slug) ?? { slug: to.slug, name: to.name || to.slug, amount: 0 };
		fund.amount -= netAmount.value;
		moved.set(to.slug, fund);
	}
	return {
		grants: given.filter((node) => !family.has(node.oppositeAccount?.slug ?? '')),
		funded: [...moved.values()].sort((a, b) => b.amount - a.amount),
		uncounted
	};
}

// `net: true` takes fees out of what was received and adds payment processor fees to what was
// spent, so each month's balance change is exactly income minus expenses.
/** Stops with a not-found page that names the collective asked for. */
function missing(slug: string): never {
	error(404, `There is no collective called "${slug}" on Open Collective.`);
}

/**
 * What the collective has promised to give regularly. Asked apart from the stats because the
 * personal token lacks the scope for orders, and Open Collective refuses the whole query for it
 * only after running it, which doubled the wait for a collective nobody had looked at yet.
 */
const COMMITMENTS_QUERY = /* GraphQL */ `
	query Commitments($slug: String!) {
		account(slug: $slug) {
			commitments: orders(filter: OUTGOING, status: [ACTIVE], limit: 1000) {
				nodes {
					frequency
					amount {
						value
					}
					toAccount {
						slug
						name
					}
				}
			}
		}
	}
`;

const STATS_QUERY = /* GraphQL */ `
	query CollectiveStats($slug: String!, $from: DateTime!, $limit: Int!) {
		account(slug: $slug) {
			name
			imageUrl(height: 128)
			currency
			stats {
				balance: balanceTimeSeries(timeUnit: MONTH, dateFrom: $from) {
					nodes {
						date
						amount {
							value
						}
					}
				}
				received: totalAmountReceivedTimeSeries(timeUnit: MONTH, dateFrom: $from, net: true) {
					nodes {
						date
						amount {
							value
						}
					}
				}
				spent: totalAmountSpentTimeSeries(timeUnit: MONTH, dateFrom: $from, net: true) {
					nodes {
						date
						amount {
							value
						}
					}
				}
			}
		}
		payouts: transactions(
			account: [{ slug: $slug }]
			type: DEBIT
			kind: [EXPENSE]
			dateFrom: $from
			limit: $limit
		) {
			totalCount
			${PAYOUT_NODES}
		}
		grants: transactions(
			account: [{ slug: $slug }]
			type: DEBIT
			kind: [CONTRIBUTION, ADDED_FUNDS]
			isRefund: false
			dateFrom: $from
			limit: $limit
		) {
			totalCount
			${GRANT_NODES}
		}
		unpaid: expenses(
			account: { slug: $slug }
			status: [PENDING, APPROVED, SCHEDULED_FOR_PAYMENT, PROCESSING]
			limit: 1000
		) {
			nodes {
				status
				amount: amountV2(currencySource: ACCOUNT) {
					value
				}
				payee {
					slug
				}
			}
		}
	}
`;

interface StatsResult {
	account: {
		name: string;
		imageUrl: string | null;
		currency: string;
		stats: {
			balance: { nodes: TimeSeriesNode[] };
			received: { nodes: TimeSeriesNode[] };
			spent: { nodes: TimeSeriesNode[] };
		};
	} | null;
	payouts: { totalCount: number; nodes: PayoutNode[] };
	grants: { totalCount: number; nodes: GrantNode[] };
	unpaid: { nodes: { status: string; amount: { value: number }; payee: { slug: string } }[] };
}

/** Monthly balance, income and spending for the collective, from Open Collective's public stats. */
const loadStats = perKey({
	cacheKey: (slug) => `stats:v20:${slug}`,
	maxAgeMs: CACHE_MS,
	load: async (slug, ask) => {
		const from = '2016-01-01T00:00:00Z';
		let result: StatsResult;
		let commitments: CommitmentNode[];
		let payouts: PayoutNode[];
		let grants: GrantNode[];
		let funded: Funded[];
		let uncounted: number;
		try {
			let commitmentsResult: { account: { commitments: { nodes: CommitmentNode[] } } | null };
			[result, commitmentsResult] = await Promise.all([
				ask<StatsResult>({ query: STATS_QUERY, variables: { slug, from, limit: PAGE_SIZE } }),
				ask<typeof commitmentsResult>({ query: COMMITMENTS_QUERY, variables: { slug } })
			]);
			commitments = commitmentsResult.account?.commitments.nodes ?? [];
			const [morePayouts, moreGrants] = await Promise.all([
				remainingPages({
					total: result.payouts.totalCount,
					fetchPage: async (offset) => {
						const page = await ask<{ transactions: { nodes: PayoutNode[] } }>({
							query: PAYOUTS_QUERY,
							variables: { slug, from, limit: PAGE_SIZE, offset }
						});
						return page.transactions.nodes;
					}
				}),
				remainingPages({
					total: result.grants.totalCount,
					fetchPage: async (offset) => {
						const page = await ask<{ transactions: { nodes: GrantNode[] } }>({
							query: GRANTS_QUERY,
							variables: { slug, from, limit: PAGE_SIZE, offset }
						});
						return page.transactions.nodes;
					}
				})
			]);
			// Gifts paid as expenses are the collective's giving, not what it costs to run.
			const expenses = [...result.payouts.nodes, ...morePayouts].filter((node) => !node.isRefunded);
			const currency = result.account?.currency ?? '';
			payouts = expenses.filter((node) => !isGift({ node, slug }));
			grants = [
				...result.grants.nodes,
				...moreGrants,
				...expenses.filter((node) => isGift({ node, slug })).map(giftToGrant)
			];
			({ grants, funded, uncounted } = await throughOwnFunds({
				slug,
				currency,
				grants,
				from,
				ask
			}));
		} catch (err) {
			// Open Collective reports a missing account as a failure of the fields that ask about it.
			if (err instanceof Error && /not found|no \w+ found/i.test(err.message)) missing(slug);
			toHttpError(err);
		}
		const account = result.account;
		if (!account) missing(slug);

		const now = new Date();
		return {
			slug,
			name: account.name,
			imageUrl: account.imageUrl,
			currency: account.currency,
			fetchedAt: now.toISOString(),
			months: toMonths({
				balance: account.stats.balance.nodes,
				received: account.stats.received.nodes,
				spent: account.stats.spent.nodes,
				now
			}),
			payouts: toPayouts(payouts),
			grants: toGrants(grants),
			funded,
			uncounted,
			commitments: toCommitments(commitments),
			payeeImages: accountImages(payouts),
			unpaid: result.unpaid.nodes.map((expense): Unpaid => ({
				slug: expense.payee.slug,
				amount: expense.amount.value,
				approved: expense.status !== 'PENDING'
			}))
		};
	}
});

export const getCollectiveStats = query(Slug, (handle) => loadStats(slug(handle)));

const CONTRIBUTIONS_QUERY = /* GraphQL */ `
	query Contributions($slug: String!, $from: DateTime, $limit: Int!, $offset: Int!) {
		transactions(
			account: [{ slug: $slug }]
			type: CREDIT
			kind: [CONTRIBUTION, ADDED_FUNDS, BALANCE_TRANSFER]
			isRefund: false
			dateFrom: $from
			orderBy: { field: CREATED_AT, direction: DESC }
			limit: $limit
			offset: $offset
		) {
			totalCount
			nodes {
				id
				createdAt
				netAmount {
					value
				}
				fromAccount {
					slug
					name
					imageUrl(height: 64)
				}
				order {
					frequency
				}
				kind
				isRefunded
			}
		}
	}
`;

interface ContributionsResult {
	transactions: { totalCount: number; nodes: ContributionNode[] };
}

const TOP_BACKERS = 7;

/** Accounts that collect from many people and pay it on as one, like GitHub Sponsors. */
const CHANNELS = new Set(['github-sponsors']);

/**
 * How much of what is stored is fetched again, to catch contributions recorded late, such as added
 * funds, and those refunded since: 130 of webpack's 218 refunds came over a week after the
 * contribution, and all within 90 days.
 */
const OVERLAP_MS = 90 * 24 * 60 * 60 * 1000;

/** How far a first fetch got, so one cut short by a rate limit carries on where it stopped. */
interface Progress {
	nodes: ContributionNode[];
	nextOffset: number;
	total: number;
}

/**
 * Whether money came from the collective itself: its own account, or a vendor its host made for it,
 * which Open Collective names `<host id>-<its slug>-<hash>`.
 */
function isItself({ from, slug }: { from: ContributionNode['fromAccount']; slug: string }) {
	return from?.slug === slug || new RegExp(`^\\d+-${slug}-[0-9a-f]+$`).test(from?.slug ?? '');
}

/**
 * Every contribution since `from`, newest first, a few pages at a time. Each batch is passed to
 * `saved` as it arrives. New contributions only push older ones to later pages, so a page fetched
 * again repeats some, which are dropped, but never skips any.
 */
async function fetchContributions({
	slug,
	ask,
	from,
	start,
	saved
}: {
	slug: string;
	ask: Ask;
	from?: string;
	start?: Progress;
	saved?: (progress: Progress) => Promise<void>;
}): Promise<ContributionNode[]> {
	let { nodes, nextOffset, total } = start ?? { nodes: [], nextOffset: 0, total: Infinity };
	while (nextOffset < total) {
		const offsets = [nextOffset];
		// The first page says how many there are; until then, ask for no more than it.
		while (offsets.length < 3 && total !== Infinity && offsets.at(-1)! + PAGE_SIZE < total) {
			offsets.push(offsets.at(-1)! + PAGE_SIZE);
		}
		const pages = await Promise.all(
			offsets.map((offset) =>
				ask<ContributionsResult>({
					query: CONTRIBUTIONS_QUERY,
					variables: { slug, from, limit: PAGE_SIZE, offset }
				})
			)
		);
		total = pages[0].transactions.totalCount;
		// Funds it adds to itself are its own money moved, not a contribution from anyone.
		nodes = mergeContributions(
			nodes,
			pages.flatMap((page) =>
				page.transactions.nodes.filter((node) => !isItself({ from: node.fromAccount, slug }))
			)
		);
		nextOffset = offsets.at(-1)! + PAGE_SIZE;
		await saved?.({ nodes, nextOffset, total });
	}
	return nodes;
}

/**
 * Every contribution the collective has received. Kept for good under a key that only changes if
 * the query does, so changing how backers are ranked never costs a refetch. Once stored, a refresh
 * asks only for the contributions since the newest one, which is a single request.
 */
const loadContributions = perKey({
	cacheKey: (slug) => `contributions:v8:${slug}`,
	maxAgeMs: CACHE_MS,
	// A refresh is one request, so a visitor waits for it rather than see a day-old list.
	maxStaleMs: 24 * CACHE_MS,
	load: async (slug, ask, previous): Promise<ContributionNode[]> => {
		try {
			if (previous) {
				const newest = previous[0]?.createdAt;
				const from = newest && new Date(Date.parse(newest) - OVERLAP_MS).toISOString();
				return mergeContributions(previous, await fetchContributions({ slug, ask, from }));
			}
			// Only what was fetched the shared way is saved, as a visitor's token may see more.
			if (ask !== askPublicly) return await fetchContributions({ slug, ask });
			const progress = kvStore<Progress>(`contributions-progress:v8:${slug}`);
			return await fetchContributions({
				slug,
				ask,
				start: (await progress.read())?.value,
				saved: (value) => progress.write({ at: Date.now(), value })
			});
		} catch (err) {
			toHttpError(err);
		}
	}
});

/**
 * Where the collective's money comes from: recurring and one-off contributions per month, the
 * one-offs of the last year and the year before, and the biggest backers over the last year, 2 years and all time.
 */
function incomeSources({ at, value: nodes }: Entry<ContributionNode[]>) {
	// As of when the contributions were fetched: stored ones can be weeks old, and judged against
	// today every recurring backer in them would look overdue, and so stopped.
	const now = new Date(at);
	const { months, backers } = toContributions({
		nodes,
		channels: CHANNELS,
		until: now.toISOString().slice(0, 7)
	});
	const history = backerHistory(nodes);
	/** Each backer's avatar or logo, for those Open Collective has one for. */
	const images = new Map(
		nodes.flatMap((node) =>
			node.fromAccount?.imageUrl
				? [[node.fromAccount.slug, node.fromAccount.imageUrl] as const]
				: []
		)
	);
	// Payment platforms pass on money from many people, so they are shown apart from the
	// people and companies that back the collective directly.
	const people = backers.filter((row) => !CHANNELS.has(row.slug));
	const channels = backers.filter((row) => CHANNELS.has(row.slug));
	const describe =
		(months: string[] | undefined, channel: boolean) =>
		(backer: { slug: string; name: string; amount: number }) => ({
			...backer,
			channel,
			imageUrl: images.get(backer.slug) ?? null,
			history: (backer.slug && history.get(backer.slug)) || null,
			// Only the "others" row: a few totals, not every backer.
			tiers: backer.slug
				? null
				: othersBySize({
						rows: people,
						months,
						limit: TOP_BACKERS,
						recurring: (slug) => history.get(slug)?.recurring ?? false
					})
		});
	const top = (months?: string[]) => {
		const ranked = topAccounts({ rows: people, months, limit: TOP_BACKERS }).map(
			describe(months, false)
		);
		const others = ranked.at(-1)?.slug ? [] : ranked.splice(-1);
		const via = topAccounts({ rows: channels, months, limit: Infinity })
			.filter((channel) => channel.amount > 0)
			.map(describe(months, true));
		// Biggest first throughout, the others together and platforms included, so the shares read in
		// order and the others' row sits where its size puts it.
		return [...ranked, ...via, ...others].sort((a, b) => b.amount - a.amount);
	};
	return {
		fetchedAt: at,
		months,
		oneOffs: oneOffSummary({ nodes, months: lastMonthKeys(now, 12), channels: CHANNELS }),
		oneOffsBefore: oneOffSummary({
			nodes,
			months: lastMonthKeys(now, 24).slice(0, 12),
			channels: CHANNELS
		}),
		recurring: recurringChanges({ nodes, now, skip: CHANNELS }),
		backers: {
			'1y': top(lastMonthKeys(now, 12)),
			'2y': top(lastMonthKeys(now, 24)),
			all: top()
		}
	};
}

export const getIncomeSources = query(Slug, async (handle) =>
	incomeSources(await loadContributions.entry(slug(handle)))
);

/**
 * The same, but only if the server already has the contributions, which takes no time. The page
 * waits for this, so a reload arrives complete and the browser can put you back where you were.
 * Fetching them can take many seconds, so when they are not ready the page asks afterwards.
 */
export const getCachedIncomeSources = query(Slug, async (handle) => {
	const stored = await loadContributions.peekEntry(slug(handle));
	return stored ? incomeSources(stored) : null;
});

/** Where a backer still gives regularly, as Open Collective's public profile shows it. */
const givingNow = perKey({
	cacheKey: (backer) => `giving:v1:${backer}`,
	// Changes rarely, and is asked about for a handful of backers on each visit.
	maxAgeMs: 24 * CACHE_MS,
	load: async (backer, ask): Promise<string[]> => {
		try {
			const result = await ask<{
				account: { orders: { nodes: { toAccount: { slug: string } | null }[] } } | null;
			}>({
				query: /* GraphQL */ `
					query GivingNow($slug: String!) {
						account(slug: $slug, throwIfMissing: false) {
							orders(filter: OUTGOING, status: [ACTIVE], limit: 100) {
								nodes {
									toAccount {
										slug
									}
								}
							}
						}
					}
				`,
				variables: { slug: backer }
			});
			return [
				...new Set(
					(result.account?.orders.nodes ?? []).flatMap((order) =>
						order.toAccount ? [order.toAccount.slug] : []
					)
				)
			];
		} catch (err) {
			toHttpError(err);
		}
	}
});

/**
 * The collectives each backer still gives to regularly, for backers who stopped giving to this one:
 * none says they stopped all their regular giving, rather than this collective alone.
 */
export const getGivingNow = query(v.pipe(v.array(Slug), v.maxLength(20)), async (backers) =>
	Object.fromEntries(
		await Promise.all(
			backers.map(async (backer) => [backer, await givingNow(slug(backer))] as const)
		)
	)
);

/** A collective's logo, kept whole as a website's icon is, to mark a client by. */
const logos = perKey({
	cacheKey: (handle) => `logo:v1:${handle}`,
	// Asked for once, when you link a client to its collective.
	maxAgeMs: 24 * CACHE_MS,
	load: async (handle, ask): Promise<{ logo: string }> => {
		let result: { account: { imageUrl: string | null } | null };
		try {
			result = await ask({
				query: /* GraphQL */ `
					query Logo($slug: String!) {
						account(slug: $slug, throwIfMissing: false) {
							imageUrl(height: 64)
						}
					}
				`,
				variables: { slug: handle }
			});
		} catch (err) {
			toHttpError(err);
		}
		if (!result.account) missing(handle);
		const logo = result.account.imageUrl && (await iconData(result.account.imageUrl));
		if (!logo) error(404, `${handle} has no logo on Open Collective.`);
		return { logo };
	}
});

export const getCollectiveLogo = query(Slug, (handle) => logos(slug(handle)));

export type CollectiveStats = Awaited<ReturnType<typeof getCollectiveStats>>;

export type IncomeSources = ReturnType<typeof incomeSources>;

const ACCOUNT_FIELDS =
	'slug name imageUrl(height: 64) backers: members(role: BACKER, limit: 0) { totalCount } stats { totalAmountReceived { valueInCents } totalAmountSpent { valueInCents } }';

/**
 * How many of each kind of account to fetch. Far more than are shown, because Open Collective's
 * order is not by popularity: it puts Node.js 36th for "node".
 */
const SEARCH_LIMIT = 50;

/**
 * One search of collectives, one of fund-holding organizations and one of all organizations, to
 * find those that give like Vercel, for each term, in one request.
 */
function searchQuery(count: number): string {
	const terms = Array.from({ length: count }, (_, i) => i);
	return /* GraphQL */ `
		query SearchCollectives(${terms.map((i) => `$term${i}: String!`).join(', ')}, $slug: String = "", $bySlug: Boolean!) {
			exact: account(slug: $slug, throwIfMissing: false) @include(if: $bySlug) {
				${ACCOUNT_FIELDS}
				type
				isHost
			}
			${terms
				.map(
					(i) => `
			collectives${i}: accounts(searchTerm: $term${i}, type: [COLLECTIVE, PROJECT, FUND], limit: ${SEARCH_LIMIT}) { nodes { ${ACCOUNT_FIELDS} } }
			hosts${i}: accounts(searchTerm: $term${i}, type: [ORGANIZATION], isHost: true, limit: ${SEARCH_LIMIT}) { nodes { ${ACCOUNT_FIELDS} } }
			givers${i}: accounts(searchTerm: $term${i}, type: [ORGANIZATION], limit: ${SEARCH_LIMIT}) { nodes { ${ACCOUNT_FIELDS} } }`
				)
				.join('')}
		}
	`;
}

/** An account as the search returns it. */
type FoundAccount = CollectiveMatch & {
	backers: { totalCount: number };
	stats: {
		totalAmountReceived: { valueInCents: number };
		totalAmountSpent: { valueInCents: number };
	};
};

type SearchResult = {
	exact?: (FoundAccount & { type: string; isHost: boolean }) | null;
} & Record<
	`collectives${number}` | `hosts${number}` | `givers${number}`,
	{ nodes: FoundAccount[] }
>;

/** Whether an account has given anything away; the amount it has spent is below zero. */
function gives(account: FoundAccount): boolean {
	return account.stats.totalAmountSpent.valueInCents !== 0;
}

function searchMatch({ slug, name, imageUrl, backers, stats }: FoundAccount): SearchMatch {
	return {
		slug,
		name,
		imageUrl,
		backers: backers.totalCount,
		movedCents: Math.max(
			stats.totalAmountReceived.valueInCents,
			-stats.totalAmountSpent.valueInCents
		)
	};
}

const SEARCH_CACHE_MS = 24 * 60 * 60 * 1000;
const searches = perKey({
	cacheKey: (term) => `search:v12:${term}`,
	maxAgeMs: SEARCH_CACHE_MS,
	// One per term typed is too many writes for KV, and a search is one request to redo.
	store: 'edge',
	load: async (term, ask): Promise<CollectiveMatch[]> => {
		let result: SearchResult;
		// The search is fuzzy; looking the term up as a slug too puts an exact match first. Open
		// Collective errors on a lookup with no slug, so it is left out when the term cannot be one.
		// Organizations that hold their own funds, like Bombshell, are searched as well as collectives,
		// and so are organizations that have given, like Vercel. Most organizations have done neither.
		const slug = slugFor(term);
		const terms = searchTerms(term);
		const variables = Object.fromEntries(terms.map((t, i) => [`term${i}`, t]));
		try {
			result = await ask<SearchResult>({
				query: searchQuery(terms.length),
				variables: slug ? { ...variables, slug, bySlug: true } : { ...variables, bySlug: false }
			});
		} catch (err) {
			toHttpError(err);
		}
		return rankMatches(
			term,
			[
				...(result.exact && isFunded({ ...result.exact, gives: gives(result.exact) })
					? [result.exact]
					: []),
				...terms.flatMap((_, i) => [
					...result[`collectives${i}`].nodes,
					...result[`hosts${i}`].nodes,
					...result[`givers${i}`].nodes.filter(gives)
				])
			].map(searchMatch)
		).map(({ slug, name, imageUrl }) => ({ slug, name, imageUrl }));
	}
});

/** Collectives whose name or slug matches what you typed. */
export const searchCollectives = query(
	v.pipe(v.string(), v.trim(), v.toLowerCase(), v.minLength(2), v.maxLength(60)),
	(term) => searches(term)
);
