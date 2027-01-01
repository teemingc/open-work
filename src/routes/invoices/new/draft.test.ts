import { describe, expect, it } from 'vitest';
import { emptyWorkLog, type Invoice, type WorkLogData } from '#lib/worklog.js';
import { WorkLogStore } from '#lib/worklog-store.svelte.js';
import { Draft } from './draft.svelte';

const zenos = { id: 'zenos', name: 'Zenos', rate: 42, currency: 'USD' };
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
});
