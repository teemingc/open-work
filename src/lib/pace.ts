/**
 * How a month and a year are going: pace, projected earnings and days off, worked out from the
 * month totals in `calendar.ts`.
 */

import { addDays, parseIsoDate } from './format';
import { deductionsIn, homeAmount, takeHome, yearTakeHome } from './take-home';
import {
	monthDates,
	monthOf,
	observedHolidays,
	summarizeMonth,
	yearOf,
	type DaySummary,
	type MonthSummary
} from './calendar';
import { activeClients, rateOn, round2, type Deduction, type WorkLogData } from './worklog';

/** A year's months from the first one logged, like "2026-10". */
function countedMonths({ data, year }: { data: WorkLogData; year: number }): string[] {
	const firstLogged = data.entries.reduce(
		(first, entry) => (monthOf(entry.date) < first ? monthOf(entry.date) : first),
		'9999-12'
	);
	return Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`).filter(
		(month) => month >= firstLogged
	);
}

/** The days off allowance in hours, or 0 without one. */
function allowanceHours({ allowance, hoursPerDay }: WorkLogData): number {
	return (allowance?.days ?? 0) * hoursPerDay;
}

/** The hours months are short by the end of today, as a pace counts them: below zero when over. */
function hoursShort(months: MonthSummary[]): number {
	return months.reduce((sum, month) => sum + (month.expectedSoFar - month.logged), 0);
}

/** The hours days are short before today, for what is left to work, as today can still be worked. */
function hoursShortBefore({ days, today }: { days: DaySummary[]; today: string }): number {
	return days
		.filter((day) => day.date < today)
		.reduce((sum, day) => sum + day.expected - day.logged, 0);
}

/**
 * The hours of the days off allowance still free for a month: what the hours short in the year's
 * earlier months have not used up.
 */
function allowanceLeft({
	data,
	month,
	today
}: {
	data: WorkLogData;
	month: string;
	today: string;
}): number {
	if (!data.allowance) return 0;
	const earlier = countedMonths({ data, year: yearOf(month) })
		.filter((other) => other < month)
		.map((other) => summarizeMonth({ data, month: other, today }));
	return Math.max(0, allowanceHours(data) - Math.max(0, hoursShort(earlier)));
}

/**
 * The hours a month fell short before today that the days off allowance covers, so they are days
 * off taken rather than hours to make up.
 */
function coveredShortfall({
	data,
	summary,
	today
}: {
	data: WorkLogData;
	summary: MonthSummary;
	today: string;
}): number {
	const short = hoursShortBefore({ days: summary.days, today });
	if (short <= 0) return 0;
	return round2(Math.min(short, allowanceLeft({ data, month: summary.month, today })));
}

/**
 * The hours of a month still to work: what is left of it, less the hours short before today that
 * days off cover. December also leaves out the days off still free, as they do not carry over to
 * the next year, so they are days to take before it ends.
 */
function hoursToWork({
	data,
	summary,
	today
}: {
	data: WorkLogData;
	summary: MonthSummary;
	today: string;
}): { remaining: number; daysOffToTake: number } {
	const covered = coveredShortfall({ data, summary, today });
	const remaining = Math.max(0, round2(summary.remaining - covered));
	if (!summary.month.endsWith('-12') || data.hoursPerDay <= 0) {
		return { remaining, daysOffToTake: 0 };
	}
	const free = allowanceLeft({ data, month: summary.month, today }) - covered;
	const toTake = Math.max(0, Math.min(free, remaining));
	return { remaining: round2(remaining - toTake), daysOffToTake: toTake / data.hoursPerDay };
}

/**
 * What the hours left ask of each day still to work: the working days left, less the days off to
 * take, and less today once its hours are in, or a full day logged would still count as one to work.
 */
function perDay({
	days,
	today,
	remaining,
	workingDaysLeft,
	daysOffToTake
}: {
	days: DaySummary[];
	today: string;
	remaining: number;
	workingDaysLeft: number;
	daysOffToTake: number;
}): { neededPerDay: number; daysOffToTake: number; workingDaysLeft: number } {
	const done = days.some(
		(day) => day.date === today && day.kind === 'work' && day.logged >= day.expected
	);
	const left = workingDaysLeft - (done ? 1 : 0) - daysOffToTake;
	const tenth = (value: number) => Math.round(value * 10) / 10;
	return {
		neededPerDay: round2(left > 0 ? remaining / Math.max(1, left) : remaining),
		daysOffToTake: tenth(daysOffToTake),
		workingDaysLeft: Math.max(0, tenth(left))
	};
}

/**
 * A month's pace with the hours short that the days off allowance covers taken as days off: the
 * pace is behind only by what the allowance does not cover, and the hours a day that finish the
 * month leave out the days off already taken. Hours over count as days off earned, below zero.
 * In December the days off still free are taken too: `daysOffToTake` of the working days left,
 * with the hours a day over the days that remain.
 */
export function monthPace({
	data,
	summary,
	today
}: {
	data: WorkLogData;
	summary: MonthSummary;
	today: string;
}): {
	pace: number;
	daysOff: number;
	neededPerDay: number;
	/** Hours still to work this month. */
	remaining: number;
	daysOffToTake: number;
	/** Working days left, less the days off to take, and less today once its hours are in. */
	workingDaysLeft: number;
} {
	const { remaining, daysOffToTake } = hoursToWork({ data, summary, today });
	const rest = {
		remaining,
		...perDay({
			days: summary.days,
			today,
			remaining,
			workingDaysLeft: summary.workingDaysLeft,
			daysOffToTake
		})
	};
	if (data.hoursPerDay <= 0) return { pace: summary.pace, daysOff: 0, ...rest };
	// Hours over are days off earned, counted as days off below none.
	if (summary.pace >= 0)
		return {
			pace: summary.pace,
			daysOff: -Math.round((summary.pace / data.hoursPerDay) * 10) / 10 || 0,
			...rest
		};
	const covered = Math.min(-summary.pace, allowanceLeft({ data, month: summary.month, today }));
	return {
		pace: round2(summary.pace + covered),
		daysOff: Math.round((covered / data.hoursPerDay) * 10) / 10,
		...rest
	};
}

/**
 * The month's earnings so far, and where they could end if the hours still expected are worked:
 * at each client's share of the hours (average), all at the lowest rate, or all at the highest.
 * Hours short that days off cover are not expected to be made up, nor are December's days off
 * still to take, and `remaining` is the hours that are. A rate that changes mid-month counts as
 * the whole month's, on purpose: a mid-month raise applies to the whole month. In your home currency, or `undefined`
 * when the clients' currencies cannot be added up.
 */
export function monthProjection({
	data,
	summary,
	today
}: {
	data: WorkLogData;
	summary: MonthSummary;
	today: string;
}):
	| {
			earned: number;
			low: number;
			average: number;
			high: number;
			remaining: number;
			currency: string;
	  }
	| undefined {
	const earned = homeAmount({ data, amounts: summary.amounts });
	if (!earned) return undefined;
	const lastDay = monthDates(summary.month).at(-1)!;
	const clients = activeClients(data.clients).flatMap((client) => {
		const home = homeAmount({ data, amounts: { [client.currency]: rateOn(client, lastDay) } });
		return home && home.currency === earned.currency ? [{ client, rate: home.amount }] : [];
	});
	if (clients.length === 0)
		return {
			...earned,
			earned: earned.amount,
			low: earned.amount,
			average: earned.amount,
			high: earned.amount,
			remaining: 0
		};
	const { remaining } = hoursToWork({ data, summary, today });
	const rates = clients.map(({ rate }) => rate);
	const mean = rates.reduce((sum, rate) => sum + rate, 0) / rates.length;
	// Hours each client still has toward its share, then the rest at the clients' average rate.
	let assigned = 0;
	let byShare = 0;
	for (const { client, rate } of clients) {
		const total = summary.clients.find((other) => other.client.id === client.id);
		if (total?.target === undefined) continue;
		const left = Math.min(Math.max(0, total.target - total.hours), remaining - assigned);
		assigned += left;
		byShare += left * rate;
	}
	const rest = Math.max(0, remaining - assigned);
	return {
		currency: earned.currency,
		earned: earned.amount,
		low: round2(earned.amount + remaining * Math.min(...rates)),
		average: round2(earned.amount + byShare + rest * mean),
		high: round2(earned.amount + remaining * Math.max(...rates)),
		remaining
	};
}

/** A year's average month: its hours, and its pay with what each deduction takes from it. */
export interface MonthlyAverage {
	/** The months averaged: those finished, as a month under way would pull the average down. */
	months: number;
	hours: number;
	expected: number;
	/** Each client's hours, by its id. */
	clients: Record<string, number>;
	/** `undefined` when the months' currencies cannot be added up. */
	pay?: {
		currency: string;
		gross: number;
		lines: { deduction: Deduction; amount: number }[];
		net: number;
	};
}

/**
 * The average of a year's finished months, with deductions taken a month at a time as each month's
 * pay has them. `undefined` until a month of the year is over.
 */
export function monthlyAverage({
	data,
	summary,
	today
}: {
	data: WorkLogData;
	summary: YearSummary;
	today: string;
}): MonthlyAverage | undefined {
	const thisMonth = monthOf(today);
	const months = summary.months.filter((month) => month.month < thisMonth);
	if (months.length === 0) return undefined;

	const amounts: Record<string, number> = {};
	const clients: Record<string, number> = {};
	for (const month of months) {
		for (const [currency, amount] of Object.entries(month.amounts)) {
			amounts[currency] = round2((amounts[currency] ?? 0) + amount);
		}
		for (const total of month.clients) {
			clients[total.client.id] = (clients[total.client.id] ?? 0) + total.hours;
		}
	}
	for (const id of Object.keys(clients)) clients[id] = round2(clients[id] / months.length);
	const earned = homeAmount({ data, amounts });
	const gross = earned && round2(earned.amount / months.length);
	return {
		months: months.length,
		hours: round2(months.reduce((sum, month) => sum + month.logged, 0) / months.length),
		expected: round2(months.reduce((sum, month) => sum + month.expected, 0) / months.length),
		clients,
		pay:
			earned && gross !== undefined
				? {
						currency: earned.currency,
						gross,
						...takeHome({
							gross,
							deductions: deductionsIn({
								deductions: data.deductions,
								year: yearOf(months[0].month)
							})
						})
					}
				: undefined
	};
}

/** A year's hours against what you expected, and its earnings, from the first month you logged. */
export interface YearSummary {
	/** Each month counted, from January or the first month you logged, to December. */
	months: MonthSummary[];
	/** Expected over all the months counted. */
	expected: number;
	expectedSoFar: number;
	logged: number;
	/** Logged minus expected so far: positive when ahead. */
	pace: number;
	/** Hours still to log to reach the year's expected hours. */
	remaining: number;
	/** Working days left in the year, counting today. */
	workingDaysLeft: number;
	/** Hours a working day to end the year on target, catching up on any shortfall. */
	neededPerDay: number;
	/** Running totals by day through the year, with logged only up to today. */
	days: { date: string; expected: number; logged: number | null }[];
	/**
	 * Earned so far in your home currency, and where the year could end if the hours still expected
	 * are worked at each client's current rate and share. `undefined` when currencies cannot be added.
	 */
	earnings?: {
		currency: string;
		earned: number;
		projected: number;
		/** The months counted up to and including this one, and in all. */
		monthsSoFar: number;
		months: number;
	};
}

export function summarizeYear({
	data,
	year,
	today
}: {
	data: WorkLogData;
	year: number;
	today: string;
}): YearSummary {
	const thisMonth = monthOf(today);
	const months = countedMonths({ data, year }).map((month) =>
		summarizeMonth({ data, month, today })
	);

	let expected = 0;
	let logged = 0;
	const days: YearSummary['days'] = [];
	for (const summary of months) {
		for (const day of summary.days) {
			expected += day.expected;
			logged = round2(logged + day.logged);
			days.push({ date: day.date, expected, logged: day.date <= today ? logged : null });
		}
	}
	const expectedSoFar = months.reduce((sum, summary) => sum + summary.expectedSoFar, 0);
	const workingDaysLeft = months.reduce((sum, summary) => sum + summary.workingDaysLeft, 0);
	const remaining = Math.max(0, round2(expected - logged));

	let earnings: YearSummary['earnings'];
	const amounts: Record<string, number> = {};
	for (const summary of months) {
		for (const [currency, amount] of Object.entries(summary.amounts)) {
			amounts[currency] = round2((amounts[currency] ?? 0) + amount);
		}
	}
	const earned = homeAmount({ data, amounts });
	if (earned) {
		// A month gone by is what you earned in it; this month and later add the hours still expected,
		// less the days off still to take, which no month can be given.
		let projected = 0;
		let ahead = 0;
		let hours = 0;
		let short = 0;
		for (const summary of months) {
			if (summary.month < thisMonth) {
				projected += homeAmount({ data, amounts: summary.amounts })?.amount ?? 0;
				short += summary.expected - summary.logged;
				continue;
			}
			const month = monthProjection({ data, summary, today });
			if (!month) continue;
			projected += month.earned;
			ahead += month.average - month.earned;
			hours += month.remaining;
			short += summary.remaining - month.remaining;
		}
		const daysOff = Math.max(0, allowanceHours(data) - Math.max(0, short));
		if (hours > 0) projected += (ahead * Math.max(0, hours - daysOff)) / hours;
		earnings = {
			currency: earned.currency,
			earned: earned.amount,
			projected: round2(projected),
			monthsSoFar: months.filter((summary) => summary.month <= thisMonth).length,
			months: months.length
		};
	}

	return {
		months,
		expected,
		expectedSoFar,
		logged,
		pace: round2(logged - expectedSoFar),
		remaining,
		workingDaysLeft,
		neededPerDay: workingDaysLeft > 0 ? round2(remaining / workingDaysLeft) : remaining,
		days,
		earnings
	};
}

/**
 * What the rest of a year asks of a working day once its days off are taken: the allowance comes
 * out of the hours left, and the days off still free, which hours short before today have not
 * used, come out of the working days left.
 */
export function yearPace({
	data,
	summary,
	today
}: {
	data: WorkLogData;
	summary: YearSummary;
	today: string;
}): { remaining: number; daysOffToTake: number; workingDaysLeft: number; neededPerDay: number } {
	const allowance = allowanceHours(data);
	const days = summary.months.flatMap((month) => month.days);
	const short = hoursShortBefore({ days, today });
	const covered = Math.min(Math.max(0, short), allowance);
	const left = Math.max(0, round2(summary.remaining - covered));
	const toTake = Math.min(allowance - covered, left);
	const remaining = round2(left - toTake);
	return {
		remaining,
		...perDay({
			days,
			today,
			remaining,
			workingDaysLeft: summary.workingDaysLeft,
			daysOffToTake: allowance > 0 ? toTake / data.hoursPerDay : 0
		})
	};
}

/** A count of days and the hours they add up to. */
export interface DayTally {
	days: number;
	hours: number;
}

/**
 * What a year's days say that its totals do not, over the days gone by: the pace taken apart, as
 * `long`, `weekend` and `holiday` less `empty` and `short` is the year's pace, and how much rest there was.
 */
export interface DayHabits {
	/** Working days with nothing logged, and the hours they expected. */
	empty: DayTally;
	/** Working days logged under what they expected, and the hours they fell short. */
	short: DayTally;
	/** Working days logged over what they expected, and the hours over. */
	long: DayTally;
	/** Weekend days with hours, a holiday on a weekend among them, and their hours. */
	weekend: DayTally;
	/** Public holidays on weekdays with hours, and their hours. */
	holiday: DayTally;
	/** The longest run of days in a row with hours, and the earliest when runs tie. */
	streak?: { days: number; from: string; to: string };
	/** Weekends gone by, and those with hours on the Saturday or the Sunday. */
	weekends: { worked: number; total: number };
	/**
	 * The weekday with the lowest average hours, over working days gone by and counting those with
	 * nothing logged, and the earliest in the week when they tie. Missing until every weekday has
	 * had a working day, and when all five average the same to a tenth of an hour.
	 */
	lightest?: { weekday: number; average: number };
}

export function dayHabits({ summary, today }: { summary: YearSummary; today: string }): DayHabits {
	const empty = { days: 0, hours: 0 };
	const short = { days: 0, hours: 0 };
	const long = { days: 0, hours: 0 };
	const weekend = { days: 0, hours: 0 };
	const holiday = { days: 0, hours: 0 };
	const add = (tally: DayTally, hours: number) => {
		tally.days += 1;
		tally.hours = round2(tally.hours + hours);
	};
	let streak: DayHabits['streak'];
	let run: DayHabits['streak'];
	// Each weekend by its Saturday, and whether either day has hours.
	const weekends = new Map<string, boolean>();
	// Monday to Friday, at their `Date.getDay()` numbers.
	const weekdays = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, days: 0, hours: 0 }));

	for (const day of summary.months.flatMap((month) => month.days)) {
		if (day.date > today) break;
		if (day.kind !== 'work') {
			if (day.logged > 0) add(day.kind === 'weekend' ? weekend : holiday, day.logged);
		} else if (day.logged === 0) {
			if (day.expected > 0) add(empty, day.expected);
		} else if (day.logged < day.expected) {
			add(short, day.expected - day.logged);
		} else if (day.logged > day.expected) {
			add(long, day.logged - day.expected);
		}

		if (day.logged > 0) {
			run = run
				? { ...run, days: run.days + 1, to: day.date }
				: { days: 1, from: day.date, to: day.date };
			if (run.days > (streak?.days ?? 0)) streak = run;
		} else {
			run = undefined;
		}

		const weekday = parseIsoDate(day.date).getDay();
		if (day.kind === 'work') {
			weekdays[weekday - 1].days += 1;
			weekdays[weekday - 1].hours += day.logged;
		}
		if (weekday === 0 || weekday === 6) {
			const saturday = weekday === 6 ? day.date : addDays(day.date, -1);
			weekends.set(saturday, (weekends.get(saturday) ?? false) || day.logged > 0);
		}
	}

	let lightest: DayHabits['lightest'];
	if (weekdays.every((weekday) => weekday.days > 0)) {
		const tenth = (hours: number) => Math.round(hours * 10) / 10;
		const averages = weekdays.map(({ weekday, days, hours }) => ({
			weekday,
			average: hours / days
		}));
		const lowest = averages.reduce((a, b) => (b.average < a.average ? b : a));
		const highest = Math.max(...averages.map((weekday) => weekday.average));
		if (tenth(highest) > tenth(lowest.average)) {
			lightest = { weekday: lowest.weekday, average: tenth(lowest.average) };
		}
	}

	return {
		empty,
		short,
		long,
		weekend,
		holiday,
		streak,
		lightest,
		weekends: {
			worked: [...weekends.values()].filter(Boolean).length,
			total: weekends.size
		}
	};
}

/** What a year's hours under what was expected would have paid, and what those over did. */
export interface TimeOffCost {
	currency: string;
	/** The year's, before deductions: below zero when hours are short. */
	gross: number;
	/** Each month's after deductions, by "YYYY-MM": below zero when hours are short. */
	months: Record<string, number>;
}

/**
 * What a year's time off cost: the hours each month is under or over, at what an hour paid on
 * average that month, or that year in a month with nothing logged. Deductions come off at the share
 * they would take from the hours short on top of the year's pay, as yearly bands tax those at the
 * highest rate reached. `undefined` when pay cannot be added up, nothing was paid, or no hours are
 * expected of a day.
 */
export function timeOffCost({
	data,
	summary
}: {
	data: WorkLogData;
	summary: YearSummary;
}): TimeOffCost | undefined {
	const { earnings } = summary;
	if (!earnings || earnings.earned <= 0 || data.hoursPerDay <= 0) return undefined;
	const yearRate = earnings.earned / summary.logged;
	const months = summary.months.map((month) => {
		const pay = homeAmount({ data, amounts: month.amounts })?.amount ?? 0;
		const rate = month.logged > 0 ? pay / month.logged : yearRate;
		return { month: month.month, gross: month.pace * rate };
	});

	const deductions = deductionsIn({
		deductions: data.deductions,
		year: yearOf(months[0].month)
	});
	const net = (gross: number) => yearTakeHome({ gross, months: earnings.months, deductions }).net;
	// With no month short, a day's pay stands in, as the share is the same for the hours over.
	const missed =
		months.reduce((sum, { gross }) => sum + Math.max(0, -gross), 0) || data.hoursPerDay * yearRate;
	const kept = (net(earnings.projected + missed) - net(earnings.projected)) / missed;
	return {
		currency: earnings.currency,
		gross: round2(months.reduce((sum, { gross }) => sum + gross, 0)),
		months: Object.fromEntries(months.map(({ month, gross }) => [month, round2(gross * kept)]))
	};
}

/**
 * Your days off this year: the allowance, less the hours short of what you expected as days at
 * your hours a day, from the month you first logged. Hours over give days back. This month counts
 * only up to today. Public holidays, if you count them, come on top: all of the year's in the
 * total, and those from today on in what is left.
 */
export function daysOffBudget({
	data,
	year,
	today
}: {
	data: WorkLogData;
	year: number;
	today: string;
}):
	| {
			/** The allowance and the public holidays counted. */
			total: number;
			holidays: number;
			holidaysLeft: number;
			short: number;
			left: number;
			/** Hours short that the allowance covers, so the pace need not count them as behind. */
			coveredHours: number;
	  }
	| undefined {
	const allowance = data.allowance;
	if (!allowance) return undefined;
	const prefix = String(year);
	const holidays = allowance.holidays
		? [...observedHolidays(data).dates.keys()].filter((date) => date.startsWith(prefix))
		: [];
	const holidaysLeft = holidays.filter((date) => date >= today).length;
	const thisMonth = monthOf(today);
	const shortHours = hoursShort(
		countedMonths({ data, year })
			// Looking back at a past month, hours logged since would count as days off earned.
			.filter((month) => year !== yearOf(today) || month <= thisMonth)
			.map((month) => summarizeMonth({ data, month, today }))
	);
	const short = data.hoursPerDay > 0 ? Math.round((shortHours / data.hoursPerDay) * 10) / 10 : 0;
	return {
		total: allowance.days + holidays.length,
		holidays: holidays.length,
		holidaysLeft,
		short,
		left: Math.round((allowance.days - short + holidaysLeft) * 10) / 10,
		coveredHours: round2(Math.min(Math.max(shortHours, 0), allowanceHours(data)))
	};
}
