import { toIsoDate } from './format';
import { daysOffBudget, monthPace, monthProjection, summarizeYear } from './pace';
import { deductionsIn, monthNet, takeHome } from './take-home';
import {
	monthDates,
	monthOf,
	summarizeMonth,
	yearOf,
	type ClientTotal,
	type DayKind
} from './calendar';
import type { WorkLogData } from './worklog';

/** One day of the month as it was logged. */
export interface MonthFileLoggedDay {
	date: string;
	kind: DayKind;
	/** Hours expected on this day: none on a weekend or a holiday. */
	expected: number;
	logged: number;
	/** Hours per client name, on a day with hours. */
	clients?: Record<string, number>;
}

/** One month of the year. */
export interface MonthFileMonth {
	month: string;
	expected: number;
	logged: number;
	/** Hours per client name. */
	clients: Record<string, number>;
	/** After deductions, when the clients' currencies add up to one sum. */
	earned?: { amount: number; currency: string };
}

/** A client's year, in the client's own currency. */
export interface MonthFileClient {
	name: string;
	hours: number;
	amount: number;
	currency: string;
	color?: string;
}

/** Pay in your home currency so far, and where the month could end. */
export interface MonthFileTakeHome {
	currency: string;
	/** The gross pay the month could end between. */
	low: number;
	high: number;
	gross: { soFar: number; projected: number };
	deductions: { name: string; soFar: number; projected: number }[];
	net: { soFar: number; projected: number };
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
	/** Working days left to work, counting this one: December leaves out the days off still to take. */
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
	clients: { name: string; hours: number; target?: number; color?: string }[];
	/** From today to the month's last day, so a reader takes the row for its own today. */
	days: MonthFileDay[];
	/** Every day of the month, from the 1st, with the hours logged on it. */
	loggedDays: MonthFileLoggedDay[];
	/** The year on the date of the first row of `days`, from the first month logged. */
	year: {
		expected: number;
		expectedSoFar: number;
		logged: number;
		months: MonthFileMonth[];
		clients: MonthFileClient[];
	};
	/** Left out when the clients' currencies cannot be added up. */
	takeHome?: MonthFileTakeHome;
}

function hoursByName(clients: ClientTotal[]): Record<string, number> {
	const hours: Record<string, number> = {};
	for (const total of clients) {
		if (total.hours > 0) hours[total.client.name] = (hours[total.client.name] ?? 0) + total.hours;
	}
	return hours;
}

function yearClients(months: { clients: ClientTotal[] }[]): MonthFileClient[] {
	const byId = new Map<string, MonthFileClient>();
	for (const { clients } of months) {
		for (const { client, hours, amount } of clients) {
			const total = byId.get(client.id) ?? {
				name: client.name,
				hours: 0,
				amount: 0,
				currency: client.currency,
				color: client.color
			};
			total.hours = Math.round((total.hours + hours) * 100) / 100;
			total.amount = Math.round((total.amount + amount) * 100) / 100;
			byId.set(client.id, total);
		}
	}
	return [...byId.values()].filter((total) => total.hours > 0);
}

function monthTakeHome({
	data,
	month,
	projection
}: {
	data: WorkLogData;
	month: string;
	projection: NonNullable<ReturnType<typeof monthProjection>>;
}): MonthFileTakeHome {
	const deductions = deductionsIn({ deductions: data.deductions, year: yearOf(month) });
	const soFar = takeHome({ gross: projection.earned, deductions });
	const projected = takeHome({ gross: projection.average, deductions });
	return {
		currency: projection.currency,
		low: projection.low,
		high: projection.high,
		gross: { soFar: projection.earned, projected: projection.average },
		deductions: soFar.lines.map(({ deduction, amount }, index) => ({
			name: deduction.name,
			soFar: amount,
			projected: projected.lines[index].amount
		})),
		net: { soFar: soFar.net, projected: projected.net }
	};
}

export function monthFile({ data, today }: { data: WorkLogData; today: string }): MonthFile {
	const month = monthOf(today);
	const summary = summarizeMonth({ data, month, today });
	const days = monthDates(month)
		.filter((date) => date >= today)
		.map((date): MonthFileDay => {
			const onDate = summarizeMonth({ data, month, today: date });
			const { pace, neededPerDay, daysOff, workingDaysLeft } = monthPace({
				data,
				summary: onDate,
				today: date
			});
			return {
				date,
				expectedSoFar: onDate.expectedSoFar,
				pace,
				neededPerDay,
				workingDaysLeft,
				daysOff,
				daysOffLeft: daysOffBudget({ data, year: yearOf(month), today: date })?.left
			};
		});
	const year = summarizeYear({ data, year: yearOf(month), today });
	const names = new Map(data.clients.map((client) => [client.id, client.name]));
	const projection = monthProjection({ data, summary, today });
	return {
		version: 1,
		month,
		expected: summary.expected,
		logged: summary.logged,
		earned: monthNet({ data, month, amounts: summary.amounts }),
		amounts: summary.amounts,
		clients: summary.clients.map(({ client, hours, target }) => ({
			name: client.name,
			hours,
			target,
			color: client.color
		})),
		days,
		loggedDays: summary.days.map(({ date, kind, expected, logged, byClient }) => ({
			date,
			kind,
			expected,
			logged,
			clients:
				logged > 0
					? Object.fromEntries(
							Object.entries(byClient).map(([id, hours]) => [names.get(id) ?? id, hours])
						)
					: undefined
		})),
		year: {
			expected: year.expected,
			expectedSoFar: year.expectedSoFar,
			logged: year.logged,
			months: year.months.map((each) => ({
				month: each.month,
				expected: each.expected,
				logged: each.logged,
				clients: hoursByName(each.clients),
				earned: monthNet({ data, month: each.month, amounts: each.amounts })
			})),
			clients: yearClients(year.months)
		},
		takeHome: projection && monthTakeHome({ data, month, projection })
	};
}

/** The file as it stands today, on this device's calendar. */
export function monthFileToday(data: WorkLogData): MonthFile {
	return monthFile({ data, today: toIsoDate(new Date()) });
}
