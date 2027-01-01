/** Pure helpers for dates, invoice text and the work log. No browser or storage access. */

import type { InvoiceFrequency } from './worklog';

const MONTHS = [
	'January',
	'February',
	'March',
	'April',
	'May',
	'June',
	'July',
	'August',
	'September',
	'October',
	'November',
	'December'
] as const;

const pad = (n: number) => String(n).padStart(2, '0');

/** Parse a YYYY-MM-DD string as a local date (no timezone shift). */
export function parseIsoDate(iso: string): Date {
	const [year, month, day] = iso.split('-').map(Number);
	return new Date(year, month - 1, day);
}

/** Format a local date as YYYY-MM-DD. */
export function toIsoDate(date: Date): string {
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** YYYY-MM-DD → DD/MM/YYYY */
export function formatDMY(iso: string): string {
	const [year, month, day] = iso.split('-');
	return `${day}/${month}/${year}`;
}

export function ordinal(day: number): string {
	const rem100 = day % 100;
	if (rem100 >= 11 && rem100 <= 13) return `${day}th`;
	switch (day % 10) {
		case 1:
			return `${day}st`;
		case 2:
			return `${day}nd`;
		case 3:
			return `${day}rd`;
		default:
			return `${day}th`;
	}
}

/** YYYY-MM-DD → "1st October 2026" */
export function formatLongDate(iso: string): string {
	const date = parseIsoDate(iso);
	return `${ordinal(date.getDate())} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

export function addDays(iso: string, days: number): string {
	const date = parseIsoDate(iso);
	date.setDate(date.getDate() + days);
	return toIsoDate(date);
}

/** Monthly invoices run to the end of the month; twice-monthly ones 1st–15th and 16th–end. */
export function endOfPeriod(
	startIso: string,
	frequency: InvoiceFrequency = 'twice-monthly'
): string {
	const start = parseIsoDate(startIso);
	if (frequency === 'twice-monthly' && start.getDate() <= 15) {
		return toIsoDate(new Date(start.getFullYear(), start.getMonth(), 15));
	}
	return toIsoDate(new Date(start.getFullYear(), start.getMonth() + 1, 0));
}

/**
 * The period to invoice next: the day after the last invoice ended, or, with no
 * invoices yet, the most recent month or half-month that has finished.
 */
export function nextPeriod({
	lastEnd,
	today = new Date(),
	frequency = 'twice-monthly'
}: {
	lastEnd?: string;
	today?: Date;
	frequency?: InvoiceFrequency;
}): {
	startDate: string;
	endDate: string;
} {
	if (lastEnd) {
		const startDate = addDays(lastEnd, 1);
		return { startDate, endDate: endOfPeriod(startDate, frequency) };
	}
	if (frequency === 'monthly' || today.getDate() < 16) {
		const startDate = toIsoDate(
			new Date(today.getFullYear(), today.getMonth() - 1, frequency === 'monthly' ? 1 : 16)
		);
		return { startDate, endDate: endOfPeriod(startDate, frequency) };
	}
	const startDate = toIsoDate(new Date(today.getFullYear(), today.getMonth(), 1));
	return { startDate, endDate: endOfPeriod(startDate, frequency) };
}

/** "22:30" → "10:30 PM", on a 12-hour clock as the work log is entered. */
export function formatTime(time: string): string {
	const [hour, minute] = time.split(':').map(Number);
	return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
}

/** "1:00 – 2:00 PM", keeping both halves of the day only when the range crosses noon or midnight. */
export function formatTimeRange(start: string, end: string): string {
	const [from, to] = [formatTime(start), formatTime(end)];
	return from.slice(-2) === to.slice(-2) ? `${from.slice(0, -3)} – ${to}` : `${from} – ${to}`;
}

export function formatMoney(amount: number, currency: string): string {
	try {
		return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount);
	} catch {
		return `${amount.toFixed(2)} ${currency}`;
	}
}

/** An amount without its currency, for a table that names the currency once. */
export function formatAmount(amount: number, currency: string): string {
	try {
		return new Intl.NumberFormat('en-US', { style: 'currency', currency })
			.formatToParts(amount)
			.filter((part) => part.type !== 'currency' && part.type !== 'literal')
			.map((part) => (part.type === 'minusSign' ? '−' : part.value))
			.join('');
	} catch {
		return amount.toFixed(2);
	}
}

export function formatHours(hours: number): string {
	return Number.isInteger(hours) ? String(hours) : hours.toFixed(1).replace(/\.0$/, '');
}

export function totalCents({ hours, rate }: { hours: number; rate: number }): number {
	return Math.round(hours * rate * 100);
}

export function invoiceTitle({
	startDate,
	endDate
}: {
	startDate: string;
	endDate: string;
}): string {
	return `Maintenance and Development (${formatDMY(startDate)}-${formatDMY(endDate)})`;
}

const TITLE_PERIOD = /(\d{2})\/(\d{2})\/(\d{4})\s*[-–]\s*(\d{2})\/(\d{2})\/(\d{4})/;

/** The period an expense covers, read back from a title made by `invoiceTitle`. */
export function periodFromTitle(title: string): { startDate: string; endDate: string } | undefined {
	const match = TITLE_PERIOD.exec(title);
	if (!match) return undefined;
	const [, d1, m1, y1, d2, m2, y2] = match;
	return { startDate: `${y1}-${m1}-${d1}`, endDate: `${y2}-${m2}-${d2}` };
}

/** Hours and minutes, or `undefined` for hours typed with a decimal that is no whole minute. */
function wholeMinutes(hours: number): { hours: number; minutes: number } | undefined {
	const minutes = Math.round(hours * 60);
	if (Math.abs(hours * 60 - minutes) > 1e-6) return undefined;
	return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}

/** The exact time, like "7 h 20 min", for a bill. Elsewhere `formatHours` rounds it. */
export function formatDuration(hours: number): string {
	const time = wholeMinutes(hours);
	if (!time) return `${hours} h`;
	if (time.minutes === 0) return `${time.hours} h`;
	return time.hours === 0 ? `${time.minutes} min` : `${time.hours} h ${time.minutes} min`;
}

/** The exact time in words, like "7 hours and 20 minutes". */
function spellDuration(hours: number): string {
	const time = wholeMinutes(hours);
	if (!time) return `${hours} hours`;
	const count = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
	if (time.minutes === 0) return count(time.hours, 'hour');
	const minutes = count(time.minutes, 'minute');
	return time.hours === 0 ? minutes : `${count(time.hours, 'hour')} and ${minutes}`;
}

export function lineItemDescription({
	lines: [first = { hours: 0, rate: 0 }, ...others],
	currency,
	startDate,
	endDate
}: {
	/** The exact hours at each rate. */
	lines: { hours: number; rate: number }[];
	currency: string;
	startDate: string;
	endDate: string;
}): string {
	return [
		`${spellDuration(first.hours)} of work from ${formatLongDate(startDate)} to ${formatLongDate(endDate)} at a rate of ${first.rate} ${currency} per hour`,
		...others.map(
			({ hours, rate }) => `and ${spellDuration(hours)} at a rate of ${rate} ${currency} per hour`
		)
	].join(', ');
}

/* ---------------------------------- Work log ---------------------------------- */

function escapeHtml(text: string): string {
	return text
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');
}

/** Open Collective stores notes as HTML. */
export function workLogToHtml(text: string): string {
	return text
		.split('\n')
		.map((line) => escapeHtml(line.trimEnd()))
		.join('<br>')
		.trim();
}

/** Split a "a | b | c" line into cells for display. */
export function splitWorkLogLine(line: string): string[] {
	return line.split('|').map((cell) => cell.trim());
}
