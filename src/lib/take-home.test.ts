import { describe, expect, it } from 'vitest';
import {
	bandsTax,
	deductionChains,
	deductionsIn,
	monthNet,
	takeHome,
	yearTakeHome
} from './take-home';
import { emptyWorkLog, type Deduction, type WorkLogData } from './worklog';

describe('take-home', () => {
	// A progressive scale like Malaysia's income tax, simplified.
	const bands = [
		{ upTo: 5000, rate: 0 },
		{ upTo: 20000, rate: 1 },
		{ upTo: 35000, rate: 3 },
		{ rate: 8 }
	];
	const deduction = (partial: Partial<Deduction> & Pick<Deduction, 'kind'>): Deduction => ({
		id: crypto.randomUUID(),
		name: partial.kind,
		base: 'gross',
		order: 0,
		...partial
	});

	it('taxes each band’s part of the income at its own rate', () => {
		expect(bandsTax({ income: 3000, bands })).toBe(0);
		expect(bandsTax({ income: 30000, bands })).toBe(450);
		expect(bandsTax({ income: 40000, bands })).toBe(1000);
	});

	it('takes each deduction in order, from gross or from what is left', () => {
		const { lines, net } = takeHome({
			gross: 10000,
			deductions: [
				deduction({ name: 'Tithe', kind: 'percent', rate: 10, order: 2 }),
				deduction({ name: 'Pension', kind: 'percent', rate: 11, order: 0 }),
				// A yearly scale on what the pension leaves: 8900 a month is 106800 a year.
				deduction({ name: 'Tax', kind: 'bands', bands, yearly: true, base: 'remaining', order: 1 })
			]
		});
		expect(lines.map(({ deduction, amount }) => [deduction.name, amount])).toEqual([
			['Pension', 1100],
			['Tax', 528.67],
			['Tithe', 1000]
		]);
		expect(net).toBe(7371.33);
	});

	it('taxes a year on its whole gross, and takes a monthly amount each month', () => {
		const { lines, net } = yearTakeHome({
			gross: 40000,
			months: 4,
			deductions: [
				deduction({ name: 'Tithe', kind: 'percent', rate: 10, order: 0 }),
				deduction({ name: 'Tax', kind: 'bands', bands, yearly: true, order: 1 }),
				deduction({ name: 'Fee', kind: 'fixed', amount: 100, order: 2 })
			]
		});
		expect(lines.map(({ deduction, amount }) => [deduction.name, amount])).toEqual([
			['Tithe', 4000],
			['Tax', 1000],
			['Fee', 400]
		]);
		expect(net).toBe(34600);
		// A monthly scale applies to the average month: 10000 a month takes 50, four times.
		expect(
			yearTakeHome({
				gross: 40000,
				months: 4,
				deductions: [deduction({ kind: 'bands', bands })]
			}).net
		).toBe(39800);
	});

	it('can leave less than nothing, but takes nothing from nothing', () => {
		expect(
			takeHome({ gross: 100, deductions: [deduction({ kind: 'fixed', amount: 150 })] }).net
		).toBe(-50);
		expect(takeHome({ gross: 0, deductions: [deduction({ kind: 'percent', rate: 10 })] }).net).toBe(
			0
		);
	});

	it('leaves a month’s pay what the deductions with a rate set do not take', () => {
		const data: WorkLogData = {
			...emptyWorkLog(),
			deductions: [
				deduction({ kind: 'percent', rate: 20 }),
				// Added in settings but not yet given an amount.
				deduction({ kind: 'fixed' })
			]
		};
		expect(monthNet({ data, month: '2026-10', amounts: { USD: 725 } })).toEqual({
			amount: 580,
			currency: 'USD'
		});
		expect(
			monthNet({ data: emptyWorkLog(), month: '2026-10', amounts: { USD: 725 } })?.amount
		).toBe(725);
		// Two currencies with no exchange rate cannot be added up, so nothing can be taken from them.
		expect(monthNet({ data, month: '2026-10', amounts: { USD: 725, EUR: 100 } })).toBeUndefined();
	});

	it('takes each year’s own income tax, as Malaysia’s bands change from 2026 to 2027', () => {
		const data: WorkLogData = {
			...emptyWorkLog(),
			deductions: [
				deduction({ kind: 'percent', rate: 19, toYear: 2026 }),
				deduction({ kind: 'percent', rate: 18, fromYear: 2027, toYear: 2027 }),
				deduction({ kind: 'fixed', amount: 10 })
			]
		};
		const net = (month: string) => monthNet({ data, month, amounts: { USD: 1000 } })?.amount;
		expect(['2026-12', '2027-01', '2027-12', '2028-01'].map(net)).toEqual([800, 810, 810, 990]);
	});

	it('takes a new year’s tax where the year before’s was, however late it was added', () => {
		const deductions = [
			deduction({ id: 'a', name: 'Income tax', kind: 'percent', rate: 19, toYear: 2026, order: 0 }),
			deduction({ id: 'b', name: 'EPF', kind: 'percent', rate: 11, base: 'remaining', order: 1 }),
			deduction({
				id: 'c',
				name: 'Income tax 2027',
				kind: 'percent',
				rate: 18,
				fromYear: 2027,
				order: 2
			})
		];
		expect(deductionChains(deductions).map((chain) => chain.map(({ id }) => id))).toEqual([
			['a', 'c'],
			['b']
		]);
		const { lines } = takeHome({
			gross: 1000,
			deductions: deductionsIn({ deductions, year: 2027 })
		});
		expect(lines.map(({ amount }) => amount)).toEqual([180, 90.2]);
		// A second one for 2027 is taken too, so it has a place of its own rather than none.
		const twice = [...deductions, { ...deductions[2], id: 'd', order: 3 }];
		expect(deductionChains(twice).map((chain) => chain.map(({ id }) => id))).toEqual([
			['a', 'c'],
			['b'],
			['d']
		]);
	});
});
