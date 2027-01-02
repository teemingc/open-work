import { describe, expect, it } from 'vitest';
import {
	addMonths,
	mergeDaysOff,
	observedHolidays,
	parseDaysOff,
	summarizeMonth
} from './calendar';
import {
	converted,
	emptyWorkLog,
	type Client,
	type DayOff,
	type WorkLogData,
	type WorkLogEntry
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

describe('month summary', () => {
	// October 2026 from the sheet: 22 weekdays, no holidays, 8 hours a day.
	const data: WorkLogData = {
		...emptyWorkLog(),
		clients: [svelte, zenos],
		exchange: { from: 'USD', to: 'MYR', rate: 4 },
		entries: [
			entry({ date: '2026-10-01', start: '22:00', end: '05:00' }),
			entry({ date: '2026-10-08', clientId: 'zenos', start: '09:30', end: '11:30' }),
			entry({ date: '2026-10-12', hours: 3 })
		]
	};

	it('counts working days and the hours they expect', () => {
		const month = summarizeMonth({ data, month: '2026-10', today: '2026-10-12' });
		expect(month.weekdays).toBe(22);
		expect(month.workingDays).toBe(22);
		expect(month.expected).toBe(176);
		expect(month.logged).toBe(12);
		// 1st–12th holds 8 weekdays
		expect(month.expectedSoFar).toBe(64);
		expect(month.pace).toBe(-52);
		// 12th–30th, today included
		expect(month.workingDaysLeft).toBe(15);
		expect(month.remaining).toBe(164);
		expect(month.neededPerDay).toBe(10.93);
	});

	it('takes holidays off the working days', () => {
		const month = summarizeMonth({
			data: {
				...data,
				holidays: [
					{ date: '2026-10-02', name: 'Holiday' },
					{ date: '2026-10-04', name: 'On a Sunday' }
				],
				replaceHolidays: false
			},
			month: '2026-10',
			today: '2026-10-31'
		});
		expect(month.holidays).toBe(1);
		expect(month.workingDays).toBe(21);
		expect(month.days[1]).toMatchObject({ kind: 'holiday', name: 'Holiday', expected: 0 });
		expect(month.days[3].kind).toBe('weekend');
	});

	it('takes the Friday before a Saturday holiday off, and the Monday after a Sunday one', () => {
		const holidays = [
			{ date: '2026-10-02', name: 'Friday' },
			{ date: '2026-10-03', name: 'Saturday' },
			{ date: '2026-10-05', name: 'Monday' },
			{ date: '2026-10-04', name: 'Sunday' }
		];
		expect(observedHolidays({ holidays, replaceHolidays: true }).replacedOn).toEqual(
			new Map([
				// Friday the 2nd is a holiday already, and so is Monday the 5th.
				['2026-10-03', '2026-10-01'],
				['2026-10-04', '2026-10-06']
			])
		);
		const month = summarizeMonth({
			data: { ...data, holidays },
			month: '2026-10',
			today: '2026-10-31'
		});
		expect(month.holidays).toBe(4);
		expect(month.workingDays).toBe(18);
		expect(month.days[0]).toMatchObject({ kind: 'holiday', name: 'Saturday (replacement)' });
	});

	it('adds the minutes of short entries up before rounding', () => {
		const short = (date: string, start: string, end: string) => entry({ date, start, end });
		const month = summarizeMonth({
			data: {
				...data,
				hoursPerDay: 7.6,
				entries: [
					short('2026-10-01', '09:00', '09:20'),
					short('2026-10-01', '10:00', '10:20'),
					short('2026-10-01', '11:00', '11:20'),
					short('2026-10-02', '09:00', '09:20'),
					short('2026-10-05', '09:00', '09:20'),
					short('2026-10-06', '09:00', '09:20')
				]
			},
			month: '2026-10',
			today: '2026-10-31'
		});
		expect(month.days[0].logged).toBe(1);
		expect(month.days[0].byClient).toEqual({ svelte: 1 });
		expect(month.logged).toBe(2);
		expect(month.days[4].cumulativeExpected).toBe(22.8);
		expect(month.expected).toBe(167.2);
	});

	it('totals each client and converts the earnings', () => {
		const month = summarizeMonth({ data, month: '2026-10', today: '2026-10-31' });
		expect(month.clients.map(({ client, hours, amount }) => [client.id, hours, amount])).toEqual([
			['svelte', 10, 400],
			['zenos', 2, 84]
		]);
		expect(month.amounts).toEqual({ USD: 484 });
		expect(converted({ data, amounts: month.amounts })).toBe(1936);
		expect(month.days[0].byClient).toEqual({ svelte: 7 });
	});

	it('gives each client its share of the expected hours', () => {
		const data: WorkLogData = {
			...emptyWorkLog(),
			clients: [
				{ ...svelte, targetShare: 50 },
				{ ...zenos, targetShare: 50 },
				{
					id: 'old',
					name: 'old',
					rate: 10,
					currency: 'USD',
					openCollective: false,
					targetShare: 20,
					archived: true
				}
			],
			entries: [entry({ date: '2026-10-01', hours: 7 })]
		};
		const month = summarizeMonth({ data, month: '2026-10', today: '2026-10-12' });
		expect(month.clients.map(({ client, hours, target }) => [client.id, hours, target])).toEqual([
			['svelte', 7, 88],
			['zenos', 0, 88]
		]);
	});

	it("shows the client's rate, not 0, before any hours are logged", () => {
		const data: WorkLogData = {
			...emptyWorkLog(),
			clients: [{ ...zenos, targetShare: 50, rates: [{ from: '2026-10-15', rate: 50 }] }]
		};
		const month = summarizeMonth({ data, month: '2026-10', today: '2026-10-12' });
		expect(month.clients.map(({ hours, rate }) => [hours, rate])).toEqual([[0, 50]]);
	});
});

describe('days off', () => {
	it('reads CSV and pasted rows with either date format', () => {
		const { days, skipped } = parseDaysOff(
			[
				'date,name',
				'2026-01-01,New Year’s Day',
				'"Thaipusam, observed",02/02/2026',
				'7/7/2026\tGeorge Town World Heritage City Day',
				'',
				'not a date,really'
			].join('\n')
		);
		expect(days).toEqual([
			{ date: '2026-01-01', name: 'New Year’s Day' },
			{ date: '2026-02-02', name: 'Thaipusam, observed' },
			{ date: '2026-07-07', name: 'George Town World Heritage City Day' }
		]);
		expect(skipped).toEqual(['date,name', 'not a date,really']);
	});

	it('skips a date that does not exist, like one with the month first', () => {
		const rows = ['12/25/2026,Christmas', '2026-02-30,Never', '31/04/2026,Nor this'];
		expect(parseDaysOff(rows.join('\n'))).toEqual({ days: [], skipped: rows });
	});

	it('merges in date order, replacing the same date', () => {
		const list: DayOff[] = [{ date: '2026-03-01', name: 'a' }];
		expect(
			mergeDaysOff({
				list,
				days: [
					{ date: '2026-01-01', name: 'b' },
					{ date: '2026-03-01', name: 'c' }
				]
			})
		).toBe(1);
		expect(list).toEqual([
			{ date: '2026-01-01', name: 'b' },
			{ date: '2026-03-01', name: 'c' }
		]);
	});

	it('moves to the next month', () => {
		expect(addMonths('2026-12', 1)).toBe('2027-01');
		expect(addMonths('2026-01', -1)).toBe('2025-12');
	});
});
