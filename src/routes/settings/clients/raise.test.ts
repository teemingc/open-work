import { describe, expect, it } from 'vitest';
import type { Month } from '#lib/financials.js';
import { addDays } from '#lib/format.js';
import { isWeekday } from '#lib/calendar.js';
import { emptyWorkLog, type Client, type WorkLogData, type WorkLogEntry } from '#lib/worklog.js';
import { raisePay, raiseRunway, raiseTakeHome, yearlyHours } from './raise';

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

const log = (entries: WorkLogEntry[], rest: Partial<WorkLogData> = {}): WorkLogData => ({
	...emptyWorkLog(),
	entries,
	...rest
});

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
		expect(yearlyHours({ data: log(entries), clientId: 'svelte', today: '2026-12-11' })).toEqual({
			hours: 12,
			logged: 12,
			days: 365
		});
	});

	it('scales a client first logged this year up to a year', () => {
		const entries = [entry('2026-10-01', 40), entry('2026-12-11', 32)];
		// 72 h over the 52 weekdays from 1 October to 11 December, of 261 in the year.
		expect(yearlyHours({ data: log(entries), clientId: 'svelte', today: '2026-12-11' })).toEqual({
			hours: (72 / 52) * 261,
			logged: 72,
			days: 72
		});
	});

	describe('with days off', () => {
		const today = '2026-12-11';
		/** The weekdays of the six weeks up to today, which are 30. */
		const weekdays = Array.from({ length: 40 }, (_, i) => addDays('2026-11-02', i)).filter(
			isWeekday
		);
		const allowance = { days: 10, holidays: true };
		const holiday = (date: string) => ({ date, name: '', updatedAt: '' });

		it('takes the allowance and public holidays off the year, not those had off the pace', () => {
			const worked = weekdays.filter(
				(date) => date !== '2026-11-11' && (date < '2026-11-16' || date > '2026-11-20')
			);
			const data = log(
				worked.map((date) => entry(date, 8)),
				{ allowance, holidays: [holiday('2026-11-11')] }
			);
			// 8 h on each of 261 weekdays less 10 days off and a holiday.
			expect(yearlyHours({ data, clientId: 'svelte', today })?.hours).toBe(2000);
		});

		it('counts the holidays of the year ahead when the year gone by has none', () => {
			const data = log(
				weekdays.map((date) => entry(date, 8)),
				{ allowance, holidays: [holiday('2027-01-01')] }
			);
			expect(yearlyHours({ data, clientId: 'svelte', today })?.hours).toBe(2000);
		});

		it('does not take the free days of a three-day week as days off', () => {
			const worked = weekdays.filter((date) => [1, 2, 3].includes(new Date(date).getUTCDay()));
			const data = log(
				worked.map((date) => entry(date, 8)),
				{ allowance, hoursPerDay: 4.8 }
			);
			// 24 h a week is 4.8 h a weekday, over 251 of them.
			expect(yearlyHours({ data, clientId: 'svelte', today })?.hours).toBeCloseTo(4.8 * 251);
		});
	});

	it('has no pace for a client first logged under four weeks ago', () => {
		const week = ['07', '08', '09', '10', '11'].map((day) => entry(`2026-12-${day}`, 8));
		expect(
			yearlyHours({ data: log(week), clientId: 'svelte', today: '2026-12-11' })
		).toBeUndefined();
		expect(
			yearlyHours({
				data: log([entry('2026-11-14', 8), ...week]),
				clientId: 'svelte',
				today: '2026-12-11'
			})?.days
		).toBe(28);
	});

	it('has no pace for a client with nothing logged in the year', () => {
		expect(
			yearlyHours({ data: log([entry('2024-01-05', 8)]), clientId: 'svelte', today: '2026-12-11' })
		).toBeUndefined();
		expect(yearlyHours({ data: log([]), clientId: 'svelte', today: '2026-12-11' })).toBeUndefined();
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

describe('raiseTakeHome', () => {
	const at = '2026-01-01T00:00:00.000Z';
	const client = (id: string, currency: string, rate: number): Client => ({
		...({ name: id, updatedAt: at } as Client),
		id,
		currency,
		rate
	});
	const clients = [client('a', 'USD', 50), client('b', 'MYR', 100)];
	const paces = clients.map((client) => ({ client, hours: 1000 }));
	const bands = [{ upTo: 200000, rate: 10 }, { rate: 30 }];
	const data = log([], {
		clients,
		exchange: { from: 'USD', to: 'MYR', rate: 4 },
		deductions: [
			{
				id: 't',
				updatedAt: at,
				name: 'Tax',
				kind: 'bands',
				bands,
				yearly: true,
				base: 'gross',
				order: 0
			}
		]
	});
	const raise = { clientId: 'a', newRate: 60, today: '2026-12-11', year: 2027 };

	it('taxes a raise on top of the pay from every client, in your currency', () => {
		// 200,000 from a and 100,000 from b, so the 40,000 more is all in the 30% band.
		const result = raiseTakeHome({ data, paces, ...raise });
		expect(result?.currency).toBe('MYR');
		expect(result?.now).toMatchObject({ gross: 300000, net: 250000 });
		expect(result?.then).toMatchObject({ gross: 340000, net: 278000 });
	});

	it('has none when a client has no exchange rate to your currency', () => {
		const euros = [...paces, { client: client('c', 'EUR', 80), hours: 10 }];
		expect(raiseTakeHome({ data, paces: euros, ...raise })).toBeUndefined();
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

	it('spends no more until the new rate starts', () => {
		const from = new Date('2027-12-11T00:00:00Z');
		const run = (start: number) =>
			raiseRunway({ months: months(4000, 5000), now, start, monthly: 1000, from });
		// A year at 1,000 a month leaves 36,000 of the 48,000, which lasts 18 months at 2,000.
		const { now: before, then, sooner } = run(48000);
		expect(then.zeroDate?.toISOString().slice(0, 7)).toBe('2029-06');
		expect(sooner).toBe(18);
		const until = (points: typeof then.points) => points.filter((point) => point.date < from);
		expect(until(then.points)).toEqual(until(before.points));
		// 6,000 is gone in six months, before it starts.
		expect(run(6000).sooner).toBe(0);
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
