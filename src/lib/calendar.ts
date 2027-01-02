/** Days and months: dates, weekends and holidays, and what a month's logged hours add up to. */

import { addDays, parseIsoDate, toIsoDate } from './format';
import {
	earnings,
	entryHours,
	round2,
	type Client,
	type DayOff,
	type WorkLogData
} from './worklog';

/** "2026-10" → every date in October 2026. */
export function monthDates(month: string): string[] {
	const [year, monthIndex] = month.split('-').map(Number);
	const days = new Date(year, monthIndex, 0).getDate();
	return Array.from({ length: days }, (_, i) => toIsoDate(new Date(year, monthIndex - 1, i + 1)));
}

export function monthOf(date: string): string {
	return date.slice(0, 7);
}

/** The year of a month like "2026-10". */
export function yearOf(month: string): number {
	return Number(month.slice(0, 4));
}

export function addMonths(month: string, count: number): string {
	const [year, monthIndex] = month.split('-').map(Number);
	return toIsoDate(new Date(year, monthIndex - 1 + count, 1)).slice(0, 7);
}

export function isWeekday(date: string): boolean {
	const day = parseIsoDate(date).getDay();
	return day !== 0 && day !== 6;
}

export type DayKind = 'work' | 'weekend' | 'holiday';

export interface DaySummary {
	date: string;
	kind: DayKind;
	/** The holiday's name. */
	name?: string;
	expected: number;
	logged: number;
	/** Hours per client id. */
	byClient: Record<string, number>;
	cumulativeExpected: number;
	cumulativeLogged: number;
}

export interface ClientTotal {
	client: Client;
	hours: number;
	amount: number;
	/** Earned per hour: the one rate used, or the average when entries used several. */
	rate: number;
	mixedRates: boolean;
	/** The client's share of the month's expected hours, when it has one. */
	target?: number;
}

export interface MonthSummary {
	month: string;
	days: DaySummary[];
	weekdays: number;
	holidays: number;
	workingDays: number;
	expected: number;
	logged: number;
	/** Expected by the end of `today`, or the whole month once it is over. */
	expectedSoFar: number;
	/** Logged minus expected so far: positive when ahead. */
	pace: number;
	/** Working days left, counting today. */
	workingDaysLeft: number;
	/** Hours still to log this month. */
	remaining: number;
	/** Hours a working day to finish the month on target. */
	neededPerDay: number;
	clients: ClientTotal[];
	/** Earnings per currency. */
	amounts: Record<string, number>;
}

export function summarizeMonth({
	data,
	month,
	today
}: {
	data: WorkLogData;
	month: string;
	today: string;
}): MonthSummary {
	const holidays = observedHolidays(data).dates;
	const entries = data.entries.filter((entry) => monthOf(entry.date) === month);

	let cumulativeExpected = 0;
	let cumulativeLogged = 0;
	const days = monthDates(month).map((date): DaySummary => {
		const kind: DayKind = !isWeekday(date) ? 'weekend' : holidays.has(date) ? 'holiday' : 'work';
		const byClient: Record<string, number> = {};
		for (const entry of entries) {
			if (entry.date !== date) continue;
			byClient[entry.clientId] = (byClient[entry.clientId] ?? 0) + entryHours(entry);
		}
		const hours = Object.values(byClient).reduce((sum, hours) => sum + hours, 0);
		// Rounded only to show, as three entries of 20 minutes are an hour, not 0.99.
		for (const id of Object.keys(byClient)) byClient[id] = round2(byClient[id]);
		const expected = kind === 'work' ? data.hoursPerDay : 0;
		cumulativeExpected += expected;
		cumulativeLogged += hours;
		return {
			date,
			kind,
			name: holidays.get(date),
			expected,
			logged: round2(hours),
			byClient,
			cumulativeExpected: round2(cumulativeExpected),
			cumulativeLogged: round2(cumulativeLogged)
		};
	});

	const weekdays = days.filter((day) => day.kind !== 'weekend').length;
	const workingDays = days.filter((day) => day.kind === 'work').length;
	const expected = round2(workingDays * data.hoursPerDay);
	const logged = days.at(-1)?.cumulativeLogged ?? 0;
	const past = days.filter((day) => day.date <= today);
	const expectedSoFar = past.at(-1)?.cumulativeExpected ?? 0;
	const workingDaysLeft = days.filter((day) => day.kind === 'work' && day.date >= today).length;
	const remaining = Math.max(0, round2(expected - logged));

	const monthEnd = days.at(-1)?.date ?? today;
	const clients = data.clients
		.map((client): ClientTotal => {
			const own = entries.filter((entry) => entry.clientId === client.id);
			const target =
				client.targetShare === undefined || client.archived
					? undefined
					: round2((expected * client.targetShare) / 100);
			return { client, ...earnings({ client, entries: own, date: monthEnd }), target };
		})
		.filter((total) => total.hours > 0 || total.target !== undefined);
	const amounts: Record<string, number> = {};
	for (const { client, amount } of clients) {
		amounts[client.currency] = round2((amounts[client.currency] ?? 0) + amount);
	}

	return {
		month,
		days,
		weekdays,
		holidays: days.filter((day) => day.kind === 'holiday').length,
		workingDays,
		expected,
		logged,
		expectedSoFar,
		pace: round2(logged - expectedSoFar),
		workingDaysLeft,
		remaining,
		neededPerDay: workingDaysLeft > 0 ? round2(remaining / workingDaysLeft) : remaining,
		clients,
		amounts
	};
}

const DMY = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/;

function readDate(text: string): string | undefined {
	const value = text.trim();
	const dmy = DMY.exec(value);
	const iso = dmy ? `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}` : value;
	// 31/04 reads as 1 May, so only a date that comes back the same exists.
	return /^\d{4}-\d{2}-\d{2}$/.test(iso) && toIsoDate(parseIsoDate(iso)) === iso ? iso : undefined;
}

function splitRow(line: string): string[] {
	const separator = line.includes('\t') ? '\t' : ',';
	const cells: string[] = [];
	let cell = '';
	let quoted = false;
	for (const char of line) {
		if (char === '"') quoted = !quoted;
		else if (char === separator && !quoted) {
			cells.push(cell);
			cell = '';
		} else cell += char;
	}
	cells.push(cell);
	return cells.map((value) => value.trim());
}

/**
 * Days off from CSV or rows pasted from a spreadsheet: a date (YYYY-MM-DD or DD/MM/YYYY) and a
 * name, in either order. A header row and blank lines are skipped.
 */
export function parseDaysOff(text: string): { days: DayOff[]; skipped: string[] } {
	const days: DayOff[] = [];
	const skipped: string[] = [];
	for (const line of text.split(/\r?\n/)) {
		if (!line.trim()) continue;
		const cells = splitRow(line);
		const dateIndex = cells.findIndex((cell) => readDate(cell));
		if (dateIndex === -1) {
			skipped.push(line);
			continue;
		}
		const name = cells.filter((_, index) => index !== dateIndex).find(Boolean) ?? '';
		days.push({ date: readDate(cells[dateIndex])!, name });
	}
	return { days, skipped };
}

/**
 * Public holidays by the date they are taken off. With `replaceHolidays`, one on a weekend also
 * gives a weekday that is not already a holiday: the one before for a Saturday, as most employers in
 * Malaysia give the Friday, and the one after for a Sunday. `replacedOn` maps each such holiday to
 * that weekday.
 */
export function observedHolidays(data: Pick<WorkLogData, 'holidays' | 'replaceHolidays'>): {
	dates: Map<string, string>;
	replacedOn: Map<string, string>;
} {
	const sorted = [...data.holidays].sort((a, b) => a.date.localeCompare(b.date));
	const dates = new Map(
		sorted.filter((day) => isWeekday(day.date)).map((day) => [day.date, day.name])
	);
	const replacedOn = new Map<string, string>();
	if (!data.replaceHolidays) return { dates, replacedOn };
	for (const day of sorted) {
		if (isWeekday(day.date)) continue;
		const step = parseIsoDate(day.date).getDay() === 6 ? -1 : 1;
		let next = addDays(day.date, step);
		while (!isWeekday(next) || dates.has(next)) next = addDays(next, step);
		dates.set(next, day.name ? `${day.name} (replacement)` : 'Replacement holiday');
		replacedOn.set(day.date, next);
	}
	return { dates, replacedOn };
}

/** Add days off, replacing any on the same date, kept in date order. */
export function mergeDaysOff({ list, days }: { list: DayOff[]; days: DayOff[] }): number {
	let added = 0;
	for (const day of days) {
		const existing = list.findIndex((other) => other.date === day.date);
		if (existing !== -1) {
			list[existing] = day;
			continue;
		}
		const index = list.findIndex((other) => other.date > day.date);
		list.splice(index === -1 ? list.length : index, 0, day);
		added++;
	}
	return added;
}
