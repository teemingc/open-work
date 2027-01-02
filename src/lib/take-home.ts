/** What your deductions leave of your pay, for a month or a year. */

import { yearOf } from './calendar';
import {
	activeClients,
	converted,
	round2,
	type Band,
	type Deduction,
	type WorkLogData
} from './worklog';

/** An amount in your home currency: the exchange's, else the one currency you are paid in. */
export function homeAmount({
	data,
	amounts
}: {
	data: WorkLogData;
	amounts: Record<string, number>;
}): { amount: number; currency: string } | undefined {
	if (data.exchange) {
		const amount = converted({ data, amounts });
		return amount === undefined ? undefined : { amount, currency: data.exchange.to };
	}
	const currencies = Object.keys(amounts);
	const currency = currencies[0] ?? activeClients(data.clients)[0]?.currency;
	if (currencies.length > 1 || !currency) return undefined;
	return { amount: round2(amounts[currency] ?? 0), currency };
}

/** What a progressive scale takes from `income`: each band's rate on the part within it. */
export function bandsTax({ income, bands }: { income: number; bands: Band[] }): number {
	const sorted = [...bands].sort((a, b) => (a.upTo ?? Infinity) - (b.upTo ?? Infinity));
	let tax = 0;
	let floor = 0;
	for (const band of sorted) {
		const top = band.upTo ?? Infinity;
		if (income > floor) tax += ((Math.min(income, top) - floor) * band.rate) / 100;
		floor = top;
	}
	return round2(tax);
}

/** Your deductions in the order they are taken. */
export function orderedDeductions(deductions: Deduction[]): Deduction[] {
	return [...deductions].sort((a, b) => a.order - b.order);
}

/** A deduction's name for another year: "Income tax 2026" becomes "Income tax 2027". */
export function nameForYear({ name, year }: { name: string; year: number }): string {
	return name.replace(/\b20\d{2}\b/, String(year));
}

/** Whether a deduction takes over from another the year after it ends, like 2027's income tax from 2026's. */
export function carriesOn({ earlier, later }: { earlier: Deduction; later: Deduction }): boolean {
	const withoutYear = (name: string) => name.replace(/\s*\b20\d{2}\b/, '').trim();
	return (
		later.fromYear !== undefined &&
		later.fromYear - 1 === earlier.toYear &&
		later.fromYear <= (later.toYear ?? Infinity) &&
		withoutYear(later.name) === withoutYear(earlier.name)
	);
}

/** Your deductions in the order they are taken, each with the ones that carry it on in later years. */
export function deductionChains(deductions: Deduction[]): Deduction[][] {
	const ordered = orderedDeductions(deductions);
	const firsts = ordered.filter(
		(later) => !ordered.some((earlier) => carriesOn({ earlier, later }))
	);
	const taken = new Set<string>();
	const chains: Deduction[][] = [];
	// After the firsts come any left over: a second one for the same year as another.
	for (const first of [...firsts, ...ordered]) {
		const chain: Deduction[] = [];
		let next: Deduction | undefined = first;
		while (next && !taken.has(next.id)) {
			taken.add(next.id);
			chain.push(next);
			const earlier: Deduction = next;
			next = ordered.find((later) => !taken.has(later.id) && carriesOn({ earlier, later }));
		}
		if (chain.length > 0) chains.push(chain);
	}
	return chains;
}

/** Whether a deduction is taken in a year. */
export function coversYear({ fromYear, toYear }: Deduction, year: number): boolean {
	return year >= (fromYear ?? -Infinity) && year <= (toYear ?? Infinity);
}

/**
 * The years the last of a chain can be changed from: the one after it ends, or else this year and
 * the next, when a new year's rates are known.
 */
export function yearsToChangeFrom({
	last: { fromYear = -Infinity, toYear },
	thisYear
}: {
	last: Deduction;
	thisYear: number;
}): number[] {
	if (toYear !== undefined) return [toYear + 1];
	const years = [thisYear, thisYear + 1].filter((year) => year > fromYear);
	return years.length > 0 ? years : [fromYear + 1];
}

/** What each deduction takes from a gross pay, in order, and what is left. */
function deduct({
	gross,
	months,
	perYear,
	deductions
}: {
	gross: number;
	/** The months the pay is for, as a fixed amount is taken in each. */
	months: number;
	/** How many of this pay make the year that yearly bands are taken from. */
	perYear: number;
	deductions: Deduction[];
}): { lines: { deduction: Deduction; amount: number }[]; net: number } {
	let left = gross;
	const lines = orderedDeductions(deductions).map((deduction) => {
		const base = deduction.base === 'remaining' ? left : gross;
		const { bands = [] } = deduction;
		const raw =
			deduction.kind === 'percent'
				? (base * (deduction.rate ?? 0)) / 100
				: deduction.kind === 'fixed'
					? (deduction.amount ?? 0) * months
					: deduction.yearly
						? bandsTax({ income: base * perYear, bands }) / perYear
						: months > 0
							? bandsTax({ income: base / months, bands }) * months
							: 0;
		const amount = round2(Math.max(0, raw));
		left = round2(left - amount);
		return { deduction, amount };
	});
	return { lines, net: left };
}

/** What each deduction takes from a month's gross pay, in order, and what is left. */
export function takeHome({ gross, deductions }: { gross: number; deductions: Deduction[] }) {
	return deduct({ gross, months: 1, perYear: 12, deductions });
}

/**
 * The deductions that take something in a year: one not yet given a rate, amount or bands takes
 * nothing, nor does one outside its years.
 */
export function deductionsIn({
	deductions,
	year
}: {
	deductions: Deduction[];
	year: number;
}): Deduction[] {
	// Numbered by chain, so each year's is taken where the one it carries on was.
	const ordered = deductionChains(deductions)
		.flat()
		.map((deduction, order) => ({ ...deduction, order }));
	return ordered.filter(
		(deduction) =>
			coversYear(deduction, year) &&
			(deduction.kind === 'percent'
				? deduction.rate !== undefined
				: deduction.kind === 'fixed'
					? deduction.amount !== undefined
					: (deduction.bands?.length ?? 0) > 0)
	);
}

/**
 * What your deductions leave of a month's pay in your home currency, the take-home table's net:
 * the pay itself when there are none, and `undefined` when its currencies cannot be added up.
 */
export function monthNet({
	data,
	month,
	amounts
}: {
	data: WorkLogData;
	/** Like "2026-10". */
	month: string;
	amounts: Record<string, number>;
}): { amount: number; currency: string } | undefined {
	const gross = homeAmount({ data, amounts });
	return (
		gross && {
			amount: takeHome({
				gross: gross.amount,
				deductions: deductionsIn({ deductions: data.deductions, year: yearOf(month) })
			}).net,
			currency: gross.currency
		}
	);
}

/**
 * What each deduction takes from `months` months of gross pay, in order, and what is left. Unlike
 * a month at a time, yearly bands are applied to the whole gross, as tax is charged on the year.
 */
export function yearTakeHome({
	gross,
	months,
	deductions
}: {
	gross: number;
	months: number;
	deductions: Deduction[];
}) {
	return deduct({ gross, months, perYear: 1, deductions });
}
