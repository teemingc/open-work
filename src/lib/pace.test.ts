import { describe, expect, it } from 'vitest';
import {
	dayHabits,
	daysOffBudget,
	monthPace,
	monthProjection,
	monthlyAverage,
	summarizeYear,
	timeOffCost,
	yearPace
} from './pace';
import { isWeekday, monthDates, summarizeMonth } from './calendar';
import { emptyWorkLog, type Client, type WorkLogData, type WorkLogEntry } from './worklog';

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

describe('projections', () => {
	const data: WorkLogData = {
		...emptyWorkLog(),
		clients: [svelte, zenos],
		exchange: { from: 'USD', to: 'MYR', rate: 4 },
		entries: [
			entry({ date: '2026-10-01', hours: 7 }),
			entry({ date: '2026-10-08', clientId: 'zenos', hours: 2 }),
			entry({ date: '2026-10-12', hours: 3 })
		]
	};
	const month = (log: WorkLogData) =>
		monthProjection({
			data: log,
			summary: summarizeMonth({ data: log, month: '2026-10', today: '2026-10-12' }),
			today: '2026-10-12'
		});

	it('ranges the hours still expected from the lowest rate to the highest', () => {
		// 484 USD earned is 1936 MYR; 164 hours left at 160 or 168 MYR an hour.
		expect(month(data)).toEqual({
			currency: 'MYR',
			earned: 1936,
			low: 28176,
			average: 28832,
			high: 29488,
			remaining: 164
		});
	});

	it('leaves out the hours short that days off cover, and the days off still to take', () => {
		const allowed = { ...data, allowance: { days: 10, holidays: false } };
		// The 7 working days before the 12th expected 56 hours and logged 9: 47 short, all days off.
		expect(month(allowed)).toMatchObject({ remaining: 117, low: 20656 });
		// The 33 hours of days off left come off the 117, 168 and 184 hours ahead, at 164 MYR an hour.
		expect(
			summarizeYear({ data: allowed, year: 2026, today: '2026-10-12' }).earnings?.projected
		).toBe(73440);
	});

	it('averages at each client’s share of the hours', () => {
		const shared = {
			...data,
			clients: [
				{ ...svelte, targetShare: 50 },
				{ ...zenos, targetShare: 50 }
			]
		};
		// 78 hours left toward svelte's 88 at 160, and 86 toward zenos's at 168.
		expect(month(shared)?.average).toBe(28864);
	});
});

describe('year', () => {
	const data: WorkLogData = {
		...emptyWorkLog(),
		clients: [svelte, zenos],
		exchange: { from: 'USD', to: 'MYR', rate: 4 },
		entries: [
			entry({ date: '2026-10-01', hours: 7 }),
			entry({ date: '2026-10-08', clientId: 'zenos', hours: 2 }),
			entry({ date: '2026-10-12', hours: 3 })
		]
	};
	const year = summarizeYear({ data, year: 2026, today: '2026-10-12' });

	it('counts from the first month logged, so starting partway through is not a shortfall', () => {
		expect(year.months.map((summary) => summary.month)).toEqual(['2026-10', '2026-11', '2026-12']);
		// 22, 21 and 23 working days at 8 hours; 64 of them expected by the 12th.
		expect(year).toMatchObject({
			expected: 528,
			expectedSoFar: 64,
			logged: 12,
			pace: -52,
			remaining: 516,
			workingDaysLeft: 59,
			neededPerDay: 8.75
		});
	});

	it('runs the totals through the year, with logged only up to today', () => {
		expect(year.days[0]).toEqual({ date: '2026-10-01', expected: 8, logged: 7 });
		expect(year.days.find((day) => day.date === '2026-10-12')).toEqual({
			date: '2026-10-12',
			expected: 64,
			logged: 12
		});
		expect(year.days.at(-1)).toEqual({ date: '2026-12-31', expected: 528, logged: null });
	});

	it('projects the hours still expected at the clients’ average rate', () => {
		// October as projected for the month, then November's 168 and December's 184 hours at 164.
		expect(year.earnings).toEqual({
			currency: 'MYR',
			earned: 1936,
			projected: 86560,
			monthsSoFar: 1,
			months: 3
		});
	});

	it('takes the pace apart into empty, short and long days and days off worked', () => {
		// Eight working days by Monday the 12th: five empty, and 7, 2 and 3 hours against 8.
		const habits = dayHabits({ summary: year, today: '2026-10-12' });
		expect(habits).toEqual({
			empty: { days: 5, hours: 40 },
			short: { days: 3, hours: 12 },
			long: { days: 0, hours: 0 },
			weekend: { days: 0, hours: 0 },
			holiday: { days: 0, hours: 0 },
			streak: { days: 1, from: '2026-10-01', to: '2026-10-01' },
			weekends: { worked: 0, total: 2 },
			// Nothing on a Tuesday, a Wednesday or a Friday, and Tuesday comes first.
			lightest: { weekday: 2, average: 0 }
		});
		expect(
			habits.long.hours +
				habits.weekend.hours +
				habits.holiday.hours -
				habits.empty.hours -
				habits.short.hours
		).toBe(year.pace);
	});

	it('names no lightest weekday before each has had a working day', () => {
		// Thursday the 1st and Friday the 2nd only.
		expect(dayHabits({ summary: year, today: '2026-10-02' }).lightest).toBeUndefined();
	});

	it('counts a weekend worked once, and a run of days through it', () => {
		const through = {
			...data,
			entries: [
				...data.entries,
				entry({ date: '2026-10-09', hours: 10 }),
				entry({ date: '2026-10-10', hours: 4.5 }),
				entry({ date: '2026-10-11', hours: 1 })
			]
		};
		const summary = summarizeYear({ data: through, year: 2026, today: '2026-10-12' });
		expect(dayHabits({ summary, today: '2026-10-12' })).toMatchObject({
			empty: { days: 4, hours: 32 },
			long: { days: 1, hours: 2 },
			weekend: { days: 2, hours: 5.5 },
			streak: { days: 5, from: '2026-10-08', to: '2026-10-12' },
			weekends: { worked: 1, total: 2 }
		});
	});

	it('counts a holiday worked apart from a weekend, unless it falls on one', () => {
		const worked = {
			...data,
			replaceHolidays: false,
			holidays: [
				{ date: '2026-10-09', name: 'Friday' },
				{ date: '2026-10-10', name: 'Saturday' }
			],
			entries: [entry({ date: '2026-10-09', hours: 6 }), entry({ date: '2026-10-10', hours: 4 })]
		};
		const summary = summarizeYear({ data: worked, year: 2026, today: '2026-10-12' });
		expect(dayHabits({ summary, today: '2026-10-12' })).toMatchObject({
			weekend: { days: 1, hours: 4 },
			holiday: { days: 1, hours: 6 }
		});
	});

	it('averages the months finished, taking the deductions from the average month', () => {
		const logged: WorkLogData = {
			...data,
			deductions: [{ id: 'tax', name: 'Tax', kind: 'percent', rate: 20, base: 'gross', order: 0 }],
			entries: [
				entry({ date: '2026-10-01', hours: 100 }),
				entry({ date: '2026-11-02', clientId: 'zenos', hours: 60 }),
				entry({ date: '2026-12-01', hours: 5 })
			]
		};
		const average = (today: string) =>
			monthlyAverage({
				data: logged,
				summary: summarizeYear({ data: logged, year: 2026, today }),
				today
			});
		// October and November: 160 hours of the 344 expected, and 4000 and 2520 USD, which is
		// 26080 MYR. December, ten days in, is left out.
		expect(average('2026-12-10')).toMatchObject({
			months: 2,
			hours: 80,
			expected: 172,
			clients: { svelte: 50, zenos: 30 },
			pay: { currency: 'MYR', gross: 13040, net: 10432 }
		});
		expect(average('2026-12-10')?.pay?.lines.map((line) => line.amount)).toEqual([2608]);
		// Once the year is over, December counts too.
		expect(average('2027-01-05')).toMatchObject({ months: 3, hours: 55 });
		// Nothing to average while the first month logged is under way.
		expect(average('2026-10-20')).toBeUndefined();
	});
});

describe('cost of time off', () => {
	// October pays 160 MYR an hour and November 200. December is still to come.
	const data: WorkLogData = {
		...emptyWorkLog(),
		clients: [svelte, zenos],
		exchange: { from: 'USD', to: 'MYR', rate: 4 },
		entries: [
			...monthDates('2026-10')
				.filter((date) => isWeekday(date) && date !== '2026-10-05')
				.map((date) => entry({ date, hours: date === '2026-10-06' ? 5 : 8 })),
			entry({ date: '2026-10-10', hours: 4 }),
			...monthDates('2026-11')
				.filter((date) => isWeekday(date) && date !== '2026-11-02')
				.map((date) => entry({ date, hours: 8, rate: 50 }))
		]
	};
	const cost = (log: WorkLogData) =>
		timeOffCost({
			data: log,
			summary: summarizeYear({ data: log, year: 2026, today: '2026-11-30' })
		});

	it('prices each month’s hours under or over at its own rate', () => {
		// October is 7 hours under, a day and three hours less four on a Saturday. November is 8 under.
		expect(cost(data)).toEqual({
			currency: 'MYR',
			gross: -2720,
			months: { '2026-10': -1120, '2026-11': -1600, '2026-12': 0 }
		});
	});

	it('takes off what the top band would have, and nothing for a fixed deduction', () => {
		const result = cost({
			...data,
			deductions: [
				{ id: 'fee', name: 'Fee', kind: 'fixed', amount: 100, base: 'gross', order: 0 },
				{
					id: 'tax',
					name: 'Tax',
					kind: 'bands',
					yearly: true,
					bands: [{ upTo: 10000, rate: 0 }, { rate: 25 }],
					base: 'gross',
					order: 1
				}
			]
		});
		expect(result?.gross).toBe(-2720);
		expect(result?.months).toMatchObject({ '2026-10': -840, '2026-11': -1200 });
	});

	it('leaves out the deductions of other years', () => {
		const tax = (rate: number, years: { fromYear?: number; toYear?: number }) =>
			({
				id: `${rate}`,
				name: 'Tax',
				kind: 'percent',
				rate,
				base: 'gross',
				order: 0,
				...years
			}) as const;
		const deductions = [tax(25, { toYear: 2026 }), tax(50, { fromYear: 2027 })];
		expect(cost({ ...data, deductions })?.months['2026-11']).toBe(-1200);
	});

	it('uses the year’s rate for a month with nothing logged', () => {
		const october = { ...data, entries: data.entries.filter((e) => e.date < '2026-11-01') };
		// November's 21 working days at October's 160 an hour.
		expect(cost(october)?.months['2026-11']).toBe(-26880);
	});

	it('has no cost where nothing was paid', () => {
		expect(cost({ ...data, clients: [{ ...svelte, rate: 0 }], entries: [data.entries[0]] })).toBe(
			undefined
		);
	});
});

describe('days-off budget', () => {
	it('takes hours short off the allowance and adds counted holidays on top', () => {
		const data: WorkLogData = {
			...emptyWorkLog(),
			clients: [svelte],
			allowance: { days: 14, holidays: true },
			holidays: [
				{ date: '2026-08-31', name: 'Merdeka' },
				{ date: '2026-12-25', name: 'Christmas' }
			],
			entries: [entry({ date: '2026-10-01', hours: 12 })]
		};
		// By the 12th, October expected 64 hours: 52 short is 6.5 days, and Christmas is still to come.
		expect(daysOffBudget({ data, year: 2026, today: '2026-10-12' })).toEqual({
			total: 16,
			holidays: 2,
			holidaysLeft: 1,
			short: 6.5,
			left: 8.5,
			coveredHours: 52
		});
		// November logged nothing, so all 21 of its days count, but nothing before October does. The
		// allowance covers 14 days of the 41.5 short.
		expect(daysOffBudget({ data, year: 2026, today: '2026-11-30' })).toMatchObject({
			short: 41.5,
			left: -26.5,
			coveredHours: 112
		});
		expect(
			daysOffBudget({ data: { ...data, allowance: undefined }, year: 2026, today: '2026-10-12' })
		).toBe(undefined);
	});
});

describe('month pace', () => {
	it('takes hours short as days off until the allowance runs out', () => {
		const data: WorkLogData = {
			...emptyWorkLog(),
			clients: [svelte],
			entries: [entry({ date: '2026-10-01', hours: 12 })]
		};
		const pace = (days: number) => {
			const log = { ...data, allowance: { days, holidays: false } };
			const summary = summarizeMonth({ data: log, month: '2026-10', today: '2026-10-12' });
			return monthPace({ data: log, summary, today: '2026-10-12' });
		};
		// 52 hours short by the 12th is 6.5 days. The 44 short before today are not made up, so the
		// 120 hours left take 8 a day over the 15 working days from the 12th.
		expect(pace(10)).toMatchObject({ pace: 0, daysOff: 6.5, neededPerDay: 8, daysOffToTake: 0 });
		expect(pace(2)).toMatchObject({ pace: -36, daysOff: 2, neededPerDay: 9.87 });

		// 12 hours against the 8 expected by the 1st are 4 over, which earn half a day off.
		const summary = summarizeMonth({ data, month: '2026-10', today: '2026-10-01' });
		expect(monthPace({ data, summary, today: '2026-10-01' })).toMatchObject({
			pace: 4,
			daysOff: -0.5
		});
	});
});

describe('December', () => {
	// October and November are worked in full, so all 5 days off are still free in December.
	const data: WorkLogData = {
		...emptyWorkLog(),
		clients: [svelte],
		allowance: { days: 5, holidays: false },
		entries: [
			...monthDates('2026-10'),
			...monthDates('2026-11'),
			...monthDates('2026-12').filter((date) => date < '2026-12-22')
		]
			.filter(isWeekday)
			.map((date) => entry({ date, hours: 8 }))
	};
	const today = '2026-12-22';
	const summary = summarizeMonth({ data, month: '2026-12', today });

	it('takes the days off still free out of the days left to work', () => {
		// 8 working days are left from the 22nd: 5 are days off, and the other 3 take 8 hours each.
		expect(monthPace({ data, summary, today })).toMatchObject({
			daysOffToTake: 5,
			remaining: 24,
			neededPerDay: 8
		});
		expect(monthProjection({ data, summary, today })).toMatchObject({ remaining: 24 });
	});

	it('stops counting today once its hours are in, and divides by the days before rounding them', () => {
		// The 22nd logged leaves 7 working days: 5 are days off, so two days of 8 hours are left.
		const logged = { ...data, entries: [...data.entries, entry({ date: today, hours: 8 })] };
		const month = summarizeMonth({ data: logged, month: '2026-12', today });
		expect(monthPace({ data: logged, summary: month, today })).toMatchObject({
			remaining: 16,
			workingDaysLeft: 2,
			neededPerDay: 8
		});
		const year = summarizeYear({ data: logged, year: 2026, today });
		expect(yearPace({ data: logged, summary: year, today })).toMatchObject({
			workingDaysLeft: 2,
			neededPerDay: 8
		});
		// 3.6 hours of days off are 0.45 of a day, shown as 0.5, and the days worked still take 8.
		const part = { ...data, allowance: { days: 0.45, holidays: false } };
		expect(monthPace({ data: part, summary, today })).toMatchObject({
			daysOffToTake: 0.5,
			neededPerDay: 8
		});
	});

	it('takes no more days off than the month has left', () => {
		const log = { ...data, allowance: { days: 20, holidays: false } };
		expect(monthPace({ data: log, summary, today })).toMatchObject({
			daysOffToTake: 8,
			remaining: 0,
			neededPerDay: 0
		});
	});

	it('asks the same of a day over the year as over the month', () => {
		const year = summarizeYear({ data, year: 2026, today });
		expect(yearPace({ data, summary: year, today })).toEqual({
			remaining: 24,
			daysOffToTake: 5,
			workingDaysLeft: 3,
			neededPerDay: 8
		});
		// Two days short in October use two of the five, and the other three are still to take.
		const entries = data.entries.filter((each) => each.date > '2026-10-02');
		const short = summarizeYear({ data: { ...data, entries }, year: 2026, today });
		expect(yearPace({ data: { ...data, entries }, summary: short, today })).toMatchObject({
			remaining: 40,
			daysOffToTake: 3,
			neededPerDay: 8
		});
	});

	it('leaves the days off out of the year’s projected earnings once', () => {
		const year = (days: number) =>
			summarizeYear({ data: { ...data, allowance: { days, holidays: false } }, year: 2026, today })
				.earnings?.projected;
		expect(year(0)! - year(5)!).toBe(40 * svelte.rate);
	});
});
