/**
 * The work log: who you worked for, when and on what. Pure helpers and the stored shape; storage
 * lives in `worklog-store.svelte.ts`. Months are in `calendar.ts`, how they and the year are going
 * in `pace.ts`, deductions in `take-home.ts` and bills in `invoices.ts`.
 */

import * as v from 'valibot';
import { addDays, formatDMY } from './format';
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
	/** The email's subject and message, with the invoice filled in; see `fillTemplate` in `invoices.ts`. */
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

export const round2 = (n: number) => Math.round(n * 100) / 100;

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

/* ---------------------------------- Sync ---------------------------------- */

export function nowIso(): string {
	return new Date().toISOString();
}
