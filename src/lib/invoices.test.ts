import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import {
	availableCredit,
	billedLines,
	invoiceEmailHref,
	invoiceFileName,
	invoiceLogLines,
	invoiceTotals,
	invoicingNotes,
	lastInvoicedEnd,
	linesToBill,
	periodLabel,
	suggestedInvoiceNumber
} from './invoices';
import {
	WorkLogSchema,
	emptyInvoicing,
	emptyWorkLog,
	type Client,
	type Invoice,
	type WorkLogData,
	type WorkLogEntry,
	type WorkRef
} from './worklog';

const svelte: Client = {
	id: 'svelte',
	name: 'svelte',
	rate: 40,
	currency: 'USD',
	openCollective: true
};

const zenos: Client = {
	id: 'zenos',
	name: 'zenos',
	rate: 42,
	currency: 'USD',
	openCollective: false
};

function entry(partial: Partial<WorkLogEntry> & Pick<WorkLogEntry, 'date'>): WorkLogEntry {
	return { id: crypto.randomUUID(), clientId: 'svelte', items: [], ...partial };
}

describe('invoices', () => {
	const sent = {
		id: 'sep',
		clientId: 'zenos',
		startDate: '2026-09-01',
		endDate: '2026-09-30',
		hours: 42.5,
		rate: 42,
		amount: 1785,
		currency: 'USD',
		status: 'sent'
	} as const;

	it('continues from the last invoice sent, not a draft', () => {
		const invoices = [
			sent,
			{
				...sent,
				id: 'oct',
				startDate: '2026-10-01',
				endDate: '2026-10-31',
				status: 'draft' as const
			},
			{ ...sent, id: 'svelte', clientId: 'svelte', endDate: '2026-10-15' }
		];
		expect(lastInvoicedEnd({ invoices, clientId: 'zenos' })).toBe('2026-09-30');
		expect(lastInvoicedEnd({ invoices, clientId: 'other' })).toBeUndefined();
	});

	it('suggests a number from the client and month', () => {
		expect(suggestedInvoiceNumber({ client: zenos, startDate: '2026-09-02', invoices: [] })).toBe(
			'ZENOS-2026-09'
		);
		expect(
			suggestedInvoiceNumber({
				client: { name: 'Acme Co.' },
				startDate: '2026-10-01',
				invoices: []
			})
		).toBe('ACME-CO-2026-10');
	});

	it('suggests a number no other invoice has, for a second one in a month', () => {
		const first = { ...sent, number: 'ZENOS-2026-09' };
		const second = { ...sent, id: 'sep-2', number: 'ZENOS-2026-09-2' };
		const suggest = (invoices: Invoice[]) =>
			suggestedInvoiceNumber({ client: zenos, startDate: '2026-09-16', invoices });
		expect(suggest([first])).toBe('ZENOS-2026-09-2');
		expect(suggest([first, second])).toBe('ZENOS-2026-09-3');
		expect(suggest([second])).toBe('ZENOS-2026-09');
	});

	it('reads logs from before invoices were kept', () => {
		const old: Partial<WorkLogData> = emptyWorkLog();
		delete old.invoices;
		expect(v.parse(WorkLogSchema, old).invoices).toEqual([]);
	});
});

describe('credits and adjustments', () => {
	const billed = (partial: Partial<Invoice>): Invoice => ({
		id: crypto.randomUUID(),
		clientId: 'zenos',
		startDate: '2026-05-01',
		endDate: '2026-05-31',
		hours: 10,
		rate: 42,
		amount: 420,
		currency: 'USD',
		status: 'sent',
		...partial
	});

	it('takes adjustments off or adds them before tax, and credit off after it', () => {
		expect(
			invoiceTotals({
				invoice: {
					amount: 420,
					adjustments: [
						{ description: 'Discount', kind: 'take-off', amount: 20 },
						{ description: 'Hosting', kind: 'add', amount: 10.5 }
					],
					credit: 100
				},
				client: { tax: { category: 'standard', rate: 10 } }
			})
		).toMatchObject({
			lines: 420,
			allowances: 20,
			charges: 10.5,
			net: 410.5,
			tax: 41.05,
			total: 451.55,
			credit: 100,
			due: 351.55
		});
	});

	it('never uses more credit than the invoice comes to', () => {
		expect(invoiceTotals({ invoice: { amount: 50, credit: 143 }, client: {} })).toMatchObject({
			credit: 50,
			due: 0
		});
	});

	it('keeps what a client overpaid as credit until later invoices use it up', () => {
		const may = billed({ status: 'paid', paidAmount: 563 });
		const june = billed({ startDate: '2026-06-01', endDate: '2026-06-30', credit: 100 });
		expect(availableCredit({ invoices: [may], client: zenos })).toBe(143);
		expect(availableCredit({ invoices: [may, june], client: zenos })).toBe(43);
		// Writing June again, its own credit is free to use.
		expect(availableCredit({ invoices: [may, june], client: zenos, exceptId: june.id })).toBe(143);
		// Paid what was due, or another client's overpayment: no credit.
		expect(
			availableCredit({ invoices: [billed({ status: 'paid', paidAmount: 420 })], client: zenos })
		).toBe(0);
		expect(availableCredit({ invoices: [may], client: svelte })).toBe(0);
	});
});

describe('billed lines', () => {
	const billed = { hours: 42.5, rate: 42, amount: 1785 };

	it('are the exact time at each rate, adding up to what is billed', () => {
		const entries = [
			entry({ date: '2026-10-01', start: '09:00', end: '09:20' }),
			entry({ date: '2026-10-02', start: '09:00', end: '10:00', rate: 50 }),
			entry({ date: '2026-10-03', start: '09:00', end: '16:00' })
		];
		const lines = linesToBill({ client: { rate: 40 }, entries });
		expect(lines).toEqual([
			{ hours: 22 / 3, rate: 40 },
			{ hours: 1, rate: 50 }
		]);
		expect(billedLines({ ...billed, lines })).toEqual([
			{ hours: 22 / 3, rate: 40, amount: 293.33 },
			{ hours: 1, rate: 50, amount: 50 }
		]);
	});

	it('read the minutes back from hours saved with two decimals', () => {
		expect(billedLines({ hours: 7.33, rate: 40, amount: 293.33 })).toEqual([
			{ hours: 22 / 3, rate: 40, amount: 293.33 }
		]);
		// 7.33 hours as typed come to less, so they stay as typed.
		expect(billedLines({ hours: 7.33, rate: 40, amount: 293.2 })).toEqual([
			{ hours: 7.33, rate: 40, amount: 293.2 }
		]);
	});
});

describe('invoices by email', () => {
	it('names a whole month, and spells out any other period', () => {
		expect(periodLabel({ startDate: '2026-09-01', endDate: '2026-09-30' })).toBe('September 2026');
		expect(periodLabel({ startDate: '2026-09-02', endDate: '2026-09-30' })).toBe(
			'02/09/2026 – 30/09/2026'
		);
		expect(periodLabel({ startDate: '2026-10-16', endDate: '2026-10-31' })).toBe(
			'16/10/2026 – 31/10/2026'
		);
	});

	it('writes the email from the client’s templates, or the usual ones', () => {
		const invoice = {
			startDate: '2026-09-01',
			endDate: '2026-09-30',
			number: 'ZENOS-2026-09',
			amount: 1785,
			currency: 'USD'
		};
		const client = { currency: 'USD', email: 'zenos@ap.ramp.com' };
		const usual = new URL(invoiceEmailHref({ client, invoice, invoicing: { name: 'Tee Ming' } }));
		expect(usual.protocol).toBe('mailto:');
		expect(usual.pathname).toBe('zenos@ap.ramp.com');
		expect(usual.searchParams.get('subject')).toBe('Invoice for September 2026');
		expect(usual.searchParams.get('body')).toBe(
			"Hi,\n\nI've attached the invoice for September 2026.\n\nKind regards,"
		);
		const own = new URL(
			invoiceEmailHref({
				client: { ...client, emailMessage: 'Hi Ben,\n\nHere is {number}.\n\n{name}.' },
				invoice,
				invoicing: { name: 'Tee Ming' }
			})
		);
		expect(own.searchParams.get('body')).toBe('Hi Ben,\n\nHere is ZENOS-2026-09.\n\nTee Ming.');
	});

	it('names the PDF after the client and month', () => {
		expect(invoiceFileName({ client: zenos, invoice: { startDate: '2026-09-01' } })).toBe(
			'zenos_Invoice_2026_09'
		);
		expect(
			invoiceFileName({ client: { name: 'Acme Inc.' }, invoice: { startDate: '2026-10-16' } })
		).toBe('Acme_Inc_Invoice_2026_10_16');
	});

	it('lists each item once a day, leaving out a shared organization', () => {
		const pr = (repo: string, number: number): WorkRef => ({
			kind: 'pr',
			owner: 'zenoscorp',
			repo,
			number
		});
		const entries = [
			entry({
				date: '2026-09-11',
				items: [{ kind: 'task', text: 'Set up simulation' }, pr('zenos_ws', 637)]
			}),
			entry({ date: '2026-09-02', items: [pr('web', 8)] }),
			entry({ date: '2026-09-11', items: [pr('zenos_ws', 637)] })
		];
		expect(invoiceLogLines(entries)).toEqual([
			{ date: '02/09/2026', work: 'web PR #8' },
			{ date: '11/09/2026', work: 'Set up simulation' },
			{ date: '11/09/2026', work: 'zenos_ws PR #637' }
		]);
		expect(
			invoiceLogLines([
				...entries,
				entry({
					date: '2026-09-12',
					items: [{ kind: 'issue', owner: 'sveltejs', repo: 'kit', number: 1 }]
				})
			]).at(-1)
		).toEqual({ date: '12/09/2026', work: 'sveltejs/kit Issue #1' });
	});
});

describe('invoice notes', () => {
	const invoicing = { ...emptyInvoicing(), notes: 'Thank you.', taxId: 'IG1' };

	it("adds a client's own notes to that client's invoices only", () => {
		const zenos = { invoiceNotes: 'Tax Status: W-8BEN on file with Zenos LLC.' };
		expect(invoicingNotes({ invoicing, client: zenos })).toBe(
			'Thank you.\nTax Status: W-8BEN on file with Zenos LLC.\nIncome tax number: IG1'
		);
		expect(invoicingNotes({ invoicing, client: {} })).toBe('Thank you.\nIncome tax number: IG1');
	});

	it("leaves out the tax number when a client's notes give it", () => {
		expect(invoicingNotes({ invoicing, client: { invoiceNotes: 'Tax number IG1' } })).toBe(
			'Thank you.\nTax number IG1'
		);
	});
});
