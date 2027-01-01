import { describe, expect, it } from 'vitest';
import { emptyWorkLog, type Invoice, type WorkLogData, type WorkLogEntry } from '#lib/worklog.js';
import { WorkLogStore } from '#lib/worklog-store.svelte.js';
import { Draft } from './draft.svelte';

const zenos = { id: 'zenos', name: 'Zenos', rate: 42, currency: 'USD', openCollective: false };
const paid: Invoice = {
	id: 'sep',
	clientId: 'zenos',
	number: 'ZENOS-2026-09',
	startDate: '2026-09-01',
	endDate: '2026-09-30',
	hours: 10,
	rate: 42,
	amount: 420,
	currency: 'USD',
	status: 'paid',
	sentOn: '2026-10-01',
	paidOn: '2026-10-10',
	paidAmount: 500
};

function openStore(data: Partial<WorkLogData>) {
	return new WorkLogStore({
		backend: { load: async () => undefined, save: async () => {}, clear: async () => {} },
		data: { ...emptyWorkLog(), clients: [zenos], invoices: [paid], ...data }
	});
}

function edit(store: WorkLogStore, invoice: Invoice) {
	return new Draft({
		store,
		startDate: '',
		endDate: '',
		invoice,
		fallback: { rate: 0, currency: 'USD' }
	});
}

describe('editing a saved invoice', () => {
	it('keeps what was paid, so an overpayment stays a credit', () => {
		const store = openStore({});
		const invoice = edit(store, paid).toInvoice({ status: 'paid', today: '2026-11-01' });
		expect(invoice.paidAmount).toBe(500);
	});

	it('keeps the VAT it was sent with, and takes the client’s own until it is sent', () => {
		const vat = { category: 'standard' as const, rate: 25 };
		const sent: Invoice = { ...paid, tax: { category: 'standard', rate: 20 } };
		const store = openStore({ clients: [{ ...zenos, tax: vat }], invoices: [sent] });
		const draft = edit(store, sent);
		expect(draft.totals.tax).toBe(84);
		expect(draft.toInvoice({ status: 'paid', today: '2026-11-01' }).tax).toEqual(sent.tax);

		const unsent: Invoice = { ...paid, status: 'draft' };
		const other = openStore({ clients: [{ ...zenos, tax: vat }], invoices: [unsent] });
		expect(edit(other, unsent).totals.tax).toBe(105);
	});
});

describe('billing the work log', () => {
	const log = (...entries: Partial<WorkLogEntry>[]) =>
		entries.map((entry, index) => ({
			id: String(index),
			date: '2026-09-01',
			clientId: 'zenos',
			items: [],
			...entry
		}));
	const start = (entries: WorkLogEntry[]) =>
		new Draft({
			store: openStore({ entries, clients: [{ ...zenos, rate: 40 }] }),
			startDate: '2026-09-01',
			endDate: '2026-09-30',
			fallback: { rate: 0, currency: 'USD' }
		});

	it('bills the exact time, with the log’s rate or a typed one', () => {
		const draft = start(log({ start: '09:00', end: '16:20' }));
		expect(draft.cents).toBe(29333);
		expect(draft.itemDescription).toMatch(/^7 hours and 20 minutes of work/);
		draft.rateOverride = 30;
		expect(draft.cents).toBe(22000);
		draft.hoursOverride = 7.33;
		expect(draft.cents).toBe(21990);
		expect(draft.itemDescription).toMatch(/^7.33 hours of work/);
	});

	it('bills a line for each rate, which add up to the amount', () => {
		const draft = start(
			log({ start: '09:00', end: '09:20' }, { start: '10:00', end: '10:20', rate: 50 })
		);
		const invoice = draft.toInvoice({ status: 'draft', today: '2026-10-01' });
		expect(invoice.lines).toEqual([
			{ hours: 1 / 3, rate: 40 },
			{ hours: 1 / 3, rate: 50 }
		]);
		expect(invoice.amount).toBe(13.33 + 16.67);
	});
});
