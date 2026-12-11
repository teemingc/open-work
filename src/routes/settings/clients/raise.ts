/** What a raise for one client does to your pay and to its collective's runway. */
import { forecast, type Forecast, type Month } from '#lib/financials.js';
import { addDays } from '#lib/format.js';
import { entriesFor, totalHours, type WorkLogEntry } from '#lib/worklog.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const YEAR_DAYS = 365;
/** Whole weeks, so a pace scaled up from them counts weekends in their share. */
const FEWEST_DAYS = 28;

/** The months the collective's page averages over unless told otherwise, so the two agree. */
const BASIS = 6;

export interface YearlyHours {
	/** Hours a year at the pace logged. */
	hours: number;
	/** The hours logged that the pace comes from. */
	logged: number;
	/** The days they were logged over: a year, or fewer when the client's first entry is newer. */
	days: number;
}

/**
 * The hours a year you work for a client, from what you logged in the year up to `today`. Time
 * off in that year is in the figure, as are slow months. A client first logged less than a year
 * ago is scaled up from the days since. One with nothing logged in the year has no pace, and
 * neither has one first logged under four weeks ago: a first week of 40 h read as 2,920 h a year.
 */
export function yearlyHours({
	entries,
	clientId,
	today
}: {
	entries: WorkLogEntry[];
	clientId: string;
	today: string;
}): YearlyHours | undefined {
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
	const days = Math.round((Date.parse(today) - Date.parse(startDate)) / DAY_MS) + 1;
	if (days < FEWEST_DAYS) return undefined;
	return { hours: (logged * YEAR_DAYS) / days, logged, days };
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
 * month. Your pay at the rate now is already in the months the average is taken from.
 */
export function raiseRunway({
	months,
	now,
	start,
	monthly
}: {
	months: Month[];
	now: Date;
	/** What the collective has to spend today. */
	start: number;
	monthly: number;
}): RaiseRunway {
	const before = forecast({ months, basis: BASIS, now, start });
	const after = forecast({ months, basis: BASIS, now, start, net: before.avgNet - monthly });
	return {
		now: before,
		then: after,
		sooner:
			before.zeroDate && after.zeroDate
				? calendarMonth(before.zeroDate) - calendarMonth(after.zeroDate)
				: undefined
	};
}
