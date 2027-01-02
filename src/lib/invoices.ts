/** Invoices: what there is to bill, the totals, and the details and email one is sent with. */

import { addDays, formatDMY, parseIsoDate, totalCents } from './format';
import { monthOf } from './calendar';
import {
	entryHours,
	entryRate,
	refKey,
	workLabel,
	type Address,
	type Client,
	type Invoice,
	type Invoicing,
	type Tax,
	type TaxCategory,
	type WorkLogEntry
} from './worklog';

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
