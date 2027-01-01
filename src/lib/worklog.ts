/**
 * The work log: who you worked for, when, on what, and how that compares with the hours a
 * month expects. Pure helpers and the stored shape; storage lives in `worklog-store.svelte.ts`.
 */

import * as v from 'valibot';
import { addDays, formatDMY, parseIsoDate, toIsoDate, totalCents } from './format';
import { SettingsSchema } from './settings';

/* ---------------------------------- Shape ---------------------------------- */

const IsoDate = v.pipe(v.string(), v.regex(/^\d{4}-\d{2}-\d{2}$/));
const Time = v.pipe(v.string(), v.regex(/^\d{2}:\d{2}$/));
const Currency = v.pipe(v.string(), v.regex(/^[A-Z]{3}$/, 'Use a three-letter code like USD'));

const WorkRefSchema = v.variant('kind', [
	v.object({
		kind: v.picklist(['pr', 'issue']),
		owner: v.string(),
		repo: v.string(),
		number: v.number()
	}),
	v.object({ kind: v.literal('advisory'), owner: v.string(), repo: v.string(), id: v.string() }),
	v.object({ kind: v.literal('task'), text: v.string() })
]);

/** What you worked on: something on GitHub, or a task like a meeting. */
export type WorkRef = v.InferOutput<typeof WorkRefSchema>;

const Rate = v.pipe(v.number(), v.minValue(0));

const RateChangeSchema = v.object({ from: IsoDate, rate: Rate });

/** A rate that applies from a date until the next change. */
export type RateChange = v.InferOutput<typeof RateChangeSchema>;

/** When a record last changed, so two copies of the log can merge record by record. */
const UpdatedAt = v.optional(v.string());

/** When each field of a group of settings last changed, so devices merge them field by field. */
const FieldStamps = v.record(v.string(), v.string());

export type FieldStamps = v.InferOutput<typeof FieldStamps>;

const FrequencySchema = v.picklist(['monthly', 'twice-monthly']);

/** How often a client is invoiced: once a month, or for the 1st–15th and the 16th–end. */
export type InvoiceFrequency = v.InferOutput<typeof FrequencySchema>;

const AddressSchema = v.object({
	street: v.optional(v.string(), ''),
	/** A second line, like a floor or building. */
	extra: v.optional(v.string(), ''),
	city: v.optional(v.string(), ''),
	postcode: v.optional(v.string(), ''),
	/** A state or province, where the address needs one. */
	region: v.optional(v.string(), ''),
	/** A two-letter country code, like MY or US. */
	country: v.optional(v.string(), '')
});

/** A postal address, in the parts an e-invoice asks for. */
export type Address = v.InferOutput<typeof AddressSchema>;

const TaxCategorySchema = v.picklist(['outside-scope', 'reverse-charge', 'standard']);

/**
 * How an invoice is taxed: outside the scope of VAT (as for work done for a client in another
 * country), reverse charge (the client accounts for VAT), or VAT added at a rate.
 */
export type TaxCategory = v.InferOutput<typeof TaxCategorySchema>;

const TaxSchema = v.object({
	category: TaxCategorySchema,
	/** The VAT rate in percent, for `standard`. */
	rate: v.optional(v.pipe(v.number(), v.minValue(0), v.maxValue(100)))
});

export type Tax = v.InferOutput<typeof TaxSchema>;

const ClientSchema = v.object({
	id: v.string(),
	updatedAt: UpdatedAt,
	name: v.pipe(v.string(), v.trim(), v.nonEmpty('Give the client a name')),
	/** The rate today, and on any date before the first rate change. */
	rate: Rate,
	/** Rate changes in date order, so past work earns what it was billed at. */
	rates: v.optional(v.array(RateChangeSchema)),
	currency: Currency,
	/** Invoiced through Open Collective, so new invoices take their hours from this client. */
	openCollective: v.optional(v.boolean(), false),
	/** Unset for clients from before it could be chosen; see `invoiceFrequency`. */
	frequency: v.optional(FrequencySchema),
	/** The percentage of each month's expected hours meant for this client. */
	targetShare: v.optional(v.pipe(v.number(), v.minValue(0), v.maxValue(100))),
	/** The client's Open Collective account, like "svelte", where its logo and colour can come from. */
	collective: v.optional(v.string()),
	/** A hex colour like "#ff5119". Unset takes the colour of the client's place in the list. */
	color: v.optional(v.pipe(v.string(), v.hexColor())),
	/** The client's website, like "zenos.com", where its logo and colour come from otherwise. */
	website: v.optional(v.string()),
	/** The client's logo: an Open Collective address, or an image from its website kept whole. */
	logo: v.optional(v.pipe(v.string(), v.url())),
	/** Kept for the time logged for it, but no longer offered for new work or invoices. */
	archived: v.optional(v.boolean()),
	/** For clients invoiced by email: where the invoice goes. */
	email: v.optional(v.string()),
	/** The client's legal name on the invoice, when it differs from the name you use. */
	legalName: v.optional(v.string()),
	address: v.optional(AddressSchema),
	/** The client's VAT number, for reverse-charge invoices. */
	vatId: v.optional(v.string()),
	/** How the invoice is taxed. Unset is outside the scope of VAT, as for most clients abroad. */
	tax: v.optional(TaxSchema),
	/** Days the client has to pay. */
	paymentDays: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
	/** The invoice's one line item, like "Maintenance and development". */
	lineItem: v.optional(v.string()),
	/** The email's subject and message, with the invoice filled in; see `fillTemplate`. */
	emailSubject: v.optional(v.string()),
	emailMessage: v.optional(v.string()),
	/** Said on this client's invoices only, like a tax form on file with them. */
	invoiceNotes: v.optional(v.string())
});

export type Client = v.InferOutput<typeof ClientSchema>;

const EntrySchema = v.object({
	id: v.string(),
	updatedAt: UpdatedAt,
	date: IsoDate,
	clientId: v.string(),
	/** Set both or neither. */
	start: v.optional(Time),
	end: v.optional(Time),
	/** Hours worked when you did not note the times. Ignored when there are times. */
	hours: v.optional(v.pipe(v.number(), v.minValue(0))),
	/** Pay an hour for this block, when it differs from the client's rate on the day. */
	rate: v.optional(Rate),
	/** Everything worked on in this block of time. */
	items: v.array(WorkRefSchema),
	/**
	 * Started after midnight, on the calendar day after `date`: the work day it carried on from. Its
	 * times alone cannot say so when nothing else that day came before midnight.
	 */
	afterMidnight: v.optional(v.literal(true))
});

/** One block of time for one client, and the things worked on in it. */
export type WorkLogEntry = v.InferOutput<typeof EntrySchema>;

const DayOffSchema = v.object({ date: IsoDate, name: v.string(), updatedAt: UpdatedAt });

/** A public holiday. */
export type DayOff = v.InferOutput<typeof DayOffSchema>;

const InvoiceStatusSchema = v.picklist(['draft', 'sent', 'paid']);

/** Where an invoice you send yourself is at: being written, sent, or paid. */
export type InvoiceStatus = v.InferOutput<typeof InvoiceStatusSchema>;

const AdjustmentSchema = v.object({
	/** Why, like "Hosting" or "Discount". */
	description: v.string(),
	/** Taken off the invoice, or added to it. */
	kind: v.picklist(['take-off', 'add']),
	amount: v.pipe(v.number(), v.minValue(0))
});

/** An amount added to or taken off an invoice, with its reason. */
export type Adjustment = v.InferOutput<typeof AdjustmentSchema>;

const InvoiceSchema = v.object({
	id: v.string(),
	updatedAt: UpdatedAt,
	clientId: v.string(),
	/** Like ZENOS-2026-09. */
	number: v.optional(v.string()),
	startDate: IsoDate,
	endDate: IsoDate,
	hours: v.pipe(v.number(), v.minValue(0)),
	/** Per hour: the one rate billed, or the average when the hours were billed at several. */
	rate: Rate,
	/** The hours at each rate, when they were billed at several. */
	lines: v.optional(v.array(v.object({ hours: v.pipe(v.number(), v.minValue(0)), rate: Rate }))),
	amount: v.pipe(v.number(), v.minValue(0)),
	currency: Currency,
	adjustments: v.optional(v.array(AdjustmentSchema)),
	/** Credit from the client's earlier overpayments, used up on this invoice. */
	credit: v.optional(v.pipe(v.number(), v.minValue(0))),
	/** The client's VAT when it was sent. A draft has none, and goes by the client's. */
	tax: v.optional(TaxSchema),
	status: InvoiceStatusSchema,
	/** Also the invoice's date of issue. */
	sentOn: v.optional(IsoDate),
	/** Set when it is sent, from the client's payment days then. */
	dueOn: v.optional(IsoDate),
	paidOn: v.optional(IsoDate),
	/** What the client paid. More than was due leaves them credit for later invoices. */
	paidAmount: v.optional(v.pipe(v.number(), v.minValue(0)))
});

/**
 * An invoice for a client you invoice by email. Open Collective keeps its own, so those are
 * read from there instead.
 */
export type Invoice = v.InferOutput<typeof InvoiceSchema>;

const InvoicingSchema = v.object({
	/** Your name, or your business's, as the invoice is from. */
	name: v.optional(v.string(), ''),
	address: v.optional(AddressSchema, {
		street: '',
		extra: '',
		city: '',
		postcode: '',
		region: '',
		country: ''
	}),
	email: v.optional(v.string(), ''),
	phone: v.optional(v.string(), ''),
	/** A tax number from where you live, like a Malaysian income tax number. */
	taxId: v.optional(v.string(), ''),
	/** Your VAT number, if you have one. */
	vatId: v.optional(v.string(), ''),
	/** The bank account you are paid into. */
	accountName: v.optional(v.string(), ''),
	/** An IBAN, or an account number where there is none. */
	accountNumber: v.optional(v.string(), ''),
	/** The bank's BIC or SWIFT code. */
	bic: v.optional(v.string(), ''),
	/** Anything else needed to pay you, like the bank's name and a routing number. */
	payment: v.optional(v.string(), ''),
	/** Anything else every invoice says. A client's own notes are its `invoiceNotes`. */
	notes: v.optional(v.string(), '')
});

/** What every invoice you email says about you. */
export type Invoicing = v.InferOutput<typeof InvoicingSchema>;

/** Invoice details with nothing filled in yet. */
export function emptyInvoicing(): Invoicing {
	return v.parse(InvoicingSchema, {});
}

/** The address on one line without its country, as an Open Collective expense takes it. */
export function addressLine(address: Address): string {
	return [
		address.street,
		address.extra,
		[address.postcode, address.city].map((part) => part.trim()).join(' '),
		address.region
	]
		.map((part) => part.trim())
		.filter(Boolean)
		.join(', ');
}

/**
 * What an invoice says besides its figures: your notes for every invoice, the client's own, and
 * your tax number unless the notes already give it.
 */
export function invoicingNotes({
	invoicing,
	client
}: {
	invoicing: Invoicing;
	client?: Pick<Client, 'invoiceNotes'>;
}): string {
	const taxId = invoicing.taxId.trim();
	const notes = [invoicing.notes.trim(), client?.invoiceNotes?.trim()].filter(Boolean);
	return [
		...notes,
		...(taxId && !notes.some((note) => note?.includes(taxId))
			? [`Income tax number: ${taxId}`]
			: [])
	].join('\n');
}

const BandSchema = v.object({
	/** The top of the band; unset for the last band, which has no top. */
	upTo: v.optional(v.pipe(v.number(), v.minValue(0))),
	/** Percent taken of the income within the band. */
	rate: v.pipe(v.number(), v.minValue(0), v.maxValue(100))
});

/** One band of a progressive scale, like an income tax's. */
export type Band = v.InferOutput<typeof BandSchema>;

const DeductionKindSchema = v.picklist(['percent', 'fixed', 'bands']);

/** A percentage of the income, a fixed amount, or a progressive scale of bands. */
export type DeductionKind = v.InferOutput<typeof DeductionKindSchema>;

const DeductionSchema = v.object({
	id: v.string(),
	updatedAt: UpdatedAt,
	name: v.string(),
	kind: DeductionKindSchema,
	/** Percent, for `percent`. */
	rate: v.optional(v.pipe(v.number(), v.minValue(0), v.maxValue(100))),
	/** Taken each month, for `fixed`. */
	amount: v.optional(v.pipe(v.number(), v.minValue(0))),
	/** In order, for `bands`. */
	bands: v.optional(v.array(BandSchema)),
	/** For `bands`: the scale is for a year's income, so a month pays a twelfth of a year's. */
	yearly: v.optional(v.boolean()),
	/** Worked out on gross pay, or on what the deductions before it leave. */
	base: v.optional(v.picklist(['gross', 'remaining']), 'gross'),
	/** The first and last years it is taken in; unset for no limit. */
	fromYear: v.optional(v.pipe(v.number(), v.integer())),
	toYear: v.optional(v.pipe(v.number(), v.integer())),
	/** Where it comes among the deductions, lowest first. */
	order: v.optional(v.number(), 0)
});

/**
 * Something taken from what you earn, in your home currency, like income tax, a pension
 * contribution or a tithe. Anyone can define their own.
 */
export type Deduction = v.InferOutput<typeof DeductionSchema>;

const AllowanceSchema = v.object({
	/** Days off a year. */
	days: v.pipe(v.number(), v.minValue(0)),
	/** Whether public holidays count as days off too, on top of these. */
	holidays: v.optional(v.boolean(), false)
});

/** How many days off a year you allow yourself. */
export type Allowance = v.InferOutput<typeof AllowanceSchema>;

const TombstoneSchema = v.object({
	// 'leave' is from when days of leave were recorded, kept so older logs still read.
	kind: v.picklist(['entry', 'client', 'holiday', 'leave', 'invoice', 'deduction']),
	/** The entry's or client's id, or the day off's date. */
	id: v.string(),
	at: v.string()
});

/** A deleted record, remembered so syncing does not resurrect it. */
export type Tombstone = v.InferOutput<typeof TombstoneSchema>;

const SubmittedSchema = v.object({
	/** The expense's number on Open Collective. */
	expense: v.number(),
	endDate: IsoDate,
	updatedAt: UpdatedAt
});

/** The period an expense covers, kept when you gave it a title that does not say so. */
export type Submitted = v.InferOutput<typeof SubmittedSchema>;

const HiddenTaskSchema = v.object({
	text: v.string(),
	/** False once it is logged again, so a copy that still hides it does not hide it again. */
	hidden: v.boolean(),
	updatedAt: v.optional(v.string())
});

/** A task name removed from the suggestions, kept in the log so it stays removed everywhere. */
export type HiddenTask = v.InferOutput<typeof HiddenTaskSchema>;

export const WorkLogSchema = v.object({
	version: v.literal(1),
	clients: v.array(ClientSchema),
	entries: v.array(EntrySchema),
	holidays: v.array(DayOffSchema),
	invoices: v.optional(v.array(InvoiceSchema), []),
	hoursPerDay: v.optional(v.pipe(v.number(), v.minValue(0), v.maxValue(24)), 8),
	/** Shows totals in a second currency, like USD earnings in MYR. */
	exchange: v.optional(
		v.object({ from: Currency, to: Currency, rate: v.pipe(v.number(), v.minValue(0)) })
	),
	/** When the log last changed. */
	updatedAt: v.optional(v.string()),
	/** When the hours per day or the exchange rate last changed. */
	scheduleUpdatedAt: v.optional(v.string()),
	invoicing: v.optional(InvoicingSchema),
	/** When your invoice details last changed. */
	invoicingUpdatedAt: v.optional(v.string()),
	/** When each of your invoice details last changed. Replaces `invoicingUpdatedAt`. */
	invoicingFieldsUpdatedAt: v.optional(FieldStamps),
	deductions: v.optional(v.array(DeductionSchema), []),
	allowance: v.optional(AllowanceSchema),
	/** When the days-off allowance last changed. */
	allowanceUpdatedAt: v.optional(v.string()),
	/** Whether a public holiday on a weekend gives the next working day off instead. */
	replaceHolidays: v.optional(v.boolean(), true),
	/** When `replaceHolidays` last changed. */
	replaceHolidaysUpdatedAt: v.optional(v.string()),
	/** Your settings, kept with the work log so they sync with it. */
	settings: v.optional(SettingsSchema),
	/** When each of your settings last changed. */
	settingsUpdatedAt: v.optional(FieldStamps),
	hiddenTasks: v.optional(v.array(HiddenTaskSchema), []),
	submitted: v.optional(v.array(SubmittedSchema), []),
	/** Records deleted here, so a copy that still has them does not bring them back. */
	deleted: v.optional(v.array(TombstoneSchema), [])
});

export type WorkLogData = v.InferOutput<typeof WorkLogSchema>;

export function emptyWorkLog(): WorkLogData {
	return {
		version: 1,
		clients: [],
		entries: [],
		holidays: [],
		invoices: [],
		deductions: [],
		hoursPerDay: 8,
		replaceHolidays: true,
		hiddenTasks: [],
		submitted: [],
		deleted: []
	};
}

/* ---------------------------------- Items ---------------------------------- */

export const WORK_LOG_HEADER = 'Date | Work';

/**
 * `owner/repo/pull/1`, `repo/issues/2` (the owner defaults to your organization),
 * `owner/repo/security/advisories/GHSA-…`, each optionally as a full GitHub URL.
 */
const GITHUB_REF =
	/^(?:https?:\/\/)?(?:www\.)?(?:github\.com\/)?(?:([\w.-]+)\/)?([\w.-]+)\/(pull|issues|security\/advisories|advisories)\/([\w-]+)\/?(?:[?#].*)?$/i;

/** Read what you typed into the item field. Anything that is not a GitHub path is a task. */
export function parseRef({
	input,
	organization
}: {
	input: string;
	organization?: string;
}): WorkRef | undefined {
	const text = input.trim();
	if (!text) return undefined;

	const match = GITHUB_REF.exec(text);
	const owner = match?.[1] ?? organization?.trim();
	if (!match || !owner) return { kind: 'task', text };

	const [, , repo, type, id] = match;
	if (type.toLowerCase().endsWith('advisories')) {
		return /^GHSA-/i.test(id) ? { kind: 'advisory', owner, repo, id: id.toUpperCase() } : undefined;
	}
	if (!/^\d+$/.test(id)) return undefined;
	return { kind: type.toLowerCase() === 'pull' ? 'pr' : 'issue', owner, repo, number: Number(id) };
}

/** "Pull request #17363 in sveltejs/kit", for showing what the item field understood. */
export function describeRef(ref: WorkRef): string {
	switch (ref.kind) {
		case 'pr':
			return `Pull request #${ref.number} in ${ref.owner}/${ref.repo}`;
		case 'issue':
			return `Issue #${ref.number} in ${ref.owner}/${ref.repo}`;
		case 'advisory':
			return `Security advisory ${ref.id} in ${ref.owner}/${ref.repo}`;
		case 'task':
			return ref.text;
	}
}

export function refUrl(ref: WorkRef): string | undefined {
	switch (ref.kind) {
		case 'pr':
			return `https://github.com/${ref.owner}/${ref.repo}/pull/${ref.number}`;
		case 'issue':
			return `https://github.com/${ref.owner}/${ref.repo}/issues/${ref.number}`;
		case 'advisory':
			return `https://github.com/${ref.owner}/${ref.repo}/security/advisories/${ref.id}`;
		case 'task':
			return undefined;
	}
}

/** The repository and item columns of a log line. Repositories in your organization drop the owner. */
export function refCells({
	ref,
	organization
}: {
	ref: WorkRef;
	organization?: string;
}): [repository: string, item: string] {
	if (ref.kind === 'task') return ['—', ref.text];
	const sameOrg = ref.owner.toLowerCase() === organization?.trim().toLowerCase();
	const repository = sameOrg ? ref.repo : `${ref.owner}/${ref.repo}`;
	switch (ref.kind) {
		case 'pr':
			return [repository, `PR #${ref.number}`];
		case 'issue':
			return [repository, `Issue #${ref.number}`];
		case 'advisory':
			return [repository, `Advisory ${ref.id}`];
	}
}

/** What was worked on, in a few words: "kit PR #17292", or a task as written. */
export function workLabel({ ref, organization }: { ref: WorkRef; organization?: string }): string {
	if (ref.kind === 'task') return ref.text;
	return refCells({ ref, organization }).join(' ');
}

export function refKey(ref: WorkRef): string {
	switch (ref.kind) {
		case 'pr':
		case 'issue':
			return `${ref.kind}:${ref.owner}/${ref.repo}#${ref.number}`.toLowerCase();
		case 'advisory':
			return `advisory:${ref.owner}/${ref.repo}#${ref.id}`.toLowerCase();
		case 'task':
			return `task:${ref.text.trim().toLowerCase()}`;
	}
}

/** An entry's work with each repository once, in the order first worked on. A task stands alone. */
export function groupByRepository(refs: WorkRef[]): { key: string; refs: WorkRef[] }[] {
	const groups = new Map<string, WorkRef[]>();
	for (const ref of refs) {
		const key = ref.kind === 'task' ? refKey(ref) : `${ref.owner}/${ref.repo}`.toLowerCase();
		const group = groups.get(key);
		if (group) group.push(ref);
		else groups.set(key, [ref]);
	}
	return Array.from(groups, ([key, refs]) => ({ key, refs }));
}

/* ---------------------------------- Hours ---------------------------------- */

function minutes(time: string): number {
	const [hours, mins] = time.split(':').map(Number);
	return hours * 60 + mins;
}

/** Hours in a block: from its times (an end before the start runs past midnight), else as typed. */
export function entryHours(entry: Pick<WorkLogEntry, 'start' | 'end' | 'hours'>): number {
	if (entry.start && entry.end) {
		let span = minutes(entry.end) - minutes(entry.start);
		if (span < 0) span += 24 * 60;
		return span / 60;
	}
	return entry.hours ?? 0;
}

/** The latest time logged on a day, like "17:30". Entries running past midnight end on the next day. */
export function latestEnd({
	entries,
	date
}: {
	entries: Pick<WorkLogEntry, 'date' | 'start' | 'end'>[];
	date: string;
}): string | undefined {
	let latest: string | undefined;
	for (const entry of entries) {
		if (entry.date !== date || !entry.start || !entry.end || entry.end < entry.start) continue;
		if (!latest || entry.end > latest) latest = entry.end;
	}
	return latest;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function totalHours(entries: Pick<WorkLogEntry, 'start' | 'end' | 'hours'>[]): number {
	return round2(entries.reduce((sum, entry) => sum + entryHours(entry), 0));
}

/**
 * One day's entries in the order they were worked. Work past midnight is logged on the day it
 * carried on from, so the day starts after its longest break, taken as sleep, rather than at
 * midnight. Entries without a start go last.
 */
export function inDayOrder<
	T extends Pick<WorkLogEntry, 'start' | 'end' | 'hours' | 'afterMidnight'>
>(entries: T[]): T[] {
	// Marked as after midnight, they come after the clock wraps round whatever the times say.
	const late = entries.filter((entry) => entry.start && entry.afterMidnight);
	const timed = entries
		.filter((entry) => entry.start && !entry.afterMidnight)
		.sort((a, b) => a.start!.localeCompare(b.start!));
	const untimed = entries.filter((entry) => !entry.start);
	let wake = 0;
	let longest = -Infinity;
	timed.forEach((entry, i) => {
		const next = (i + 1) % timed.length;
		const end = minutes(entry.start!) + entryHours(entry) * 60;
		const gap = minutes(timed[next].start!) + (next === 0 ? 24 * 60 : 0) - end;
		if (gap > longest) {
			longest = gap;
			wake = next;
		}
	});
	const pastMidnight = [...timed.slice(0, wake), ...late].sort((a, b) =>
		a.start!.localeCompare(b.start!)
	);
	return [...timed.slice(wake), ...pastMidnight, ...untimed];
}

/**
 * Whether an entry of a day, in `inDayOrder`, started after midnight, so on the calendar day after
 * the one it is logged on. Those come after the clock wraps round past the day's first start.
 */
export function startsPastMidnight({
	day,
	entry
}: {
	day: Pick<WorkLogEntry, 'start'>[];
	entry: Pick<WorkLogEntry, 'start' | 'afterMidnight'>;
}): boolean {
	if (entry.afterMidnight) return true;
	const first = day[0]?.start;
	return !!entry.start && !!first && entry.start < first;
}

/** The small hours end here: work started earlier can be the late night of the day before. */
const SMALL_HOURS_END = '06:00';

/** What a day's ruler covers, in minutes: the calendar day and the small hours after it. */
export const DAY_RULER_MINUTES = 30 * 60;

/** A block of time on a day, in minutes from that day's midnight. Past 1440 is the next morning. */
export type DaySpan<T> = { entry: T; from: number; to: number };

/**
 * Where each timed entry of one day sits on that day. Work in the small hours that the day's order
 * puts past midnight sits after 24:00, as the list shows it. Unmarked work starting later keeps its
 * place on the clock even where the list would call it the next morning's: on purpose, as otherwise
 * one mistyped end throws the afternoon's work off the ruler, which is there to show the mistake.
 */
export function daySpans<T extends Pick<WorkLogEntry, 'start' | 'end' | 'hours' | 'afterMidnight'>>(
	entries: T[]
): DaySpan<T>[] {
	const day = inDayOrder(entries);
	return day
		.filter((entry) => entry.start)
		.map((entry) => {
			const late =
				entry.afterMidnight ||
				(entry.start! < SMALL_HOURS_END && startsPastMidnight({ day, entry }));
			const from = minutes(entry.start!) + (late ? 24 * 60 : 0);
			return { entry, from, to: from + entryHours(entry) * 60 };
		});
}

/** The spans that share time with one of them. A block of no length overlaps nothing. */
export function overlapping<T>({ span, spans }: { span: DaySpan<T>; spans: DaySpan<T>[] }) {
	return spans.filter(
		(other) =>
			other !== span &&
			span.to > span.from &&
			other.to > other.from &&
			span.from < other.to &&
			other.from < span.to
	);
}

/**
 * The work logged on the days either side of a date that falls on its ruler: what ran past midnight
 * from the day before, on this morning, and the small hours logged on the day after, at the ruler's
 * end. Placed as on the date's own ruler, so the first starts before 0.
 */
export function neighbourSpans<
	T extends Pick<WorkLogEntry, 'date' | 'start' | 'end' | 'hours' | 'afterMidnight'>
>({ entries, date }: { entries: T[]; date: string }): DaySpan<T>[] {
	const day = 24 * 60;
	const on = (other: string) => daySpans(entries.filter((entry) => entry.date === other));
	return [
		...on(addDays(date, -1))
			.filter((span) => span.to > day)
			.map((span) => ({ ...span, from: span.from - day, to: span.to - day })),
		...on(addDays(date, 1))
			.filter((span) => span.from < DAY_RULER_MINUTES - day)
			.map((span) => ({ ...span, from: span.from + day, to: span.to + day }))
	];
}

/** Dragging on the ruler moves a block in steps of this many minutes. */
const DRAG_STEP = 15;

/**
 * A block after one end of it is dragged to a place on the ruler, or all of it is moved by some
 * minutes. Its start stays on its side of midnight, so a drag never turns the day's work into the
 * next morning's, and it stays shorter than a day, as its times can say nothing longer.
 */
export function dragSpan({
	span,
	part,
	minutes
}: {
	span: { from: number; to: number };
	part: 'start' | 'end' | 'move';
	/** Where the dragged end goes, or how far the whole block moves. */
	minutes: number;
}): { from: number; to: number } {
	const day = 24 * 60;
	const snap = (value: number) => Math.round(value / DRAG_STEP) * DRAG_STEP;
	const clamp = (value: number, low: number, high: number) =>
		Math.min(Math.max(value, low), Math.max(low, high));
	const side = span.from >= day ? day : 0;
	const latestStart = Math.min(side + day, DAY_RULER_MINUTES) - DRAG_STEP;
	if (part === 'end') {
		const earliest = span.from + DRAG_STEP;
		const latest = Math.min(span.from + day - DRAG_STEP, DAY_RULER_MINUTES);
		return { from: span.from, to: clamp(snap(minutes), earliest, latest) };
	}
	if (part === 'start') {
		const from = clamp(
			snap(minutes),
			Math.max(side, span.to - day + DRAG_STEP),
			Math.min(span.to - DRAG_STEP, latestStart)
		);
		return { from, to: span.to };
	}
	const from = clamp(snap(span.from + minutes), side, latestStart);
	return { from, to: from + (span.to - span.from) };
}

/** A block's end stepped half an hour earlier or later, onto the half hours, and never before its start. */
export function nudgeEnd({
	start,
	end,
	later
}: {
	start: string;
	end: string;
	later: boolean;
}): string {
	const day = 24 * 60;
	const step = 30;
	const [from, to] = [minutes(start), minutes(end)];
	// After the start, counting on into the next morning.
	const at = to >= from ? to : to + day;
	const next = later
		? (Math.floor(at / step) + 1) * step
		: Math.max(from, (Math.ceil(at / step) - 1) * step);
	const time = next % day;
	return `${String(Math.floor(time / 60)).padStart(2, '0')}:${String(time % 60).padStart(2, '0')}`;
}

/** The calendar day an entry was worked on, which is the day after its date when past midnight. */
export function workedOn(entry: Pick<WorkLogEntry, 'date' | 'afterMidnight'>): string {
	return entry.afterMidnight ? addDays(entry.date, 1) : entry.date;
}

/**
 * The days an entry can be dragged onto: the one it was worked on, and, when it started in the
 * small hours, the day before, as the late night it carried on from.
 */
export function dropDays(entry: Pick<WorkLogEntry, 'date' | 'start' | 'afterMidnight'>): string[] {
	const day = workedOn(entry);
	return entry.afterMidnight || (entry.start && entry.start < SMALL_HOURS_END)
		? [addDays(day, -1), day]
		: [];
}

/** Where an entry goes to keep the log in date and start-time order. */
export function insertionIndex({
	entries,
	entry
}: {
	entries: WorkLogEntry[];
	entry: Pick<WorkLogEntry, 'date' | 'start'>;
}): number {
	const key = `${entry.date} ${entry.start ?? '99:99'}`;
	const index = entries.findIndex((other) => `${other.date} ${other.start ?? '99:99'}` > key);
	return index === -1 ? entries.length : index;
}

/** Entries for a client within a period, in log order. */
export function entriesFor({
	entries,
	clientId,
	startDate,
	endDate
}: {
	entries: WorkLogEntry[];
	clientId?: string;
	startDate: string;
	endDate: string;
}): WorkLogEntry[] {
	return entries.filter(
		(entry) =>
			entry.date >= startDate &&
			entry.date <= endDate &&
			(clientId === undefined || entry.clientId === clientId)
	);
}

/** Task names logged before and not hidden, each once, the most recently logged first. */
export function taskNames({
	entries,
	hiddenTasks
}: Pick<WorkLogData, 'entries' | 'hiddenTasks'>): string[] {
	const hidden = new Set(hiddenTasks.filter((task) => task.hidden).map((task) => task.text));
	const latest = new Map<string, string>();
	for (const entry of entries) {
		for (const item of entry.items) {
			if (item.kind !== 'task' || hidden.has(item.text)) continue;
			const date = latest.get(item.text);
			if (!date || entry.date > date) latest.set(item.text, entry.date);
		}
	}
	return [...latest].sort(([, a], [, b]) => b.localeCompare(a)).map(([text]) => text);
}

/** Found items not yet logged on their day, each once. */
export function unloggedItems<T extends { date: string; ref: WorkRef }>({
	entries,
	found
}: {
	entries: WorkLogEntry[];
	found: T[];
}): T[] {
	const logged = new Set(
		entries.flatMap((entry) => entry.items.map((item) => `${entry.date} ${refKey(item)}`))
	);
	return found.filter(({ date, ref }) => {
		const key = `${date} ${refKey(ref)}`;
		if (logged.has(key)) return false;
		logged.add(key);
		return true;
	});
}

/** The log as plain text, one line per item, each item once a day. Sent as the expense notes. */
export function workLogText({
	entries,
	organization
}: {
	entries: WorkLogEntry[];
	organization?: string;
}): string {
	const seen = new Set<string>();
	const lines: string[] = [];
	for (const entry of [...entries].sort((a, b) => a.date.localeCompare(b.date))) {
		for (const ref of entry.items) {
			const key = `${entry.date} ${refKey(ref)}`;
			if (seen.has(key)) continue;
			seen.add(key);
			lines.push(`${formatDMY(entry.date)} | ${workLabel({ ref, organization })}`);
		}
	}
	return lines.length === 0 ? '' : [WORK_LOG_HEADER, ...lines].join('\n');
}

/* ---------------------------------- Rates ---------------------------------- */

/** The rate that applied on a date: the latest change on or before it, else the client's rate. */
export function rateOn(client: Pick<Client, 'rate' | 'rates'>, date: string): number {
	let rate = client.rate;
	let since = '';
	for (const change of client.rates ?? []) {
		if (change.from <= date && change.from >= since) {
			rate = change.rate;
			since = change.from;
		}
	}
	return rate;
}

/** Pay an hour for an entry: its own rate, else the client's rate on its date. */
export function entryRate({
	client,
	entry
}: {
	client: Pick<Client, 'rate' | 'rates'>;
	entry: Pick<WorkLogEntry, 'date' | 'rate'>;
}): number {
	return entry.rate ?? rateOn(client, entry.date);
}

/**
 * What a client's entries earn, each at its own rate. `rate` is that rate when they share one,
 * else the average, and `mixedRates` says which. With no hours logged it is the client's rate on
 * `date`, the rate the time would be billed at, rather than 0.
 */
export function earnings({
	client,
	entries,
	date
}: {
	client: Pick<Client, 'rate' | 'rates'>;
	entries: WorkLogEntry[];
	date: string;
}): { hours: number; amount: number; rate: number; mixedRates: boolean } {
	const paid = entries.filter((entry) => entryHours(entry) > 0);
	const rates = new Set(paid.map((entry) => entryRate({ client, entry })));
	const hours = totalHours(paid);
	const amount = round2(
		paid.reduce((sum, entry) => sum + entryHours(entry) * entryRate({ client, entry }), 0)
	);
	const rate =
		rates.size === 0
			? rateOn(client, date)
			: rates.size === 1
				? [...rates][0]
				: round2(amount / hours);
	return { hours, amount, rate, mixedRates: rates.size > 1 };
}

/** Hours billed at one rate. */
export interface RateLine {
	hours: number;
	rate: number;
}

/** Hours that come from whole minutes, without what adding fractions of them left over. */
const tidyHours = (hours: number) => {
	const minutes = Math.round(hours * 60);
	return Math.abs(hours * 60 - minutes) < 1e-6 ? minutes / 60 : hours;
};

/** The exact hours to bill at each rate, in the order the rates were first used. */
export function linesToBill({
	client,
	entries
}: {
	client: Pick<Client, 'rate' | 'rates'>;
	entries: WorkLogEntry[];
}): RateLine[] {
	const hours = new Map<number, number>();
	for (const entry of entries) {
		const rate = entryRate({ client, entry });
		const worked = entryHours(entry);
		if (worked > 0) hours.set(rate, (hours.get(rate) ?? 0) + worked);
	}
	return [...hours].map(([rate, total]) => ({ hours: tidyHours(total), rate }));
}

/** An invoice's hours at each rate and what they come to, which add up to its amount. */
export function billedLines({
	hours,
	rate,
	amount,
	lines
}: Pick<Invoice, 'hours' | 'rate' | 'amount' | 'lines'>): (RateLine & { amount: number })[] {
	if (lines) {
		return lines.map((line) => ({ ...line, amount: totalCents(line) / 100 }));
	}
	// Hours used to be saved with two decimals, though the exact minutes were billed.
	const exact = Math.round(hours * 60) / 60;
	const billed = [exact, hours].find(
		(hours) => totalCents({ hours, rate }) === Math.round(amount * 100)
	);
	// Several rates used to be saved as their average, rounded, so it takes the amount to tell.
	return [{ hours: billed ?? hours, rate: billed || !hours ? rate : amount / hours, amount }];
}

/**
 * The client with new rate changes, sorted. Its own rate stays the one for dates before the
 * first change, so adding a change never reprices earlier work.
 */
export function withRates({ client, rates }: { client: Client; rates: RateChange[] }): Client {
	const sorted = rates.toSorted((a, b) => a.from.localeCompare(b.from));
	return { ...client, rates: sorted.length > 0 ? sorted : undefined };
}

/**
 * The client with today's rate changed: the rate change that applies today, else, before any
 * change applies, the client's own rate.
 */
export function withCurrentRate({
	client,
	rate,
	today
}: {
	client: Client;
	rate: number;
	today: string;
}): Client {
	const current = (client.rates ?? []).findLast((change) => change.from <= today);
	if (!current) return { ...client, rate };
	return {
		...client,
		rates: client.rates?.map((change) => (change === current ? { ...change, rate } : change))
	};
}

/* ---------------------------------- Clients ---------------------------------- */

/** Open Collective clients used to always be invoiced twice a month, so they keep that. */
export function invoiceFrequency(
	client: Pick<Client, 'frequency' | 'openCollective'>
): InvoiceFrequency {
	return client.frequency ?? (client.openCollective ? 'twice-monthly' : 'monthly');
}

/** The clients you can log new work for and invoice. */
export function activeClients(clients: Client[]): Client[] {
	return clients.filter((client) => !client.archived);
}

/** The rate of the client invoiced through Open Collective, or 0 when there is none. */
export function openCollectiveRate(clients: Client[]): number {
	return defaultClient(clients.filter((client) => client.openCollective))?.rate ?? 0;
}

/** The client a new invoice bills: the one invoiced through Open Collective, or the only one. */
export function defaultClient(clients: Client[]): Client | undefined {
	const active = activeClients(clients);
	return (
		active.find((client) => client.openCollective) ?? (active.length === 1 ? active[0] : undefined)
	);
}

/** The clients to choose from for an entry: the active ones, and the entry's own if archived. */
export function clientChoices({
	clients,
	clientId
}: {
	clients: Client[];
	clientId?: string;
}): Client[] {
	return clients.filter((client) => !client.archived || client.id === clientId);
}

/* ---------------------------------- Invoices ---------------------------------- */

/** The end of the latest period a client was sent an invoice for. Drafts are not sent yet. */
export function lastInvoicedEnd({
	invoices,
	clientId
}: {
	invoices: Invoice[];
	clientId: string;
}): string | undefined {
	let latest: string | undefined;
	for (const invoice of invoices) {
		if (invoice.clientId !== clientId || invoice.status === 'draft') continue;
		if (!latest || invoice.endDate > latest) latest = invoice.endDate;
	}
	return latest;
}

/**
 * A first suggestion for an invoice's number, like ZENOS-2026-09 for September's, or
 * ZENOS-2026-09-2 when another of `invoices` has that one.
 */
export function suggestedInvoiceNumber({
	client,
	startDate,
	invoices
}: {
	client: Pick<Client, 'name'>;
	startDate: string;
	/** Every other invoice you have. */
	invoices: Pick<Invoice, 'number'>[];
}): string {
	const prefix = client.name
		.trim()
		.toUpperCase()
		.replace(/[^A-Z0-9]+/g, '-')
		.replace(/^-|-$/g, '');
	const number = `${prefix || 'INVOICE'}-${startDate.slice(0, 7)}`;
	const taken = new Set(invoices.map((invoice) => invoice.number));
	let suggestion = number;
	for (let copy = 2; taken.has(suggestion); copy++) suggestion = `${number}-${copy}`;
	return suggestion;
}

/* ---------------------------------- Invoices by email ---------------------------------- */

export const DEFAULT_LINE_ITEM = 'Maintenance and development';
export const DEFAULT_EMAIL_SUBJECT = 'Invoice for {period}';
export const DEFAULT_EMAIL_MESSAGE =
	"Hi,\n\nI've attached the invoice for {period}.\n\nKind regards,";

/** "September 2026" for a whole month, else "16/10/2026 – 31/10/2026". */
export function periodLabel({
	startDate,
	endDate
}: Pick<Invoice, 'startDate' | 'endDate'>): string {
	const start = parseIsoDate(startDate);
	const wholeMonth =
		startDate.endsWith('-01') &&
		monthOf(startDate) === monthOf(endDate) &&
		addDays(endDate, 1).endsWith('-01');
	return wholeMonth
		? start.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
		: `${formatDMY(startDate)} – ${formatDMY(endDate)}`;
}

export const DEFAULT_PAYMENT_DAYS = 14;

/** The VAT a client is charged now. */
export function clientTax(client: Pick<Client, 'tax'>): Tax {
	return client.tax ?? { category: 'outside-scope' };
}

/** What an invoice comes to, step by step, in whole cents so the parts always add up. */
export function invoiceTotals({
	invoice,
	client
}: {
	invoice: Pick<Invoice, 'amount' | 'adjustments' | 'credit' | 'tax'>;
	client: Pick<Client, 'tax'>;
}): {
	/** The hours at their rates. */
	lines: number;
	/** Taken off and added by the adjustments, each as a positive amount. */
	allowances: number;
	charges: number;
	/** What tax is worked out on. */
	net: number;
	tax: number;
	total: number;
	/** The credit used, never more than the total. */
	credit: number;
	due: number;
	rate: number;
	category: TaxCategory;
} {
	const cents = (amount: number) => Math.round(amount * 100);
	const { category, rate: percent = 0 } = invoice.tax ?? clientTax(client);
	const rate = category === 'standard' ? percent : 0;
	const lines = cents(invoice.amount);
	let allowances = 0;
	let charges = 0;
	for (const { kind, amount } of invoice.adjustments ?? []) {
		if (kind === 'take-off') allowances += cents(amount);
		else charges += cents(amount);
	}
	const net = lines - allowances + charges;
	const tax = Math.round((net * rate) / 100);
	const total = net + tax;
	const credit = Math.min(cents(invoice.credit ?? 0), Math.max(0, total));
	return {
		lines: lines / 100,
		allowances: allowances / 100,
		charges: charges / 100,
		net: net / 100,
		tax: tax / 100,
		total: total / 100,
		credit: credit / 100,
		due: (total - credit) / 100,
		rate,
		category
	};
}

/**
 * The credit a client has left: what they overpaid on paid invoices, less what other invoices
 * have used. `exceptId` leaves out the invoice being written, so its own credit is not counted.
 */
export function availableCredit({
	invoices,
	client,
	exceptId
}: {
	invoices: Invoice[];
	client: Pick<Client, 'id' | 'tax'>;
	exceptId?: string;
}): number {
	let cents = 0;
	for (const invoice of invoices) {
		if (invoice.clientId !== client.id || invoice.id === exceptId) continue;
		if (invoice.status === 'paid' && invoice.paidAmount !== undefined) {
			const { due } = invoiceTotals({ invoice, client });
			cents += Math.max(0, Math.round(invoice.paidAmount * 100) - Math.round(due * 100));
		}
		cents -= Math.round((invoice.credit ?? 0) * 100);
	}
	return Math.max(0, cents) / 100;
}

/** The invoice's date of issue and due date: when it was sent, or today for one not sent yet. */
export function invoiceDates({
	invoice,
	client,
	today
}: {
	invoice: Pick<Invoice, 'sentOn' | 'dueOn'>;
	client: Pick<Client, 'paymentDays'>;
	today: string;
}): { issuedOn: string; dueOn: string } {
	const issuedOn = invoice.sentOn ?? today;
	return {
		issuedOn,
		dueOn: invoice.dueOn ?? addDays(issuedOn, client.paymentDays ?? DEFAULT_PAYMENT_DAYS)
	};
}

/** The ISO 3166-1 codes, which e-invoices only take. */
const COUNTRY_CODES = new Set(
	(
		'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ ' +
		'BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM ' +
		'DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS ' +
		'GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN ' +
		'KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ ' +
		'MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM ' +
		'PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV ' +
		'SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI ' +
		'VN VU WF WS YE YT ZA ZM ZW'
	).split(' ')
);

/** The ISO code of a country as typed, like GB for UK, or `undefined` when it is not one. */
export function countryCode(country: string): string | undefined {
	const typed = country.trim().toUpperCase();
	const code = typed === 'UK' ? 'GB' : typed;
	return COUNTRY_CODES.has(code) ? code : undefined;
}

/** Whether an address has the parts every e-invoice needs: a city and a country that exists. */
export function addressComplete(address: Address | undefined): boolean {
	return !!address?.city.trim() && countryCode(address.country) !== undefined;
}

/** What the invoice still needs before it can be made, said as things to add. */
export function invoiceMissing({
	invoicing,
	client
}: {
	invoicing: Invoicing | undefined;
	client: Client;
}): string[] {
	return [
		...(invoicing?.name.trim() ? [] : ['your name']),
		...(addressComplete(invoicing?.address) ? [] : ['your city and country']),
		...(invoicing?.accountNumber.trim() ? [] : ['your bank account']),
		...(addressComplete(client.address) ? [] : [`${client.name}’s city and country`]),
		...(client.tax?.category === 'standard' && !client.tax.rate
			? [`${client.name}’s VAT rate`]
			: []),
		...(client.tax?.category === 'reverse-charge' && !client.vatId?.trim()
			? [`${client.name}’s VAT number`]
			: []),
		...(client.tax?.category === 'reverse-charge' && !invoicing?.vatId.trim()
			? ['your VAT number']
			: [])
	];
}

/**
 * A subject or message with the invoice filled in: `{period}`, `{number}`, `{amount}` (what is
 * due, like $1,785.00 USD) and `{name}` (yours).
 */
export function fillTemplate({
	template,
	invoice,
	amount,
	name
}: {
	template: string;
	invoice: Pick<Invoice, 'startDate' | 'endDate' | 'number'>;
	amount: string;
	name: string;
}): string {
	return template
		.replaceAll('{period}', periodLabel(invoice))
		.replaceAll('{number}', invoice.number ?? '')
		.replaceAll('{amount}', amount)
		.replaceAll('{name}', name)
		.trim();
}

/** A link that opens your mail app with the invoice's email written. The PDF is attached by hand. */
export function invoiceEmailHref({
	client,
	invoice,
	invoicing
}: {
	client: Pick<Client, 'email' | 'emailSubject' | 'emailMessage' | 'tax' | 'currency'>;
	invoice: Pick<
		Invoice,
		'startDate' | 'endDate' | 'number' | 'amount' | 'adjustments' | 'credit' | 'tax' | 'currency'
	>;
	invoicing: Pick<Invoicing, 'name'> | undefined;
}): string {
	const { due } = invoiceTotals({ invoice, client });
	const values = {
		invoice,
		amount: `${new Intl.NumberFormat('en-US', { style: 'currency', currency: invoice.currency }).format(due)} ${invoice.currency}`,
		name: invoicing?.name.trim() ?? ''
	};
	const subject = fillTemplate({
		template: client.emailSubject || DEFAULT_EMAIL_SUBJECT,
		...values
	});
	const body = fillTemplate({ template: client.emailMessage || DEFAULT_EMAIL_MESSAGE, ...values });
	const query = `subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
	return `mailto:${encodeURIComponent(client.email?.trim() ?? '').replaceAll('%40', '@')}?${query}`;
}

/** "Zenos_Invoice_2026_09", the PDF's name. A second invoice in a month adds its first day. */
export function invoiceFileName({
	client,
	invoice
}: {
	client: Pick<Client, 'name'>;
	invoice: Pick<Invoice, 'startDate'>;
}): string {
	const name = client.name
		.trim()
		.replace(/[^A-Za-z0-9]+/g, '_')
		.replace(/^_|_$/g, '');
	const [year, month, day] = invoice.startDate.split('-');
	return [name || 'Invoice', 'Invoice', year, month, ...(day === '01' ? [] : [day])].join('_');
}

/** One line of an invoice's work log: the day and what was worked on. */
export interface LogLine {
	/** Like 02/09/2026. */
	date: string;
	/** Like "web PR #8", or a task as written. */
	work: string;
}

/**
 * The work log as the invoice lists it, each item once a day. When everything is in one
 * organization, its name is left out.
 */
export function invoiceLogLines(entries: WorkLogEntry[]): LogLine[] {
	const owners = new Set(
		entries.flatMap((entry) =>
			entry.items.flatMap((ref) => (ref.kind === 'task' ? [] : [ref.owner.toLowerCase()]))
		)
	);
	const seen = new Set<string>();
	const lines: LogLine[] = [];
	for (const entry of [...entries].sort((a, b) => a.date.localeCompare(b.date))) {
		for (const ref of entry.items) {
			const key = `${entry.date} ${refKey(ref)}`;
			if (seen.has(key)) continue;
			seen.add(key);
			const organization = owners.size === 1 ? [...owners][0] : undefined;
			lines.push({ date: formatDMY(entry.date), work: workLabel({ ref, organization }) });
		}
	}
	return lines;
}

/* ---------------------------------- Calendar ---------------------------------- */

/** "2026-10" → every date in October 2026. */
export function monthDates(month: string): string[] {
	const [year, monthIndex] = month.split('-').map(Number);
	const days = new Date(year, monthIndex, 0).getDate();
	return Array.from({ length: days }, (_, i) => toIsoDate(new Date(year, monthIndex - 1, i + 1)));
}

export function monthOf(date: string): string {
	return date.slice(0, 7);
}

export function addMonths(month: string, count: number): string {
	const [year, monthIndex] = month.split('-').map(Number);
	return toIsoDate(new Date(year, monthIndex - 1 + count, 1)).slice(0, 7);
}

export function isWeekday(date: string): boolean {
	const day = parseIsoDate(date).getDay();
	return day !== 0 && day !== 6;
}

export type DayKind = 'work' | 'weekend' | 'holiday';

export interface DaySummary {
	date: string;
	kind: DayKind;
	/** The holiday's name. */
	name?: string;
	expected: number;
	logged: number;
	/** Hours per client id. */
	byClient: Record<string, number>;
	cumulativeExpected: number;
	cumulativeLogged: number;
}

export interface ClientTotal {
	client: Client;
	hours: number;
	amount: number;
	/** Earned per hour: the one rate used, or the average when entries used several. */
	rate: number;
	mixedRates: boolean;
	/** The client's share of the month's expected hours, when it has one. */
	target?: number;
}

export interface MonthSummary {
	month: string;
	days: DaySummary[];
	weekdays: number;
	holidays: number;
	workingDays: number;
	expected: number;
	logged: number;
	/** Expected by the end of `today`, or the whole month once it is over. */
	expectedSoFar: number;
	/** Logged minus expected so far: positive when ahead. */
	pace: number;
	/** Working days left, counting today. */
	workingDaysLeft: number;
	/** Hours still to log this month. */
	remaining: number;
	/** Hours a working day to finish the month on target. */
	neededPerDay: number;
	clients: ClientTotal[];
	/** Earnings per currency. */
	amounts: Record<string, number>;
}

export function summarizeMonth({
	data,
	month,
	today
}: {
	data: WorkLogData;
	month: string;
	today: string;
}): MonthSummary {
	const holidays = observedHolidays(data).dates;
	const entries = data.entries.filter((entry) => monthOf(entry.date) === month);

	let cumulativeExpected = 0;
	let cumulativeLogged = 0;
	const days = monthDates(month).map((date): DaySummary => {
		const kind: DayKind = !isWeekday(date) ? 'weekend' : holidays.has(date) ? 'holiday' : 'work';
		const byClient: Record<string, number> = {};
		for (const entry of entries) {
			if (entry.date !== date) continue;
			byClient[entry.clientId] = (byClient[entry.clientId] ?? 0) + entryHours(entry);
		}
		const hours = Object.values(byClient).reduce((sum, hours) => sum + hours, 0);
		// Rounded only to show, as three entries of 20 minutes are an hour, not 0.99.
		for (const id of Object.keys(byClient)) byClient[id] = round2(byClient[id]);
		const expected = kind === 'work' ? data.hoursPerDay : 0;
		cumulativeExpected += expected;
		cumulativeLogged += hours;
		return {
			date,
			kind,
			name: holidays.get(date),
			expected,
			logged: round2(hours),
			byClient,
			cumulativeExpected: round2(cumulativeExpected),
			cumulativeLogged: round2(cumulativeLogged)
		};
	});

	const weekdays = days.filter((day) => day.kind !== 'weekend').length;
	const workingDays = days.filter((day) => day.kind === 'work').length;
	const expected = round2(workingDays * data.hoursPerDay);
	const logged = days.at(-1)?.cumulativeLogged ?? 0;
	const past = days.filter((day) => day.date <= today);
	const expectedSoFar = past.at(-1)?.cumulativeExpected ?? 0;
	const workingDaysLeft = days.filter((day) => day.kind === 'work' && day.date >= today).length;
	const remaining = Math.max(0, round2(expected - logged));

	const monthEnd = days.at(-1)?.date ?? today;
	const clients = data.clients
		.map((client): ClientTotal => {
			const own = entries.filter((entry) => entry.clientId === client.id);
			const target =
				client.targetShare === undefined || client.archived
					? undefined
					: round2((expected * client.targetShare) / 100);
			return { client, ...earnings({ client, entries: own, date: monthEnd }), target };
		})
		.filter((total) => total.hours > 0 || total.target !== undefined);
	const amounts: Record<string, number> = {};
	for (const { client, amount } of clients) {
		amounts[client.currency] = round2((amounts[client.currency] ?? 0) + amount);
	}

	return {
		month,
		days,
		weekdays,
		holidays: days.filter((day) => day.kind === 'holiday').length,
		workingDays,
		expected,
		logged,
		expectedSoFar,
		pace: round2(logged - expectedSoFar),
		workingDaysLeft,
		remaining,
		neededPerDay: workingDaysLeft > 0 ? round2(remaining / workingDaysLeft) : remaining,
		clients,
		amounts
	};
}

/** An amount in the exchange currency, when the work log has a rate for it. */
export function converted({
	data,
	amounts
}: {
	data: WorkLogData;
	amounts: Record<string, number>;
}): number | undefined {
	const exchange = data.exchange;
	if (!exchange) return undefined;
	let total = 0;
	for (const [currency, amount] of Object.entries(amounts)) {
		if (currency === exchange.to) total += amount;
		else if (currency === exchange.from) total += amount * exchange.rate;
		else return undefined;
	}
	return round2(total);
}

/* ---------------------------------- Holidays ---------------------------------- */

const DMY = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/;

function readDate(text: string): string | undefined {
	const value = text.trim();
	const dmy = DMY.exec(value);
	const iso = dmy ? `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}` : value;
	// 31/04 reads as 1 May, so only a date that comes back the same exists.
	return /^\d{4}-\d{2}-\d{2}$/.test(iso) && toIsoDate(parseIsoDate(iso)) === iso ? iso : undefined;
}

function splitRow(line: string): string[] {
	const separator = line.includes('\t') ? '\t' : ',';
	const cells: string[] = [];
	let cell = '';
	let quoted = false;
	for (const char of line) {
		if (char === '"') quoted = !quoted;
		else if (char === separator && !quoted) {
			cells.push(cell);
			cell = '';
		} else cell += char;
	}
	cells.push(cell);
	return cells.map((value) => value.trim());
}

/**
 * Days off from CSV or rows pasted from a spreadsheet: a date (YYYY-MM-DD or DD/MM/YYYY) and a
 * name, in either order. A header row and blank lines are skipped.
 */
export function parseDaysOff(text: string): { days: DayOff[]; skipped: string[] } {
	const days: DayOff[] = [];
	const skipped: string[] = [];
	for (const line of text.split(/\r?\n/)) {
		if (!line.trim()) continue;
		const cells = splitRow(line);
		const dateIndex = cells.findIndex((cell) => readDate(cell));
		if (dateIndex === -1) {
			skipped.push(line);
			continue;
		}
		const name = cells.filter((_, index) => index !== dateIndex).find(Boolean) ?? '';
		days.push({ date: readDate(cells[dateIndex])!, name });
	}
	return { days, skipped };
}

/**
 * Public holidays by the date they are taken off. With `replaceHolidays`, one on a weekend also
 * gives a weekday that is not already a holiday: the one before for a Saturday, as most employers in
 * Malaysia give the Friday, and the one after for a Sunday. `replacedOn` maps each such holiday to
 * that weekday.
 */
export function observedHolidays(data: Pick<WorkLogData, 'holidays' | 'replaceHolidays'>): {
	dates: Map<string, string>;
	replacedOn: Map<string, string>;
} {
	const sorted = [...data.holidays].sort((a, b) => a.date.localeCompare(b.date));
	const dates = new Map(
		sorted.filter((day) => isWeekday(day.date)).map((day) => [day.date, day.name])
	);
	const replacedOn = new Map<string, string>();
	if (!data.replaceHolidays) return { dates, replacedOn };
	for (const day of sorted) {
		if (isWeekday(day.date)) continue;
		const step = parseIsoDate(day.date).getDay() === 6 ? -1 : 1;
		let next = addDays(day.date, step);
		while (!isWeekday(next) || dates.has(next)) next = addDays(next, step);
		dates.set(next, day.name ? `${day.name} (replacement)` : 'Replacement holiday');
		replacedOn.set(day.date, next);
	}
	return { dates, replacedOn };
}

/** Add days off, replacing any on the same date, kept in date order. */
export function mergeDaysOff({ list, days }: { list: DayOff[]; days: DayOff[] }): number {
	let added = 0;
	for (const day of days) {
		const existing = list.findIndex((other) => other.date === day.date);
		if (existing !== -1) {
			list[existing] = day;
			continue;
		}
		const index = list.findIndex((other) => other.date > day.date);
		list.splice(index === -1 ? list.length : index, 0, day);
		added++;
	}
	return added;
}

/* ---------------------------------- Sync ---------------------------------- */

export function nowIso(): string {
	return new Date().toISOString();
}

/* ---------------------------------- Take-home ---------------------------------- */

/** An amount in your home currency: the exchange's, else the one currency you are paid in. */
export function homeAmount({
	data,
	amounts
}: {
	data: WorkLogData;
	amounts: Record<string, number>;
}): { amount: number; currency: string } | undefined {
	if (data.exchange) {
		const amount = converted({ data, amounts });
		return amount === undefined ? undefined : { amount, currency: data.exchange.to };
	}
	const currencies = Object.keys(amounts);
	const currency = currencies[0] ?? activeClients(data.clients)[0]?.currency;
	if (currencies.length > 1 || !currency) return undefined;
	return { amount: round2(amounts[currency] ?? 0), currency };
}

/** What a progressive scale takes from `income`: each band's rate on the part within it. */
export function bandsTax({ income, bands }: { income: number; bands: Band[] }): number {
	const sorted = [...bands].sort((a, b) => (a.upTo ?? Infinity) - (b.upTo ?? Infinity));
	let tax = 0;
	let floor = 0;
	for (const band of sorted) {
		const top = band.upTo ?? Infinity;
		if (income > floor) tax += ((Math.min(income, top) - floor) * band.rate) / 100;
		floor = top;
	}
	return round2(tax);
}

/** Your deductions in the order they are taken. */
export function orderedDeductions(deductions: Deduction[]): Deduction[] {
	return [...deductions].sort((a, b) => a.order - b.order);
}

/** A deduction's name for another year: "Income tax 2026" becomes "Income tax 2027". */
export function nameForYear({ name, year }: { name: string; year: number }): string {
	return name.replace(/\b20\d{2}\b/, String(year));
}

/** Whether a deduction takes over from another the year after it ends, like 2027's income tax from 2026's. */
export function carriesOn({ earlier, later }: { earlier: Deduction; later: Deduction }): boolean {
	const withoutYear = (name: string) => name.replace(/\s*\b20\d{2}\b/, '').trim();
	return (
		later.fromYear !== undefined &&
		later.fromYear - 1 === earlier.toYear &&
		later.fromYear <= (later.toYear ?? Infinity) &&
		withoutYear(later.name) === withoutYear(earlier.name)
	);
}

/** Your deductions in the order they are taken, each with the ones that carry it on in later years. */
export function deductionChains(deductions: Deduction[]): Deduction[][] {
	const ordered = orderedDeductions(deductions);
	const firsts = ordered.filter(
		(later) => !ordered.some((earlier) => carriesOn({ earlier, later }))
	);
	const taken = new Set<string>();
	const chains: Deduction[][] = [];
	// After the firsts come any left over: a second one for the same year as another.
	for (const first of [...firsts, ...ordered]) {
		const chain: Deduction[] = [];
		let next: Deduction | undefined = first;
		while (next && !taken.has(next.id)) {
			taken.add(next.id);
			chain.push(next);
			const earlier: Deduction = next;
			next = ordered.find((later) => !taken.has(later.id) && carriesOn({ earlier, later }));
		}
		if (chain.length > 0) chains.push(chain);
	}
	return chains;
}

/** Whether a deduction is taken in a year. */
export function coversYear({ fromYear, toYear }: Deduction, year: number): boolean {
	return year >= (fromYear ?? -Infinity) && year <= (toYear ?? Infinity);
}

/**
 * The years the last of a chain can be changed from: the one after it ends, or else this year and
 * the next, when a new year's rates are known.
 */
export function yearsToChangeFrom({
	last: { fromYear = -Infinity, toYear },
	thisYear
}: {
	last: Deduction;
	thisYear: number;
}): number[] {
	if (toYear !== undefined) return [toYear + 1];
	const years = [thisYear, thisYear + 1].filter((year) => year > fromYear);
	return years.length > 0 ? years : [fromYear + 1];
}

/** What each deduction takes from a gross pay, in order, and what is left. */
function deduct({
	gross,
	months,
	perYear,
	deductions
}: {
	gross: number;
	/** The months the pay is for, as a fixed amount is taken in each. */
	months: number;
	/** How many of this pay make the year that yearly bands are taken from. */
	perYear: number;
	deductions: Deduction[];
}): { lines: { deduction: Deduction; amount: number }[]; net: number } {
	let left = gross;
	const lines = orderedDeductions(deductions).map((deduction) => {
		const base = deduction.base === 'remaining' ? left : gross;
		const { bands = [] } = deduction;
		const raw =
			deduction.kind === 'percent'
				? (base * (deduction.rate ?? 0)) / 100
				: deduction.kind === 'fixed'
					? (deduction.amount ?? 0) * months
					: deduction.yearly
						? bandsTax({ income: base * perYear, bands }) / perYear
						: months > 0
							? bandsTax({ income: base / months, bands }) * months
							: 0;
		const amount = round2(Math.max(0, raw));
		left = round2(left - amount);
		return { deduction, amount };
	});
	return { lines, net: left };
}

/** What each deduction takes from a month's gross pay, in order, and what is left. */
export function takeHome({ gross, deductions }: { gross: number; deductions: Deduction[] }) {
	return deduct({ gross, months: 1, perYear: 12, deductions });
}

/** A year's months from the first one logged, like "2026-10". */
function countedMonths({ data, year }: { data: WorkLogData; year: number }): string[] {
	const firstLogged = data.entries.reduce(
		(first, entry) => (monthOf(entry.date) < first ? monthOf(entry.date) : first),
		'9999-12'
	);
	return Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`).filter(
		(month) => month >= firstLogged
	);
}

/** The days off allowance in hours, or 0 without one. */
function allowanceHours({ allowance, hoursPerDay }: WorkLogData): number {
	return (allowance?.days ?? 0) * hoursPerDay;
}

/** The hours months are short by the end of today, as a pace counts them: below zero when over. */
function hoursShort(months: MonthSummary[]): number {
	return months.reduce((sum, month) => sum + (month.expectedSoFar - month.logged), 0);
}

/** The hours days are short before today, for what is left to work, as today can still be worked. */
function hoursShortBefore({ days, today }: { days: DaySummary[]; today: string }): number {
	return days
		.filter((day) => day.date < today)
		.reduce((sum, day) => sum + day.expected - day.logged, 0);
}

/**
 * The hours of the days off allowance still free for a month: what the hours short in the year's
 * earlier months have not used up.
 */
function allowanceLeft({
	data,
	month,
	today
}: {
	data: WorkLogData;
	month: string;
	today: string;
}): number {
	if (!data.allowance) return 0;
	const earlier = countedMonths({ data, year: yearOf(month) })
		.filter((other) => other < month)
		.map((other) => summarizeMonth({ data, month: other, today }));
	return Math.max(0, allowanceHours(data) - Math.max(0, hoursShort(earlier)));
}

/**
 * The hours a month fell short before today that the days off allowance covers, so they are days
 * off taken rather than hours to make up.
 */
function coveredShortfall({
	data,
	summary,
	today
}: {
	data: WorkLogData;
	summary: MonthSummary;
	today: string;
}): number {
	const short = hoursShortBefore({ days: summary.days, today });
	if (short <= 0) return 0;
	return round2(Math.min(short, allowanceLeft({ data, month: summary.month, today })));
}

/**
 * The hours of a month still to work: what is left of it, less the hours short before today that
 * days off cover. December also leaves out the days off still free, as they do not carry over to
 * the next year, so they are days to take before it ends.
 */
function hoursToWork({
	data,
	summary,
	today
}: {
	data: WorkLogData;
	summary: MonthSummary;
	today: string;
}): { remaining: number; daysOffToTake: number } {
	const covered = coveredShortfall({ data, summary, today });
	const remaining = Math.max(0, round2(summary.remaining - covered));
	if (!summary.month.endsWith('-12') || data.hoursPerDay <= 0) {
		return { remaining, daysOffToTake: 0 };
	}
	const free = allowanceLeft({ data, month: summary.month, today }) - covered;
	const toTake = Math.max(0, Math.min(free, remaining));
	return { remaining: round2(remaining - toTake), daysOffToTake: toTake / data.hoursPerDay };
}

/**
 * What the hours left ask of each day still to work: the working days left, less the days off to
 * take, and less today once its hours are in, or a full day logged would still count as one to work.
 */
function perDay({
	days,
	today,
	remaining,
	workingDaysLeft,
	daysOffToTake
}: {
	days: DaySummary[];
	today: string;
	remaining: number;
	workingDaysLeft: number;
	daysOffToTake: number;
}): { neededPerDay: number; daysOffToTake: number; workingDaysLeft: number } {
	const done = days.some(
		(day) => day.date === today && day.kind === 'work' && day.logged >= day.expected
	);
	const left = workingDaysLeft - (done ? 1 : 0) - daysOffToTake;
	const tenth = (value: number) => Math.round(value * 10) / 10;
	return {
		neededPerDay: round2(left > 0 ? remaining / Math.max(1, left) : remaining),
		daysOffToTake: tenth(daysOffToTake),
		workingDaysLeft: Math.max(0, tenth(left))
	};
}

/**
 * A month's pace with the hours short that the days off allowance covers taken as days off: the
 * pace is behind only by what the allowance does not cover, and the hours a day that finish the
 * month leave out the days off already taken. Hours over count as days off earned, below zero.
 * In December the days off still free are taken too: `daysOffToTake` of the working days left,
 * with the hours a day over the days that remain.
 */
export function monthPace({
	data,
	summary,
	today
}: {
	data: WorkLogData;
	summary: MonthSummary;
	today: string;
}): {
	pace: number;
	daysOff: number;
	neededPerDay: number;
	/** Hours still to work this month. */
	remaining: number;
	daysOffToTake: number;
	/** Working days left, less the days off to take, and less today once its hours are in. */
	workingDaysLeft: number;
} {
	const { remaining, daysOffToTake } = hoursToWork({ data, summary, today });
	const rest = {
		remaining,
		...perDay({
			days: summary.days,
			today,
			remaining,
			workingDaysLeft: summary.workingDaysLeft,
			daysOffToTake
		})
	};
	if (data.hoursPerDay <= 0) return { pace: summary.pace, daysOff: 0, ...rest };
	// Hours over are days off earned, counted as days off below none.
	if (summary.pace >= 0)
		return {
			pace: summary.pace,
			daysOff: -Math.round((summary.pace / data.hoursPerDay) * 10) / 10 || 0,
			...rest
		};
	const covered = Math.min(-summary.pace, allowanceLeft({ data, month: summary.month, today }));
	return {
		pace: round2(summary.pace + covered),
		daysOff: Math.round((covered / data.hoursPerDay) * 10) / 10,
		...rest
	};
}

/**
 * The month's earnings so far, and where they could end if the hours still expected are worked:
 * at each client's share of the hours (average), all at the lowest rate, or all at the highest.
 * Hours short that days off cover are not expected to be made up, nor are December's days off
 * still to take, and `remaining` is the hours that are. A rate that changes mid-month counts as
 * the whole month's, on purpose: a mid-month raise applies to the whole month. In your home currency, or `undefined`
 * when the clients' currencies cannot be added up.
 */
export function monthProjection({
	data,
	summary,
	today
}: {
	data: WorkLogData;
	summary: MonthSummary;
	today: string;
}):
	| {
			earned: number;
			low: number;
			average: number;
			high: number;
			remaining: number;
			currency: string;
	  }
	| undefined {
	const earned = homeAmount({ data, amounts: summary.amounts });
	if (!earned) return undefined;
	const lastDay = monthDates(summary.month).at(-1)!;
	const clients = activeClients(data.clients).flatMap((client) => {
		const home = homeAmount({ data, amounts: { [client.currency]: rateOn(client, lastDay) } });
		return home && home.currency === earned.currency ? [{ client, rate: home.amount }] : [];
	});
	if (clients.length === 0)
		return {
			...earned,
			earned: earned.amount,
			low: earned.amount,
			average: earned.amount,
			high: earned.amount,
			remaining: 0
		};
	const { remaining } = hoursToWork({ data, summary, today });
	const rates = clients.map(({ rate }) => rate);
	const mean = rates.reduce((sum, rate) => sum + rate, 0) / rates.length;
	// Hours each client still has toward its share, then the rest at the clients' average rate.
	let assigned = 0;
	let byShare = 0;
	for (const { client, rate } of clients) {
		const total = summary.clients.find((other) => other.client.id === client.id);
		if (total?.target === undefined) continue;
		const left = Math.min(Math.max(0, total.target - total.hours), remaining - assigned);
		assigned += left;
		byShare += left * rate;
	}
	const rest = Math.max(0, remaining - assigned);
	return {
		currency: earned.currency,
		earned: earned.amount,
		low: round2(earned.amount + remaining * Math.min(...rates)),
		average: round2(earned.amount + byShare + rest * mean),
		high: round2(earned.amount + remaining * Math.max(...rates)),
		remaining
	};
}

/**
 * The deductions that take something in a year: one not yet given a rate, amount or bands takes
 * nothing, nor does one outside its years.
 */
export function deductionsIn({
	deductions,
	year
}: {
	deductions: Deduction[];
	year: number;
}): Deduction[] {
	// Numbered by chain, so each year's is taken where the one it carries on was.
	const ordered = deductionChains(deductions)
		.flat()
		.map((deduction, order) => ({ ...deduction, order }));
	return ordered.filter(
		(deduction) =>
			coversYear(deduction, year) &&
			(deduction.kind === 'percent'
				? deduction.rate !== undefined
				: deduction.kind === 'fixed'
					? deduction.amount !== undefined
					: (deduction.bands?.length ?? 0) > 0)
	);
}

/** The year of a month like "2026-10". */
export function yearOf(month: string): number {
	return Number(month.slice(0, 4));
}

/**
 * What your deductions leave of a month's pay in your home currency, the take-home table's net:
 * the pay itself when there are none, and `undefined` when its currencies cannot be added up.
 */
export function monthNet({
	data,
	month,
	amounts
}: {
	data: WorkLogData;
	/** Like "2026-10". */
	month: string;
	amounts: Record<string, number>;
}): { amount: number; currency: string } | undefined {
	const gross = homeAmount({ data, amounts });
	return (
		gross && {
			amount: takeHome({
				gross: gross.amount,
				deductions: deductionsIn({ deductions: data.deductions, year: yearOf(month) })
			}).net,
			currency: gross.currency
		}
	);
}

/** A year's average month: its hours, and its pay with what each deduction takes from it. */
export interface MonthlyAverage {
	/** The months averaged: those finished, as a month under way would pull the average down. */
	months: number;
	hours: number;
	expected: number;
	/** Each client's hours, by its id. */
	clients: Record<string, number>;
	/** `undefined` when the months' currencies cannot be added up. */
	pay?: {
		currency: string;
		gross: number;
		lines: { deduction: Deduction; amount: number }[];
		net: number;
	};
}

/**
 * The average of a year's finished months, with deductions taken a month at a time as each month's
 * pay has them. `undefined` until a month of the year is over.
 */
export function monthlyAverage({
	data,
	summary,
	today
}: {
	data: WorkLogData;
	summary: YearSummary;
	today: string;
}): MonthlyAverage | undefined {
	const thisMonth = monthOf(today);
	const months = summary.months.filter((month) => month.month < thisMonth);
	if (months.length === 0) return undefined;

	const amounts: Record<string, number> = {};
	const clients: Record<string, number> = {};
	for (const month of months) {
		for (const [currency, amount] of Object.entries(month.amounts)) {
			amounts[currency] = round2((amounts[currency] ?? 0) + amount);
		}
		for (const total of month.clients) {
			clients[total.client.id] = (clients[total.client.id] ?? 0) + total.hours;
		}
	}
	for (const id of Object.keys(clients)) clients[id] = round2(clients[id] / months.length);
	const earned = homeAmount({ data, amounts });
	const gross = earned && round2(earned.amount / months.length);
	return {
		months: months.length,
		hours: round2(months.reduce((sum, month) => sum + month.logged, 0) / months.length),
		expected: round2(months.reduce((sum, month) => sum + month.expected, 0) / months.length),
		clients,
		pay:
			earned && gross !== undefined
				? {
						currency: earned.currency,
						gross,
						...takeHome({
							gross,
							deductions: deductionsIn({
								deductions: data.deductions,
								year: yearOf(months[0].month)
							})
						})
					}
				: undefined
	};
}

/**
 * What each deduction takes from `months` months of gross pay, in order, and what is left. Unlike
 * a month at a time, yearly bands are applied to the whole gross, as tax is charged on the year.
 */
export function yearTakeHome({
	gross,
	months,
	deductions
}: {
	gross: number;
	months: number;
	deductions: Deduction[];
}) {
	return deduct({ gross, months, perYear: 1, deductions });
}

/** A year's hours against what you expected, and its earnings, from the first month you logged. */
export interface YearSummary {
	/** Each month counted, from January or the first month you logged, to December. */
	months: MonthSummary[];
	/** Expected over all the months counted. */
	expected: number;
	expectedSoFar: number;
	logged: number;
	/** Logged minus expected so far: positive when ahead. */
	pace: number;
	/** Hours still to log to reach the year's expected hours. */
	remaining: number;
	/** Working days left in the year, counting today. */
	workingDaysLeft: number;
	/** Hours a working day to end the year on target, catching up on any shortfall. */
	neededPerDay: number;
	/** Running totals by day through the year, with logged only up to today. */
	days: { date: string; expected: number; logged: number | null }[];
	/**
	 * Earned so far in your home currency, and where the year could end if the hours still expected
	 * are worked at each client's current rate and share. `undefined` when currencies cannot be added.
	 */
	earnings?: {
		currency: string;
		earned: number;
		projected: number;
		/** The months counted up to and including this one, and in all. */
		monthsSoFar: number;
		months: number;
	};
}

export function summarizeYear({
	data,
	year,
	today
}: {
	data: WorkLogData;
	year: number;
	today: string;
}): YearSummary {
	const thisMonth = monthOf(today);
	const months = countedMonths({ data, year }).map((month) =>
		summarizeMonth({ data, month, today })
	);

	let expected = 0;
	let logged = 0;
	const days: YearSummary['days'] = [];
	for (const summary of months) {
		for (const day of summary.days) {
			expected += day.expected;
			logged = round2(logged + day.logged);
			days.push({ date: day.date, expected, logged: day.date <= today ? logged : null });
		}
	}
	const expectedSoFar = months.reduce((sum, summary) => sum + summary.expectedSoFar, 0);
	const workingDaysLeft = months.reduce((sum, summary) => sum + summary.workingDaysLeft, 0);
	const remaining = Math.max(0, round2(expected - logged));

	let earnings: YearSummary['earnings'];
	const amounts: Record<string, number> = {};
	for (const summary of months) {
		for (const [currency, amount] of Object.entries(summary.amounts)) {
			amounts[currency] = round2((amounts[currency] ?? 0) + amount);
		}
	}
	const earned = homeAmount({ data, amounts });
	if (earned) {
		// A month gone by is what you earned in it; this month and later add the hours still expected,
		// less the days off still to take, which no month can be given.
		let projected = 0;
		let ahead = 0;
		let hours = 0;
		let short = 0;
		for (const summary of months) {
			if (summary.month < thisMonth) {
				projected += homeAmount({ data, amounts: summary.amounts })?.amount ?? 0;
				short += summary.expected - summary.logged;
				continue;
			}
			const month = monthProjection({ data, summary, today });
			if (!month) continue;
			projected += month.earned;
			ahead += month.average - month.earned;
			hours += month.remaining;
			short += summary.remaining - month.remaining;
		}
		const daysOff = Math.max(0, allowanceHours(data) - Math.max(0, short));
		if (hours > 0) projected += (ahead * Math.max(0, hours - daysOff)) / hours;
		earnings = {
			currency: earned.currency,
			earned: earned.amount,
			projected: round2(projected),
			monthsSoFar: months.filter((summary) => summary.month <= thisMonth).length,
			months: months.length
		};
	}

	return {
		months,
		expected,
		expectedSoFar,
		logged,
		pace: round2(logged - expectedSoFar),
		remaining,
		workingDaysLeft,
		neededPerDay: workingDaysLeft > 0 ? round2(remaining / workingDaysLeft) : remaining,
		days,
		earnings
	};
}

/**
 * What the rest of a year asks of a working day once its days off are taken: the allowance comes
 * out of the hours left, and the days off still free, which hours short before today have not
 * used, come out of the working days left.
 */
export function yearPace({
	data,
	summary,
	today
}: {
	data: WorkLogData;
	summary: YearSummary;
	today: string;
}): { remaining: number; daysOffToTake: number; workingDaysLeft: number; neededPerDay: number } {
	const allowance = allowanceHours(data);
	const days = summary.months.flatMap((month) => month.days);
	const short = hoursShortBefore({ days, today });
	const covered = Math.min(Math.max(0, short), allowance);
	const left = Math.max(0, round2(summary.remaining - covered));
	const toTake = Math.min(allowance - covered, left);
	const remaining = round2(left - toTake);
	return {
		remaining,
		...perDay({
			days,
			today,
			remaining,
			workingDaysLeft: summary.workingDaysLeft,
			daysOffToTake: allowance > 0 ? toTake / data.hoursPerDay : 0
		})
	};
}

/** A count of days and the hours they add up to. */
export interface DayTally {
	days: number;
	hours: number;
}

/**
 * What a year's days say that its totals do not, over the days gone by: the pace taken apart, as
 * `long`, `weekend` and `holiday` less `empty` and `short` is the year's pace, and how much rest there was.
 */
export interface DayHabits {
	/** Working days with nothing logged, and the hours they expected. */
	empty: DayTally;
	/** Working days logged under what they expected, and the hours they fell short. */
	short: DayTally;
	/** Working days logged over what they expected, and the hours over. */
	long: DayTally;
	/** Weekend days with hours, a holiday on a weekend among them, and their hours. */
	weekend: DayTally;
	/** Public holidays on weekdays with hours, and their hours. */
	holiday: DayTally;
	/** The longest run of days in a row with hours, and the earliest when runs tie. */
	streak?: { days: number; from: string; to: string };
	/** Weekends gone by, and those with hours on the Saturday or the Sunday. */
	weekends: { worked: number; total: number };
	/**
	 * The weekday with the lowest average hours, over working days gone by and counting those with
	 * nothing logged, and the earliest in the week when they tie. Missing until every weekday has
	 * had a working day, and when all five average the same to a tenth of an hour.
	 */
	lightest?: { weekday: number; average: number };
}

export function dayHabits({ summary, today }: { summary: YearSummary; today: string }): DayHabits {
	const empty = { days: 0, hours: 0 };
	const short = { days: 0, hours: 0 };
	const long = { days: 0, hours: 0 };
	const weekend = { days: 0, hours: 0 };
	const holiday = { days: 0, hours: 0 };
	const add = (tally: DayTally, hours: number) => {
		tally.days += 1;
		tally.hours = round2(tally.hours + hours);
	};
	let streak: DayHabits['streak'];
	let run: DayHabits['streak'];
	// Each weekend by its Saturday, and whether either day has hours.
	const weekends = new Map<string, boolean>();
	// Monday to Friday, at their `Date.getDay()` numbers.
	const weekdays = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, days: 0, hours: 0 }));

	for (const day of summary.months.flatMap((month) => month.days)) {
		if (day.date > today) break;
		if (day.kind !== 'work') {
			if (day.logged > 0) add(day.kind === 'weekend' ? weekend : holiday, day.logged);
		} else if (day.logged === 0) {
			if (day.expected > 0) add(empty, day.expected);
		} else if (day.logged < day.expected) {
			add(short, day.expected - day.logged);
		} else if (day.logged > day.expected) {
			add(long, day.logged - day.expected);
		}

		if (day.logged > 0) {
			run = run
				? { ...run, days: run.days + 1, to: day.date }
				: { days: 1, from: day.date, to: day.date };
			if (run.days > (streak?.days ?? 0)) streak = run;
		} else {
			run = undefined;
		}

		const weekday = parseIsoDate(day.date).getDay();
		if (day.kind === 'work') {
			weekdays[weekday - 1].days += 1;
			weekdays[weekday - 1].hours += day.logged;
		}
		if (weekday === 0 || weekday === 6) {
			const saturday = weekday === 6 ? day.date : addDays(day.date, -1);
			weekends.set(saturday, (weekends.get(saturday) ?? false) || day.logged > 0);
		}
	}

	let lightest: DayHabits['lightest'];
	if (weekdays.every((weekday) => weekday.days > 0)) {
		const tenth = (hours: number) => Math.round(hours * 10) / 10;
		const averages = weekdays.map(({ weekday, days, hours }) => ({
			weekday,
			average: hours / days
		}));
		const lowest = averages.reduce((a, b) => (b.average < a.average ? b : a));
		const highest = Math.max(...averages.map((weekday) => weekday.average));
		if (tenth(highest) > tenth(lowest.average)) {
			lightest = { weekday: lowest.weekday, average: tenth(lowest.average) };
		}
	}

	return {
		empty,
		short,
		long,
		weekend,
		holiday,
		streak,
		lightest,
		weekends: {
			worked: [...weekends.values()].filter(Boolean).length,
			total: weekends.size
		}
	};
}

/** What a year's hours under what was expected would have paid, and what those over did. */
export interface TimeOffCost {
	currency: string;
	/** The year's, before deductions: below zero when hours are short. */
	gross: number;
	/** Each month's after deductions, by "YYYY-MM": below zero when hours are short. */
	months: Record<string, number>;
}

/**
 * What a year's time off cost: the hours each month is under or over, at what an hour paid on
 * average that month, or that year in a month with nothing logged. Deductions come off at the share
 * they would take from the hours short on top of the year's pay, as yearly bands tax those at the
 * highest rate reached. `undefined` when pay cannot be added up, nothing was paid, or no hours are
 * expected of a day.
 */
export function timeOffCost({
	data,
	summary
}: {
	data: WorkLogData;
	summary: YearSummary;
}): TimeOffCost | undefined {
	const { earnings } = summary;
	if (!earnings || earnings.earned <= 0 || data.hoursPerDay <= 0) return undefined;
	const yearRate = earnings.earned / summary.logged;
	const months = summary.months.map((month) => {
		const pay = homeAmount({ data, amounts: month.amounts })?.amount ?? 0;
		const rate = month.logged > 0 ? pay / month.logged : yearRate;
		return { month: month.month, gross: month.pace * rate };
	});

	const deductions = deductionsIn({
		deductions: data.deductions,
		year: yearOf(months[0].month)
	});
	const net = (gross: number) => yearTakeHome({ gross, months: earnings.months, deductions }).net;
	// With no month short, a day's pay stands in, as the share is the same for the hours over.
	const missed =
		months.reduce((sum, { gross }) => sum + Math.max(0, -gross), 0) || data.hoursPerDay * yearRate;
	const kept = (net(earnings.projected + missed) - net(earnings.projected)) / missed;
	return {
		currency: earnings.currency,
		gross: round2(months.reduce((sum, { gross }) => sum + gross, 0)),
		months: Object.fromEntries(months.map(({ month, gross }) => [month, round2(gross * kept)]))
	};
}

/**
 * Your days off this year: the allowance, less the hours short of what you expected as days at
 * your hours a day, from the month you first logged. Hours over give days back. This month counts
 * only up to today. Public holidays, if you count them, come on top: all of the year's in the
 * total, and those from today on in what is left.
 */
export function daysOffBudget({
	data,
	year,
	today
}: {
	data: WorkLogData;
	year: number;
	today: string;
}):
	| {
			/** The allowance and the public holidays counted. */
			total: number;
			holidays: number;
			holidaysLeft: number;
			short: number;
			left: number;
			/** Hours short that the allowance covers, so the pace need not count them as behind. */
			coveredHours: number;
	  }
	| undefined {
	const allowance = data.allowance;
	if (!allowance) return undefined;
	const prefix = String(year);
	const holidays = allowance.holidays
		? [...observedHolidays(data).dates.keys()].filter((date) => date.startsWith(prefix))
		: [];
	const holidaysLeft = holidays.filter((date) => date >= today).length;
	const thisMonth = monthOf(today);
	const shortHours = hoursShort(
		countedMonths({ data, year })
			// Looking back at a past month, hours logged since would count as days off earned.
			.filter((month) => year !== yearOf(today) || month <= thisMonth)
			.map((month) => summarizeMonth({ data, month, today }))
	);
	const short = data.hoursPerDay > 0 ? Math.round((shortHours / data.hoursPerDay) * 10) / 10 : 0;
	return {
		total: allowance.days + holidays.length,
		holidays: holidays.length,
		holidaysLeft,
		short,
		left: Math.round((allowance.days - short + holidaysLeft) * 10) / 10,
		coveredHours: round2(Math.min(Math.max(shortHours, 0), allowanceHours(data)))
	};
}
