import { describe, expect, it } from 'vitest';
import type { Month } from '#lib/financials.js';
import type { WorkLogEntry } from '#lib/worklog.js';
import { raisePay, raiseRunway, yearlyHours } from './raise';

function entry(date: string, hours: number, clientId = 'svelte'): WorkLogEntry {
	return {
		id: `${clientId}-${date}`,
		updatedAt: `${date}T00:00:00.000Z`,
		date,
		clientId,
		hours,
		items: []
	};
}

describe('yearlyHours', () => {
	it('counts the year up to today, and nothing before it or for another client', () => {
		const entries = [
			entry('2025-12-11', 8),
			entry('2025-12-12', 6),
			entry('2026-06-01', 4),
			entry('2026-06-01', 5, 'other'),
			entry('2026-12-11', 2)
		];
		// 11 December 2025 is 366 days back, so it is left out.
		expect(yearlyHours({ entries, clientId: 'svelte', today: '2026-12-11' })).toEqual({
			hours: 12,
			logged: 12,
			days: 365
		});
	});

	it('scales a client first logged this year up to a year', () => {
		const entries = [entry('2026-10-01', 40), entry('2026-12-11', 32)];
		// 72 h over the 72 days from 1 October to 11 December.
		expect(yearlyHours({ entries, clientId: 'svelte', today: '2026-12-11' })).toEqual({
			hours: 365,
			logged: 72,
			days: 72
		});
	});

	it('has no pace for a client first logged under four weeks ago', () => {
		const week = ['07', '08', '09', '10', '11'].map((day) => entry(`2026-12-${day}`, 8));
		expect(yearlyHours({ entries: week, clientId: 'svelte', today: '2026-12-11' })).toBeUndefined();
		expect(
			yearlyHours({
				entries: [entry('2026-11-14', 8), ...week],
				clientId: 'svelte',
				today: '2026-12-11'
			})?.days
		).toBe(28);
	});

	it('has no pace for a client with nothing logged in the year', () => {
		expect(
			yearlyHours({ entries: [entry('2024-01-05', 8)], clientId: 'svelte', today: '2026-12-11' })
		).toBeUndefined();
		expect(yearlyHours({ entries: [], clientId: 'svelte', today: '2026-12-11' })).toBeUndefined();
	});
});

describe('raisePay', () => {
	it('gives the raise an hour, as a share, a year and a month', () => {
		expect(raisePay({ rate: 80, newRate: 90, hours: 1200 })).toEqual({
			increase: 10,
			change: 0.125,
			yearNow: 96000,
			yearThen: 108000,
			monthly: 1000
		});
	});

	it('has no share to give when the rate now is nothing', () => {
		expect(raisePay({ rate: 0, newRate: 50, hours: 100 }).change).toBeUndefined();
	});
});

describe('raiseRunway', () => {
	const now = new Date('2026-12-11T00:00:00Z');
	const months = (income: number, expenses: number): Month[] => [
		...['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'].map((key) => ({
			key,
			income,
			expenses,
			net: income - expenses,
			balance: 50000,
			partial: false
		})),
		{ key: '2026-12', income: 0, expenses: 0, net: 0, balance: 50000, partial: true }
	];

	it('brings the day the money runs out forward', () => {
		// Losing 1,000 a month, 48,000 lasts 48 months; losing 2,000, it lasts 24.
		const {
			now: before,
			then,
			sooner
		} = raiseRunway({
			months: months(4000, 5000),
			now,
			start: 48000,
			monthly: 1000
		});
		expect(before.avgNet).toBe(-1000);
		expect(before.zeroDate?.toISOString().slice(0, 7)).toBe('2030-12');
		expect(then.zeroDate?.toISOString().slice(0, 7)).toBe('2028-12');
		expect(sooner).toBe(24);
	});

	it('counts the change in the months the dates are shown as', () => {
		// 51,700 lasts into the first days of April 2031, and three days less with 2 more spent a month.
		const months1000 = months(4000, 5000);
		const until = (start: number) =>
			raiseRunway({ months: months1000, now, start, monthly: 0 }).now.zeroDate;
		expect(until(51700)?.toISOString().slice(0, 7)).toBe('2031-04');
		const { then, sooner } = raiseRunway({ months: months1000, now, start: 51700, monthly: 2 });
		expect(then.zeroDate?.toISOString().slice(0, 7)).toBe('2031-03');
		expect(sooner).toBe(1);
	});

	it('says when a collective that was growing starts to shrink', () => {
		const {
			now: before,
			then,
			sooner
		} = raiseRunway({
			months: months(5000, 4500),
			now,
			start: 48000,
			monthly: 1000
		});
		expect(before.zeroDate).toBeNull();
		expect(then.zeroDate).not.toBeNull();
		expect(sooner).toBeUndefined();
	});

	it('leaves a collective that still grows with no end', () => {
		const { then } = raiseRunway({ months: months(6000, 4000), now, start: 48000, monthly: 1000 });
		expect(then.zeroDate).toBeNull();
	});
});
