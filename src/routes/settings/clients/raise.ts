/** What a raise for one client does to your pay and to its collective's runway. */
import { DAYS_PER_MONTH, forecast, type Forecast, type Month } from '#lib/financials.js';
import { addDays } from '#lib/format.js';
import { isWeekday, observedHolidays } from '#lib/calendar.js';
import { deductionsIn, homeAmount, yearTakeHome } from '#lib/take-home.js';
import { entriesFor, rateOn, totalHours, type Client, type WorkLogData } from '#lib/worklog.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const YEAR_DAYS = 365;
/** Whole weeks, so a pace scaled up from them counts weekends in their share. */
const FEWEST_DAYS = 28;

/** The months the collective's page averages over unless told otherwise, so the two agree. */
const BASIS = 6;

export interface YearlyHours {
	/** Hours a year at the pace logged, less the days off of a year. */
	hours: number;
	/** The hours logged that the pace comes from. */
	logged: number;
	/** The days they were logged over: a year, or fewer when the client's first entry is newer. */
	days: number;
}

/** Every date from one to another, both included. */
function datesBetween(from: string, to: string): string[] {
	const dates: string[] = [];
	for (let date = from; date <= to; date = addDays(date, 1)) dates.push(date);
	return dates;
}

/**
 * The hours a year you work for a client: what you logged in the year up to `today` for each day
 * you were not off, over a year's working days less its public holidays and your days off
 * allowance. A client with nothing logged in the year has no pace, and neither has one first
 * logged under four weeks ago: a first week of 40 h read as 2,920 h a year.
 */
export function yearlyHours({
	data,
	clientId,
	today
}: {
	data: WorkLogData;
	clientId: string;
	today: string;
}): YearlyHours | undefined {
	const { entries, hoursPerDay } = data;
	const yearAgo = addDays(today, 1 - YEAR_DAYS);
	const first = entries
		.filter((entry) => entry.clientId === clientId && entry.date <= today)
		.reduce<string | undefined>(
			(earliest, entry) => (!earliest || entry.date < earliest ? entry.date : earliest),
			undefined
		);
	if (!first) return undefined;
	const startDate = first > yearAgo ? first : yearAgo;
	const logged = totalHours(entriesFor({ entries, clientId, startDate, endDate: today }));
	if (logged <= 0) return undefined;
	const dates = datesBetween(startDate, today);
	const days = dates.length;
	if (days < FEWEST_DAYS) return undefined;

	const holidays = observedHolidays(data).dates;
	const isWorkingDay = (date: string) => isWeekday(date) && !holidays.has(date);
	const allowance = data.allowance?.days ?? 0;

	// Work for any client, as a day off is one from all of them.
	const all = entriesFor({ entries, startDate, endDate: today });
	const daysWorked = new Set(all.map((entry) => entry.date)).size;
	const workingDays = dates.filter(isWorkingDay).length;
	// Days off are not recorded, so they are the working days without work, up to the allowance. No
	// more than the hours short either, or a three-day week would read as leave.
	const daysShort = hoursPerDay > 0 ? workingDays - totalHours(all) / hoursPerDay : 0;
	const daysOff = Math.max(0, Math.min(allowance, workingDays - daysWorked, daysShort));

	// Holidays may be entered for only the year gone by or the one ahead, so the fuller one counts.
	const pastYear = datesBetween(yearAgo, today);
	const holidaysIn = (from: string, to: string) =>
		[...holidays.keys()].filter((date) => date >= from && date <= to).length;
	const yearHolidays = Math.max(
		holidaysIn(yearAgo, today),
		holidaysIn(addDays(today, 1), addDays(today, YEAR_DAYS))
	);
	const yearDays = pastYear.filter(isWeekday).length - yearHolidays - allowance;

	return {
		hours: (logged / (workingDays - daysOff)) * Math.max(0, yearDays),
		logged,
		days
	};
}

export interface RaisePay {
	/** More an hour, negative for a cut. */
	increase: number;
	/** The increase as a fraction of the rate now, or undefined when that rate is nothing. */
	change: number | undefined;
	yearNow: number;
	yearThen: number;
	/** What the client pays more each month, averaged over the year. */
	monthly: number;
}

export function raisePay({
	rate,
	newRate,
	hours
}: {
	rate: number;
	newRate: number;
	/** Hours a year. */
	hours: number;
}): RaisePay {
	const yearNow = rate * hours;
	const yearThen = newRate * hours;
	return {
		increase: newRate - rate,
		change: rate > 0 ? newRate / rate - 1 : undefined,
		yearNow,
		yearThen,
		monthly: (yearThen - yearNow) / 12
	};
}

export interface RaiseTakeHome {
	/** Your home currency, which deductions are in. */
	currency: string;
	/** A year's pay from every client, what each deduction takes from it, and what is left. */
	now: TakeHome;
	then: TakeHome;
}
type TakeHome = { gross: number } & ReturnType<typeof yearTakeHome>;

/**
 * What you keep of a year's pay at the rate now and the new one. Every client's pay is in it, as
 * tax is charged on all of it: a raise on top of other work is taxed at the highest band reached.
 * Nothing when a client's pay has no exchange rate to your currency.
 */
export function raiseTakeHome({
	data,
	paces,
	clientId,
	newRate,
	today,
	year
}: {
	data: WorkLogData;
	/** Every client you work for and the hours a year each takes. */
	paces: { client: Client; hours: number }[];
	clientId: string;
	newRate: number;
	today: string;
	/** The year the new rate starts, whose deductions are taken. */
	year: number;
}): RaiseTakeHome | undefined {
	const deductions = deductionsIn({ deductions: data.deductions, year });
	const payAt = (rateOf: (client: Client) => number) => {
		const amounts: Record<string, number> = {};
		for (const { client, hours } of paces) {
			if (hours <= 0) continue;
			amounts[client.currency] = (amounts[client.currency] ?? 0) + rateOf(client) * hours;
		}
		const home = homeAmount({ data, amounts });
		if (!home) return undefined;
		const gross = home.amount;
		return {
			currency: home.currency,
			pay: { gross, ...yearTakeHome({ gross, months: 12, deductions }) }
		};
	};
	const now = payAt((client) => rateOn(client, today));
	const then = payAt((client) => (client.id === clientId ? newRate : rateOn(client, today)));
	return now && then && { currency: now.currency, now: now.pay, then: then.pay };
}

/** A date's month, counted from year 0 in UTC, as the dates are shown. */
const calendarMonth = (date: Date) => date.getUTCFullYear() * 12 + date.getUTCMonth();

export interface RaiseRunway {
	now: Forecast;
	then: Forecast;
	/**
	 * Months earlier the collective's last funded month is, when it has one either way: the
	 * months between the two as they are shown, so the change never disagrees with the dates.
	 */
	sooner: number | undefined;
}

/**
 * The collective's forecast as its page works it out, and the same with `monthly` more spent each
 * month from the day the new rate starts. Your pay at the rate now is already in the months the
 * average is taken from.
 */
export function raiseRunway({
	months,
	now,
	start,
	monthly,
	from = now
}: {
	months: Month[];
	now: Date;
	/** What the collective has to spend today. */
	start: number;
	monthly: number;
	/** When the new rate starts, which is now for one that already has. */
	from?: Date;
}): RaiseRunway {
	const before = forecast({ months, basis: BASIS, now, start });
	let after = before;
	// Money gone before the new rate starts is gone on the same day either way.
	if (!before.zeroDate || before.zeroDate > from) {
		const starts = from > now ? from : now;
		const days = (starts.getTime() - now.getTime()) / DAY_MS;
		after = forecast({
			months,
			basis: BASIS,
			now: starts,
			start: start + (before.avgNet / DAYS_PER_MONTH) * days,
			net: before.avgNet - monthly
		});
		after.points.unshift(...before.points.filter((point) => point.date < starts));
	}
	return {
		now: before,
		then: after,
		sooner:
			before.zeroDate && after.zeroDate
				? calendarMonth(before.zeroDate) - calendarMonth(after.zeroDate)
				: undefined
	};
}
