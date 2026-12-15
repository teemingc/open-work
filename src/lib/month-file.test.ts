import { describe, expect, it } from 'vitest';
import { monthFile } from './month-file';
import { emptyWorkLog, type WorkLogData } from './worklog';

function log(): WorkLogData {
	return {
		...emptyWorkLog(),
		clients: [{ id: 'c', name: 'Svelte', rate: 50, currency: 'USD', openCollective: false }],
		entries: ['2026-12-01', '2026-12-02'].map((date, index) => ({
			id: String(index),
			clientId: 'c',
			date,
			hours: 8,
			items: []
		}))
	};
}

describe('monthFile', () => {
	it('totals the 23 weekdays of December 2026 at 8 hours each', () => {
		const file = monthFile({ data: log(), today: '2026-12-15' });
		expect(file.month).toBe('2026-12');
		expect(file.expected).toBe(184);
		expect(file.logged).toBe(16);
		expect(file.amounts).toEqual({ USD: 800 });
		expect(file.clients).toEqual([
			{ name: 'Svelte', hours: 16, target: undefined, color: undefined }
		]);
	});

	it('falls a day further behind on each row from today to the month end', () => {
		const { days } = monthFile({ data: log(), today: '2026-12-15' });
		expect(days[0].date).toBe('2026-12-15');
		expect(days.at(-1)?.date).toBe('2026-12-31');
		expect(days[0]).toMatchObject({ expectedSoFar: 88, pace: -72, workingDaysLeft: 13 });
		expect(days[1]).toMatchObject({ expectedSoFar: 96, pace: -80, workingDaysLeft: 12 });
		expect(days.at(-1)).toMatchObject({ expectedSoFar: 184, workingDaysLeft: 1 });
	});

	it('lists every day of the month with the hours logged on it', () => {
		const { loggedDays } = monthFile({ data: log(), today: '2026-12-15' });
		expect(loggedDays).toHaveLength(31);
		expect(loggedDays[0]).toEqual({
			date: '2026-12-01',
			kind: 'work',
			expected: 8,
			logged: 8,
			clients: { Svelte: 8 }
		});
		expect(loggedDays[2]).toMatchObject({ date: '2026-12-03', kind: 'work', logged: 0 });
		expect(loggedDays[2].clients).toBeUndefined();
		expect(loggedDays[4]).toMatchObject({ date: '2026-12-05', kind: 'weekend', expected: 0 });
	});

	it('counts the year from December, the first month logged', () => {
		const { year } = monthFile({ data: log(), today: '2026-12-15' });
		expect(year).toMatchObject({ expected: 184, expectedSoFar: 88, logged: 16 });
		expect(year.months).toEqual([
			{
				month: '2026-12',
				expected: 184,
				logged: 16,
				clients: { Svelte: 16 },
				earned: { amount: 800, currency: 'USD' }
			}
		]);
		expect(year.clients).toEqual([
			{ name: 'Svelte', hours: 16, amount: 800, currency: 'USD', color: undefined }
		]);
	});

	it('takes each deduction from the pay so far and from where the month could end', () => {
		const data: WorkLogData = {
			...log(),
			deductions: [
				{
					id: 'd',
					updatedAt: '',
					name: 'Income tax',
					kind: 'percent',
					rate: 10,
					base: 'gross',
					order: 0
				}
			]
		};
		const { takeHome } = monthFile({ data, today: '2026-12-15' });
		expect(takeHome).toMatchObject({
			currency: 'USD',
			gross: { soFar: 800 },
			deductions: [{ name: 'Income tax', soFar: 80 }],
			net: { soFar: 720 }
		});
		expect(takeHome!.net.projected).toBeGreaterThan(720);
	});
});
