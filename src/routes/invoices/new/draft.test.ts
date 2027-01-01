import { describe, expect, it } from 'vitest';
import { emptyWorkLog, type Invoice, type WorkLogData } from '#lib/worklog.js';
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
