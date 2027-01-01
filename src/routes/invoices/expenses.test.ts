import { describe, expect, it } from 'vitest';
import { lastInvoicedEnd } from './expenses';

const expense = { collective: 'svelte', status: 'PAID' };

describe('the last period invoiced', () => {
	it('is read from titles, and remembered for one you reworded', () => {
		const expenses = [
			{ ...expense, id: 1, title: 'Maintenance (01/09/2026-15/09/2026)' },
			{ ...expense, id: 2, title: 'September work' }
		];
		expect(lastInvoicedEnd({ expenses, submitted: [] })).toBe('2026-09-15');
		const submitted = [{ expense: 2, endDate: '2026-09-30' }];
		expect(lastInvoicedEnd({ expenses, submitted })).toBe('2026-09-30');
		expenses[1].status = 'REJECTED';
		expect(lastInvoicedEnd({ expenses, submitted })).toBe('2026-09-15');
	});
});
