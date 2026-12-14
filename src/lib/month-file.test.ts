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
		expect(file.clients).toEqual([{ name: 'Svelte', hours: 16, target: undefined }]);
	});

	it('falls a day further behind on each row from today to the month end', () => {
		const { days } = monthFile({ data: log(), today: '2026-12-15' });
		expect(days[0].date).toBe('2026-12-15');
		expect(days.at(-1)?.date).toBe('2026-12-31');
		expect(days[0]).toMatchObject({ expectedSoFar: 88, pace: -72, workingDaysLeft: 13 });
		expect(days[1]).toMatchObject({ expectedSoFar: 96, pace: -80, workingDaysLeft: 12 });
		expect(days.at(-1)).toMatchObject({ expectedSoFar: 184, workingDaysLeft: 1 });
	});
});
