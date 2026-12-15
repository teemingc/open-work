import { toIsoDate } from './format';
import {
	daysOffBudget,
	monthDates,
	monthNet,
	monthOf,
	monthPace,
	summarizeMonth,
	summarizeYear,
	type DayKind,
	type WorkLogData
} from './worklog';

/** One day of the month as it was logged. */
export interface MonthFileLoggedDay {
	date: string;
	kind: DayKind;
	/** Hours expected on this day: none on a weekend or a holiday. */
	expected: number;
	logged: number;
}

/** What the month comes to if nothing more is logged before this day. */
export interface MonthFileDay {
	date: string;
	/** Hours expected by the end of this day. */
	expectedSoFar: number;
	/** Hours ahead of that, or behind when negative, after the days off that cover hours short. */
	pace: number;
	/** Hours a working day, from this day on, that finish the month on target. */
	neededPerDay: number;
	/** Working days left, counting this one. */
	workingDaysLeft: number;
	/** Days off taken this month, or earned when negative. */
	daysOff: number;
	/** Days off left this year, when an allowance is set. */
	daysOffLeft?: number;
}

export interface MonthFile {
	version: 1;
	month: string;
	expected: number;
	logged: number;
	/** After deductions, when the clients' currencies add up to one sum. */
	earned?: { amount: number; currency: string };
	/** Earnings per currency, before deductions. */
	amounts: Record<string, number>;
	clients: { name: string; hours: number; target?: number }[];
	/** From today to the month's last day, so a reader takes the row for its own today. */
	days: MonthFileDay[];
	/** Every day of the month, from the 1st, with the hours logged on it. */
	loggedDays: MonthFileLoggedDay[];
	/** The year's hours on the date of the first row of `days`. */
	year: { expected: number; expectedSoFar: number; logged: number };
}

export function monthFile({ data, today }: { data: WorkLogData; today: string }): MonthFile {
	const month = monthOf(today);
	const summary = summarizeMonth({ data, month, today });
	const days = monthDates(month)
		.filter((date) => date >= today)
		.map((date): MonthFileDay => {
			const onDate = summarizeMonth({ data, month, today: date });
			const { pace, neededPerDay, daysOff } = monthPace({ data, summary: onDate, today: date });
			return {
				date,
				expectedSoFar: onDate.expectedSoFar,
				pace,
				neededPerDay,
				workingDaysLeft: onDate.workingDaysLeft,
				daysOff,
				daysOffLeft: daysOffBudget({ data, year: Number(month.slice(0, 4)), today: date })?.left
			};
		});
	const year = summarizeYear({ data, year: Number(month.slice(0, 4)), today });
	return {
		version: 1,
		month,
		expected: summary.expected,
		logged: summary.logged,
		earned: monthNet({ data, amounts: summary.amounts }),
		amounts: summary.amounts,
		clients: summary.clients.map(({ client, hours, target }) => ({
			name: client.name,
			hours,
			target
		})),
		days,
		loggedDays: summary.days.map(({ date, kind, expected, logged }) => ({
			date,
			kind,
			expected,
			logged
		})),
		year: { expected: year.expected, expectedSoFar: year.expectedSoFar, logged: year.logged }
	};
}

/** The file as it stands today, on this device's calendar. */
export function monthFileToday(data: WorkLogData): MonthFile {
	return monthFile({ data, today: toIsoDate(new Date()) });
}
