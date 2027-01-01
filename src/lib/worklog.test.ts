import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import {
	activeClients,
	bandsTax,
	daysOffBudget,
	deductionChains,
	deductionsIn,
	monthNet,
	monthlyAverage,
	isWeekday,
	monthDates,
	monthPace,
	monthProjection,
	takeHome,
	yearTakeHome,
	yearPace,
	type Deduction,
	addMonths,
	dropDays,
	clientChoices,
	converted,
	describeRef,
	emptyWorkLog,
	entriesFor,
	entryHours,
	latestEnd,
	entryRate,
	insertionIndex,
	daySpans,
	neighbourSpans,
	dragSpan,
	nudgeEnd,
	inDayOrder,
	overlapping,
	startsPastMidnight,
	availableCredit,
	billedLines,
	invoiceEmailHref,
	invoiceTotals,
	invoiceFileName,
	invoiceFrequency,
	invoiceLogLines,
	periodLabel,
	lastInvoicedEnd,
	linesToBill,
	suggestedInvoiceNumber,
	mergeDaysOff,
	observedHolidays,
	parseDaysOff,
	parseRef,
	rateOn,
	refUrl,
	groupByRepository,
	summarizeMonth,
	dayHabits,
	summarizeYear,
	timeOffCost,
	taskNames,
	totalHours,
	WORK_LOG_HEADER,
	WorkLogSchema,
	unloggedItems,
	withCurrentRate,
	withRates,
	workLogText,
	emptyInvoicing,
	invoicingNotes,
	type Client,
	type DayOff,
	type Invoice,
	type WorkLogData,
	type WorkLogEntry,
	type WorkRef
} from './worklog';

const organization = 'sveltejs';

describe('parseRef', () => {
	it('reads owner/repo/pull/number as a pull request', () => {
		const ref = parseRef({ input: 'sveltejs/kit/pull/17363', organization });
		expect(ref).toEqual({ kind: 'pr', owner: 'sveltejs', repo: 'kit', number: 17363 });
		expect(describeRef(ref!)).toBe('Pull request #17363 in sveltejs/kit');
	});

	it('uses your organization when the owner is left out', () => {
		expect(parseRef({ input: 'kit/issues/15011', organization })).toEqual({
			kind: 'issue',
			owner: 'sveltejs',
			repo: 'kit',
			number: 15011
		});
	});

	it('accepts full GitHub URLs, with or without a trailing anchor', () => {
		expect(
			parseRef({ input: 'https://github.com/vitejs/vite/pull/22379#issuecomment-1', organization })
		).toEqual({ kind: 'pr', owner: 'vitejs', repo: 'vite', number: 22379 });
	});

	it('reads security advisories', () => {
		const ref = parseRef({
			input: 'sveltejs/kit/security/advisories/ghsa-rcwv-4xq7-qj3m',
			organization
		});
		expect(ref).toEqual({
			kind: 'advisory',
			owner: 'sveltejs',
			repo: 'kit',
			id: 'GHSA-RCWV-4XQ7-QJ3M'
		});
		expect(refUrl(ref!)).toBe(
			'https://github.com/sveltejs/kit/security/advisories/GHSA-RCWV-4XQ7-QJ3M'
		);
	});

	it('treats anything else as a task', () => {
		expect(parseRef({ input: ' Thu full-time maintainers meeting ', organization })).toEqual({
			kind: 'task',
			text: 'Thu full-time maintainers meeting'
		});
		// Without an organization, a path missing its owner cannot point at GitHub.
		expect(parseRef({ input: 'kit/pull/1' })).toEqual({ kind: 'task', text: 'kit/pull/1' });
	});

	it('rejects GitHub paths it cannot use, and empty input', () => {
		expect(parseRef({ input: 'kit/pull/abc', organization })).toBeUndefined();
		expect(parseRef({ input: '   ', organization })).toBeUndefined();
	});
});

describe('groupByRepository', () => {
	it('names a repository once, and keeps tasks apart', () => {
		const pr = (repo: string, number: number): WorkRef => ({
			kind: 'pr',
			owner: 'sveltejs',
			repo,
			number
		});
		const task: WorkRef = { kind: 'task', text: 'Maintainers meeting' };
		const groups = groupByRepository([pr('kit', 1), pr('svelte', 2), task, pr('Kit', 3)]);
		expect(groups.map((group) => group.refs)).toEqual([
			[pr('kit', 1), pr('Kit', 3)],
			[pr('svelte', 2)],
			[task]
		]);
	});
});

describe('hours', () => {
	it('counts the time between start and end, past midnight too', () => {
		expect(entryHours({ start: '13:30', end: '14:00' })).toBe(0.5);
		expect(entryHours({ start: '22:00', end: '05:00' })).toBe(7);
		expect(entryHours({ hours: 1.5 })).toBe(1.5);
		expect(entryHours({ start: '10:00', end: '11:00', hours: 5 })).toBe(1);
		expect(entryHours({})).toBe(0);
	});

	it('finds the latest end on a day', () => {
		const entries = [
			{ date: '2026-11-04', start: '09:00', end: '12:30' },
			{ date: '2026-11-04', start: '13:00', end: '15:00' },
			{ date: '2026-11-04', hours: 2 },
			{ date: '2026-11-04', start: '23:00', end: '01:00' },
			{ date: '2026-11-05', start: '16:00', end: '18:00' }
		];
		expect(latestEnd({ entries, date: '2026-11-04' })).toBe('15:00');
		expect(latestEnd({ entries, date: '2026-11-03' })).toBeUndefined();
	});

	it('adds up blocks', () => {
		expect(
			totalHours([{ start: '14:30', end: '17:30' }, {}, { start: '21:30', end: '22:00' }])
		).toBe(3.5);
	});
});

const pr = (number: number, owner = 'sveltejs'): WorkRef => ({
	kind: 'pr',
	owner,
	repo: 'kit',
	number
});

const svelte: Client = {
	id: 'svelte',
	name: 'svelte',
	rate: 40,
	currency: 'USD',
	openCollective: true
};
const zenos: Client = {
	id: 'zenos',
	name: 'zenos',
	rate: 42,
	currency: 'USD',
	openCollective: false
};

function entry(partial: Partial<WorkLogEntry> & Pick<WorkLogEntry, 'date'>): WorkLogEntry {
	return { id: crypto.randomUUID(), clientId: 'svelte', items: [], ...partial };
}

describe('notes', () => {
	it('lists each item once a day, dropping the owner inside your organization', () => {
		const entries = [
			entry({
				date: '2026-10-01',
				start: '22:00',
				end: '05:00',
				items: [pr(17292), pr(3, 'vitejs')]
			}),
			entry({ date: '2026-10-01', items: [pr(17292), { kind: 'task', text: 'Thu meeting' }] })
		];
		expect(workLogText({ entries, organization }).split('\n')).toEqual([
			WORK_LOG_HEADER,
			'01/10/2026 | kit PR #17292',
			'01/10/2026 | vitejs/kit PR #3',
			'01/10/2026 | Thu meeting'
		]);
		expect(workLogText({ entries: [], organization })).toBe('');
	});

	it('picks a client and period', () => {
		const entries = [
			entry({ date: '2026-10-15' }),
			entry({ date: '2026-10-16' }),
			entry({ date: '2026-10-02', clientId: 'zenos' })
		];
		expect(
			entriesFor({ entries, clientId: 'svelte', startDate: '2026-10-01', endDate: '2026-10-15' })
		).toEqual([entries[0]]);
	});

	it('suggests each logged task once, the most recent first', () => {
		const task = (text: string): WorkRef => ({ kind: 'task', text });
		const entries = [
			entry({ date: '2026-10-05', items: [task('Mon full-time maintainers meeting'), pr(1)] }),
			entry({ date: '2026-10-07', items: [task('Triage')] }),
			entry({ date: '2026-10-12', items: [task('Mon full-time maintainers meeting')] })
		];
		expect(taskNames({ entries, hiddenTasks: [] })).toEqual([
			'Mon full-time maintainers meeting',
			'Triage'
		]);
	});

	it('leaves hidden task names out of the suggestions', () => {
		const entries = [
			entry({
				date: '2026-10-01',
				items: [
					{ kind: 'task', text: 'Triage' },
					{ kind: 'task', text: 'Standup' }
				]
			})
		];
		const hiddenTasks = [
			{ text: 'Triage', hidden: true },
			{ text: 'Standup', hidden: false }
		];
		expect(taskNames({ entries, hiddenTasks })).toEqual(['Standup']);
	});

	it('skips found items already logged that day', () => {
		const entries = [entry({ date: '2026-10-01', items: [pr(1)] })];
		const found = [
			{ date: '2026-10-01', ref: pr(1) },
			{ date: '2026-10-02', ref: pr(1) },
			{ date: '2026-10-02', ref: pr(1) }
		];
		expect(unloggedItems({ entries, found })).toEqual([found[1]]);
	});

	it('keeps entries in date and start order', () => {
		const entries = [
			entry({ date: '2026-10-01', start: '09:00', end: '10:00' }),
			entry({ date: '2026-10-01' }),
			entry({ date: '2026-10-03' })
		];
		expect(insertionIndex({ entries, entry: { date: '2026-10-01', start: '12:00' } })).toBe(1);
		expect(insertionIndex({ entries, entry: { date: '2026-10-02' } })).toBe(2);
		expect(insertionIndex({ entries, entry: { date: '2026-11-01' } })).toBe(3);
	});

	it('ends a day with the entries marked after midnight, and dates them the day after', () => {
		const day = inDayOrder([
			{ start: '03:00', end: '04:00', afterMidnight: true },
			{ start: '00:00', end: '00:30', afterMidnight: true },
			{ start: '01:00', end: '02:00', afterMidnight: true }
		]);
		expect(day.map((entry) => entry.start)).toEqual(['00:00', '01:00', '03:00']);
		expect(day.every((entry) => startsPastMidnight({ day, entry }))).toBe(true);
		const evening = inDayOrder([
			{ start: '00:30', end: '01:00', afterMidnight: true },
			{ start: '21:00', end: '23:00' }
		]);
		expect(evening.map((entry) => entry.start)).toEqual(['21:00', '00:30']);
		// Marked or not, work past midnight runs by the clock: 07:00 was after the marked 00:00.
		const night = inDayOrder([
			{ start: '00:00', end: '04:30', afterMidnight: true },
			{ start: '07:00', end: '08:00' },
			{ start: '23:30', end: '00:00' },
			{ start: '22:00', end: '23:00' }
		]);
		expect(night.map((entry) => entry.start)).toEqual(['22:00', '23:30', '00:00', '07:00']);
	});

	it("places a day's entries on its ruler, with the small hours of a late night after 24:00", () => {
		const afternoon = { start: '14:30', end: '15:00' };
		const meeting = { start: '00:00', end: '00:30' };
		// 11:30 PM to noon, typed for midnight: the case that showed the need for the ruler.
		const mistyped = { start: '23:30', end: '12:00' };
		const spans = daySpans([afternoon, meeting, mistyped]);
		const at = (entry: object) => spans.find((span) => span.entry === entry)!;
		expect(at(afternoon)).toMatchObject({ from: 870, to: 900 });
		expect(at(meeting)).toMatchObject({ from: 1440, to: 1470 });
		expect(at(mistyped)).toMatchObject({ from: 1410, to: 2160 });
		expect(overlapping({ span: at(mistyped), spans }).map((span) => span.entry)).toEqual([meeting]);
		expect(overlapping({ span: at(afternoon), spans })).toEqual([]);

		// Blocks that only touch do not overlap, and one of no length overlaps nothing.
		const touching = daySpans([
			{ start: '09:00', end: '10:00' },
			{ start: '10:00', end: '11:00' },
			{ start: '09:30', end: '09:30' }
		]);
		expect(touching.flatMap((span) => overlapping({ span, spans: touching }))).toEqual([]);

		// Unmarked work from 6:00 AM keeps its place on the clock, though the list has it past midnight.
		const night = [
			{ start: '00:00', end: '04:30', afterMidnight: true as const },
			{ start: '07:00', end: '08:00' },
			{ start: '22:00', end: '23:00' }
		];
		expect(daySpans(night).find((span) => span.entry === night[1])).toMatchObject({ from: 420 });

		// Alone in the small hours, or marked, an entry is where its day says it is.
		expect(daySpans([{ start: '02:00', end: '03:00' }])[0]).toMatchObject({ from: 120 });
		expect(
			daySpans([{ start: '02:00', end: '03:00', afterMidnight: true as const }])[0]
		).toMatchObject({ from: 1560, to: 1620 });
	});

	it("puts the neighbouring days' work that falls on a day on its ruler", () => {
		const lateNight = { date: '2026-11-17', start: '23:00', end: '02:00' };
		const marked = {
			date: '2026-11-17',
			start: '03:00',
			end: '03:30',
			afterMidnight: true as const
		};
		const smallHours = { date: '2026-11-19', start: '01:00', end: '01:30' };
		const entries = [
			lateNight,
			marked,
			smallHours,
			{ date: '2026-11-17', start: '09:00', end: '17:00' },
			{ date: '2026-11-18', start: '09:00', end: '17:00' },
			{ date: '2026-11-19', start: '09:00', end: '17:00' }
		];
		expect(neighbourSpans({ entries, date: '2026-11-18' })).toEqual([
			{ entry: lateNight, from: -60, to: 120 },
			{ entry: marked, from: 180, to: 210 },
			{ entry: smallHours, from: 1500, to: 1530 }
		]);
	});

	it('drags a block on the ruler in steps of 15 minutes, keeping its start on its day', () => {
		const span = { from: 870, to: 900 };
		expect(dragSpan({ span, part: 'move', minutes: 67 })).toEqual({ from: 930, to: 960 });
		expect(dragSpan({ span, part: 'end', minutes: 1000 })).toEqual({ from: 870, to: 1005 });
		expect(dragSpan({ span, part: 'start', minutes: 800 })).toEqual({ from: 795, to: 900 });
		// An end cannot pass the other, and a block cannot leave its day or the ruler.
		expect(dragSpan({ span, part: 'end', minutes: 0 })).toEqual({ from: 870, to: 885 });
		expect(dragSpan({ span, part: 'start', minutes: 2000 })).toEqual({ from: 885, to: 900 });
		expect(dragSpan({ span, part: 'move', minutes: -5000 })).toEqual({ from: 0, to: 30 });
	});

	it('steps an end onto the half hours, no earlier than the start', () => {
		const nudge = (start: string, end: string, later: boolean) => nudgeEnd({ start, end, later });
		expect(nudge('09:00', '10:07', true)).toBe('10:30');
		expect(nudge('09:00', '10:07', false)).toBe('10:00');
		expect(nudge('09:10', '09:20', false)).toBe('09:10');
		expect(nudge('09:00', '09:00', false)).toBe('09:00');
		// An end runs on into the next morning, and back.
		expect(nudge('23:00', '23:30', true)).toBe('00:00');
		expect(nudge('23:00', '00:00', false)).toBe('23:30');
		expect(nudge('23:40', '00:00', false)).toBe('23:40');
	});

	it('keeps a dragged end to the steps', () => {
		const span = { from: 870, to: 900 };
		expect(dragSpan({ span, part: 'end', minutes: 944 })).toEqual({ from: 870, to: 945 });
		expect(dragSpan({ span, part: 'end', minutes: 929 })).toEqual({ from: 870, to: 930 });
		expect(dragSpan({ span, part: 'start', minutes: 800 })).toEqual({ from: 795, to: 900 });
		expect(dragSpan({ span, part: 'move', minutes: 5000 })).toEqual({ from: 1425, to: 1455 });
		expect(dragSpan({ span, part: 'end', minutes: 5000 })).toEqual({ from: 870, to: 1800 });
		// Past midnight it stays there, and one cut off by the ruler's end can be pulled back in.
		const late = { from: 1470, to: 1500 };
		expect(dragSpan({ span: late, part: 'move', minutes: -600 })).toEqual({ from: 1440, to: 1470 });
		expect(dragSpan({ span: late, part: 'move', minutes: 600 })).toEqual({ from: 1785, to: 1815 });
		expect(dragSpan({ span: { from: 1410, to: 2160 }, part: 'end', minutes: 1440 })).toEqual({
			from: 1410,
			to: 1440
		});
	});

	it('tells which entries of a day started after midnight', () => {
		const day = inDayOrder([
			{ start: '01:00', end: '02:00' },
			{ start: '23:00', end: '00:30' },
			{ start: '12:00', end: '14:00' },
			{}
		]);
		expect(day.map((entry) => startsPastMidnight({ day, entry }))).toEqual([
			false,
			false,
			true,
			false
		]);
		const morning = inDayOrder([{ start: '09:00', end: '12:00' }]);
		expect(startsPastMidnight({ day: morning, entry: morning[0] })).toBe(false);
	});

	it('orders a day from waking, with work past midnight at the end', () => {
		const order = (entries: Pick<WorkLogEntry, 'start' | 'end' | 'hours'>[]) =>
			inDayOrder(entries).map((entry) => entry.start ?? '-');
		expect(
			order([
				{ start: '01:00', end: '02:00' },
				{ start: '20:00', end: '22:00' },
				{},
				{ start: '12:00', end: '14:00' }
			])
		).toEqual(['12:00', '20:00', '01:00', '-']);
		// Working past 09:00, so no fixed hour can split the day.
		expect(
			order([
				{ start: '07:00', end: '10:00' },
				{ start: '19:00', end: '21:00' },
				{ start: '23:00', end: '02:00' }
			])
		).toEqual(['19:00', '23:00', '07:00']);
		expect(
			order([
				{ start: '13:00', end: '15:00' },
				{ start: '09:00', end: '12:00' }
			])
		).toEqual(['09:00', '13:00']);
	});
});

describe('month summary', () => {
	// October 2026 from the sheet: 22 weekdays, no holidays, 8 hours a day.
	const data: WorkLogData = {
		...emptyWorkLog(),
		clients: [svelte, zenos],
		exchange: { from: 'USD', to: 'MYR', rate: 4 },
		entries: [
			entry({ date: '2026-10-01', start: '22:00', end: '05:00' }),
			entry({ date: '2026-10-08', clientId: 'zenos', start: '09:30', end: '11:30' }),
			entry({ date: '2026-10-12', hours: 3 })
		]
	};

	it('counts working days and the hours they expect', () => {
		const month = summarizeMonth({ data, month: '2026-10', today: '2026-10-12' });
		expect(month.weekdays).toBe(22);
		expect(month.workingDays).toBe(22);
		expect(month.expected).toBe(176);
		expect(month.logged).toBe(12);
		// 1st–12th holds 8 weekdays
		expect(month.expectedSoFar).toBe(64);
		expect(month.pace).toBe(-52);
		// 12th–30th, today included
		expect(month.workingDaysLeft).toBe(15);
		expect(month.remaining).toBe(164);
		expect(month.neededPerDay).toBe(10.93);
	});

	it('takes holidays off the working days', () => {
		const month = summarizeMonth({
			data: {
				...data,
				holidays: [
					{ date: '2026-10-02', name: 'Holiday' },
					{ date: '2026-10-04', name: 'On a Sunday' }
				],
				replaceHolidays: false
			},
			month: '2026-10',
			today: '2026-10-31'
		});
		expect(month.holidays).toBe(1);
		expect(month.workingDays).toBe(21);
		expect(month.days[1]).toMatchObject({ kind: 'holiday', name: 'Holiday', expected: 0 });
		expect(month.days[3].kind).toBe('weekend');
	});

	it('takes the Friday before a Saturday holiday off, and the Monday after a Sunday one', () => {
		const holidays = [
			{ date: '2026-10-02', name: 'Friday' },
			{ date: '2026-10-03', name: 'Saturday' },
			{ date: '2026-10-05', name: 'Monday' },
			{ date: '2026-10-04', name: 'Sunday' }
		];
		expect(observedHolidays({ holidays, replaceHolidays: true }).replacedOn).toEqual(
			new Map([
				// Friday the 2nd is a holiday already, and so is Monday the 5th.
				['2026-10-03', '2026-10-01'],
				['2026-10-04', '2026-10-06']
			])
		);
		const month = summarizeMonth({
			data: { ...data, holidays },
			month: '2026-10',
			today: '2026-10-31'
		});
		expect(month.holidays).toBe(4);
		expect(month.workingDays).toBe(18);
		expect(month.days[0]).toMatchObject({ kind: 'holiday', name: 'Saturday (replacement)' });
	});

	it('adds the minutes of short entries up before rounding', () => {
		const short = (date: string, start: string, end: string) => entry({ date, start, end });
		const month = summarizeMonth({
			data: {
				...data,
				hoursPerDay: 7.6,
				entries: [
					short('2026-10-01', '09:00', '09:20'),
					short('2026-10-01', '10:00', '10:20'),
					short('2026-10-01', '11:00', '11:20'),
					short('2026-10-02', '09:00', '09:20'),
					short('2026-10-05', '09:00', '09:20'),
					short('2026-10-06', '09:00', '09:20')
				]
			},
			month: '2026-10',
			today: '2026-10-31'
		});
		expect(month.days[0].logged).toBe(1);
		expect(month.days[0].byClient).toEqual({ svelte: 1 });
		expect(month.logged).toBe(2);
		expect(month.days[4].cumulativeExpected).toBe(22.8);
		expect(month.expected).toBe(167.2);
	});

	it('totals each client and converts the earnings', () => {
		const month = summarizeMonth({ data, month: '2026-10', today: '2026-10-31' });
		expect(month.clients.map(({ client, hours, amount }) => [client.id, hours, amount])).toEqual([
			['svelte', 10, 400],
			['zenos', 2, 84]
		]);
		expect(month.amounts).toEqual({ USD: 484 });
		expect(converted({ data, amounts: month.amounts })).toBe(1936);
		expect(month.days[0].byClient).toEqual({ svelte: 7 });
	});
});

describe('clients', () => {
	it('invoices Open Collective clients twice a month unless told otherwise', () => {
		expect(invoiceFrequency(svelte)).toBe('twice-monthly');
		expect(invoiceFrequency(zenos)).toBe('monthly');
		expect(invoiceFrequency({ ...svelte, frequency: 'monthly' })).toBe('monthly');
	});

	it('offers archived clients only for entries already theirs', () => {
		const old: Client = { ...zenos, archived: true };
		expect(activeClients([svelte, old])).toEqual([svelte]);
		expect(clientChoices({ clients: [svelte, old] })).toEqual([svelte]);
		expect(clientChoices({ clients: [svelte, old], clientId: 'zenos' })).toEqual([svelte, old]);
	});

	it('gives each client its share of the expected hours', () => {
		const data: WorkLogData = {
			...emptyWorkLog(),
			clients: [
				{ ...svelte, targetShare: 50 },
				{ ...zenos, targetShare: 50 },
				{
					id: 'old',
					name: 'old',
					rate: 10,
					currency: 'USD',
					openCollective: false,
					targetShare: 20,
					archived: true
				}
			],
			entries: [entry({ date: '2026-10-01', hours: 7 })]
		};
		const month = summarizeMonth({ data, month: '2026-10', today: '2026-10-12' });
		expect(month.clients.map(({ client, hours, target }) => [client.id, hours, target])).toEqual([
			['svelte', 7, 88],
			['zenos', 0, 88]
		]);
	});

	it("shows the client's rate, not 0, before any hours are logged", () => {
		const data: WorkLogData = {
			...emptyWorkLog(),
			clients: [{ ...zenos, targetShare: 50, rates: [{ from: '2026-10-15', rate: 50 }] }]
		};
		const month = summarizeMonth({ data, month: '2026-10', today: '2026-10-12' });
		expect(month.clients.map(({ hours, rate }) => [hours, rate])).toEqual([[0, 50]]);
	});
});

describe('invoices', () => {
	const sent = {
		id: 'sep',
		clientId: 'zenos',
		startDate: '2026-09-01',
		endDate: '2026-09-30',
		hours: 42.5,
		rate: 42,
		amount: 1785,
		currency: 'USD',
		status: 'sent'
	} as const;

	it('continues from the last invoice sent, not a draft', () => {
		const invoices = [
			sent,
			{
				...sent,
				id: 'oct',
				startDate: '2026-10-01',
				endDate: '2026-10-31',
				status: 'draft' as const
			},
			{ ...sent, id: 'svelte', clientId: 'svelte', endDate: '2026-10-15' }
		];
		expect(lastInvoicedEnd({ invoices, clientId: 'zenos' })).toBe('2026-09-30');
		expect(lastInvoicedEnd({ invoices, clientId: 'other' })).toBeUndefined();
	});

	it('suggests a number from the client and month', () => {
		expect(suggestedInvoiceNumber({ client: zenos, startDate: '2026-09-02', invoices: [] })).toBe(
			'ZENOS-2026-09'
		);
		expect(
			suggestedInvoiceNumber({
				client: { name: 'Acme Co.' },
				startDate: '2026-10-01',
				invoices: []
			})
		).toBe('ACME-CO-2026-10');
	});

	it('suggests a number no other invoice has, for a second one in a month', () => {
		const first = { ...sent, number: 'ZENOS-2026-09' };
		const second = { ...sent, id: 'sep-2', number: 'ZENOS-2026-09-2' };
		const suggest = (invoices: Invoice[]) =>
			suggestedInvoiceNumber({ client: zenos, startDate: '2026-09-16', invoices });
		expect(suggest([first])).toBe('ZENOS-2026-09-2');
		expect(suggest([first, second])).toBe('ZENOS-2026-09-3');
		expect(suggest([second])).toBe('ZENOS-2026-09');
	});

	it('reads logs from before invoices were kept', () => {
		const old: Partial<WorkLogData> = emptyWorkLog();
		delete old.invoices;
		expect(v.parse(WorkLogSchema, old).invoices).toEqual([]);
	});
});

describe('credits and adjustments', () => {
	const billed = (partial: Partial<Invoice>): Invoice => ({
		id: crypto.randomUUID(),
		clientId: 'zenos',
		startDate: '2026-05-01',
		endDate: '2026-05-31',
		hours: 10,
		rate: 42,
		amount: 420,
		currency: 'USD',
		status: 'sent',
		...partial
	});

	it('takes adjustments off or adds them before tax, and credit off after it', () => {
		expect(
			invoiceTotals({
				invoice: {
					amount: 420,
					adjustments: [
						{ description: 'Discount', kind: 'take-off', amount: 20 },
						{ description: 'Hosting', kind: 'add', amount: 10.5 }
					],
					credit: 100
				},
				client: { tax: { category: 'standard', rate: 10 } }
			})
		).toMatchObject({
			lines: 420,
			allowances: 20,
			charges: 10.5,
			net: 410.5,
			tax: 41.05,
			total: 451.55,
			credit: 100,
			due: 351.55
		});
	});

	it('never uses more credit than the invoice comes to', () => {
		expect(invoiceTotals({ invoice: { amount: 50, credit: 143 }, client: {} })).toMatchObject({
			credit: 50,
			due: 0
		});
	});

	it('keeps what a client overpaid as credit until later invoices use it up', () => {
		const may = billed({ status: 'paid', paidAmount: 563 });
		const june = billed({ startDate: '2026-06-01', endDate: '2026-06-30', credit: 100 });
		expect(availableCredit({ invoices: [may], client: zenos })).toBe(143);
		expect(availableCredit({ invoices: [may, june], client: zenos })).toBe(43);
		// Writing June again, its own credit is free to use.
		expect(availableCredit({ invoices: [may, june], client: zenos, exceptId: june.id })).toBe(143);
		// Paid what was due, or another client's overpayment: no credit.
		expect(
			availableCredit({ invoices: [billed({ status: 'paid', paidAmount: 420 })], client: zenos })
		).toBe(0);
		expect(availableCredit({ invoices: [may], client: svelte })).toBe(0);
	});
});

describe('billed lines', () => {
	const billed = { hours: 42.5, rate: 42, amount: 1785 };

	it('are the exact time at each rate, adding up to what is billed', () => {
		const entries = [
			entry({ date: '2026-10-01', start: '09:00', end: '09:20' }),
			entry({ date: '2026-10-02', start: '09:00', end: '10:00', rate: 50 }),
			entry({ date: '2026-10-03', start: '09:00', end: '16:00' })
		];
		const lines = linesToBill({ client: { rate: 40 }, entries });
		expect(lines).toEqual([
			{ hours: 22 / 3, rate: 40 },
			{ hours: 1, rate: 50 }
		]);
		expect(billedLines({ ...billed, lines })).toEqual([
			{ hours: 22 / 3, rate: 40, amount: 293.33 },
			{ hours: 1, rate: 50, amount: 50 }
		]);
	});

	it('read the minutes back from hours saved with two decimals', () => {
		expect(billedLines({ hours: 7.33, rate: 40, amount: 293.33 })).toEqual([
			{ hours: 22 / 3, rate: 40, amount: 293.33 }
		]);
		// 7.33 hours as typed come to less, so they stay as typed.
		expect(billedLines({ hours: 7.33, rate: 40, amount: 293.2 })).toEqual([
			{ hours: 7.33, rate: 40, amount: 293.2 }
		]);
	});
});

describe('invoices by email', () => {
	it('names a whole month, and spells out any other period', () => {
		expect(periodLabel({ startDate: '2026-09-01', endDate: '2026-09-30' })).toBe('September 2026');
		expect(periodLabel({ startDate: '2026-09-02', endDate: '2026-09-30' })).toBe(
			'02/09/2026 – 30/09/2026'
		);
		expect(periodLabel({ startDate: '2026-10-16', endDate: '2026-10-31' })).toBe(
			'16/10/2026 – 31/10/2026'
		);
	});

	it('writes the email from the client’s templates, or the usual ones', () => {
		const invoice = {
			startDate: '2026-09-01',
			endDate: '2026-09-30',
			number: 'ZENOS-2026-09',
			amount: 1785,
			currency: 'USD'
		};
		const client = { currency: 'USD', email: 'zenos@ap.ramp.com' };
		const usual = new URL(invoiceEmailHref({ client, invoice, invoicing: { name: 'Tee Ming' } }));
		expect(usual.protocol).toBe('mailto:');
		expect(usual.pathname).toBe('zenos@ap.ramp.com');
		expect(usual.searchParams.get('subject')).toBe('Invoice for September 2026');
		expect(usual.searchParams.get('body')).toBe(
			"Hi,\n\nI've attached the invoice for September 2026.\n\nKind regards,"
		);
		const own = new URL(
			invoiceEmailHref({
				client: { ...client, emailMessage: 'Hi Ben,\n\nHere is {number}.\n\n{name}.' },
				invoice,
				invoicing: { name: 'Tee Ming' }
			})
		);
		expect(own.searchParams.get('body')).toBe('Hi Ben,\n\nHere is ZENOS-2026-09.\n\nTee Ming.');
	});

	it('names the PDF after the client and month', () => {
		expect(invoiceFileName({ client: zenos, invoice: { startDate: '2026-09-01' } })).toBe(
			'zenos_Invoice_2026_09'
		);
		expect(
			invoiceFileName({ client: { name: 'Acme Inc.' }, invoice: { startDate: '2026-10-16' } })
		).toBe('Acme_Inc_Invoice_2026_10_16');
	});

	it('lists each item once a day, leaving out a shared organization', () => {
		const pr = (repo: string, number: number): WorkRef => ({
			kind: 'pr',
			owner: 'zenoscorp',
			repo,
			number
		});
		const entries = [
			entry({
				date: '2026-09-11',
				items: [{ kind: 'task', text: 'Set up simulation' }, pr('zenos_ws', 637)]
			}),
			entry({ date: '2026-09-02', items: [pr('web', 8)] }),
			entry({ date: '2026-09-11', items: [pr('zenos_ws', 637)] })
		];
		expect(invoiceLogLines(entries)).toEqual([
			{ date: '02/09/2026', work: 'web PR #8' },
			{ date: '11/09/2026', work: 'Set up simulation' },
			{ date: '11/09/2026', work: 'zenos_ws PR #637' }
		]);
		expect(
			invoiceLogLines([
				...entries,
				entry({
					date: '2026-09-12',
					items: [{ kind: 'issue', owner: 'sveltejs', repo: 'kit', number: 1 }]
				})
			]).at(-1)
		).toEqual({ date: '12/09/2026', work: 'sveltejs/kit Issue #1' });
	});
});

describe('rates', () => {
	// The sheet billed svelte at 23 USD/h in January 2026 and 40 from February.
	const history: Client = {
		...svelte,
		rates: [
			{ from: '2026-02-01', rate: 40 },
			{ from: '2026-01-01', rate: 23 }
		]
	};

	it('uses the latest change on or before the date', () => {
		expect(rateOn(history, '2026-01-01')).toBe(23);
		expect(rateOn(history, '2026-01-31')).toBe(23);
		expect(rateOn(history, '2026-02-01')).toBe(40);
		expect(rateOn(history, '2026-10-16')).toBe(40);
	});

	it('falls back to the client rate before the first change or without changes', () => {
		expect(rateOn(history, '2025-12-31')).toBe(40);
		expect(rateOn(svelte, '2026-01-15')).toBe(40);
		expect(rateOn({ ...svelte, rates: [] }, '2026-01-15')).toBe(40);
	});

	it('earns January 2026 at 23 an hour', () => {
		const month = summarizeMonth({
			data: {
				...emptyWorkLog(),
				clients: [history, zenos],
				entries: [
					entry({ date: '2026-01-05', hours: 6 }),
					entry({ date: '2026-01-06', start: '09:00', end: '13:30' }),
					entry({ date: '2026-01-07', clientId: 'zenos', hours: 2 })
				]
			},
			month: '2026-01',
			today: '2026-10-16'
		});
		expect(month.clients.map(({ client, hours, amount }) => [client.id, hours, amount])).toEqual([
			['svelte', 10.5, 241.5],
			['zenos', 2, 84]
		]);
		expect(month.amounts).toEqual({ USD: 325.5 });
	});

	it('splits a month that spans a rate change', () => {
		const client: Client = { ...svelte, rates: [{ from: '2026-03-16', rate: 50 }] };
		const month = summarizeMonth({
			data: {
				...emptyWorkLog(),
				clients: [client],
				entries: [
					entry({ date: '2026-03-13', hours: 3 }),
					entry({ date: '2026-03-16', hours: 2 }),
					entry({ date: '2026-03-17', hours: 1.5 })
				]
			},
			month: '2026-03',
			today: '2026-10-16'
		});
		// 3 h at 40, then 3.5 h at 50
		expect(month.clients[0]).toMatchObject({ hours: 6.5, amount: 295 });
	});

	it('lets an entry set its own rate', () => {
		expect(entryRate({ client: history, entry: { date: '2026-01-05' } })).toBe(23);
		expect(entryRate({ client: history, entry: { date: '2026-01-05', rate: 30 } })).toBe(30);
		expect(entryRate({ client: history, entry: { date: '2026-01-05', rate: 0 } })).toBe(0);
	});

	it('earns each entry at its own rate and averages mixed rates', () => {
		const month = summarizeMonth({
			data: {
				...emptyWorkLog(),
				clients: [history],
				entries: [
					entry({ date: '2026-01-05', hours: 2 }),
					entry({ date: '2026-01-06', hours: 2, rate: 50 }),
					entry({ date: '2026-01-07', items: [pr(1)] })
				]
			},
			month: '2026-01',
			today: '2026-10-16'
		});
		// 2 h at 23 and 2 h at 50
		expect(month.clients[0]).toMatchObject({ hours: 4, amount: 146, rate: 36.5, mixedRates: true });
	});

	it('reports the one rate when every entry used it', () => {
		const month = summarizeMonth({
			data: {
				...emptyWorkLog(),
				clients: [history],
				entries: [entry({ date: '2026-01-05', hours: 3 })]
			},
			month: '2026-01',
			today: '2026-10-16'
		});
		expect(month.clients[0]).toMatchObject({ rate: 23, mixedRates: false });
	});

	it('reads logs saved before rates existed', () => {
		const old = {
			version: 1,
			clients: [{ id: 'svelte', name: 'svelte', rate: 40, currency: 'USD' }],
			entries: [{ id: '1', date: '2026-01-05', clientId: 'svelte', hours: 2, items: [] }],
			holidays: [],
			leave: []
		};
		const parsed = v.parse(WorkLogSchema, old);
		expect(parsed.clients[0].rates).toBeUndefined();
		expect(parsed.entries[0].rate).toBeUndefined();
		expect(() =>
			v.parse(WorkLogSchema, { ...old, entries: [{ ...old.entries[0], rate: -1 }] })
		).toThrow();
	});

	it('sorts changes', () => {
		const updated = withRates({
			client: svelte,
			rates: [
				{ from: '2026-11-01', rate: 45 },
				{ from: '2026-01-01', rate: 23 }
			]
		});
		expect(updated.rates?.map((change) => change.from)).toEqual(['2026-01-01', '2026-11-01']);
		expect(withRates({ client: history, rates: [] }).rates).toBeUndefined();
	});

	it('keeps earlier work at the old rate when the first change is added', () => {
		const updated = withRates({ client: svelte, rates: [{ from: '2026-10-16', rate: 60 }] });
		expect(updated.rate).toBe(svelte.rate);
		expect(rateOn(updated, '2026-10-15')).toBe(svelte.rate);
		expect(rateOn(updated, '2026-10-16')).toBe(60);
	});

	it('changes the rate that applies today', () => {
		const sorted = withRates({ client: history, rates: history.rates! });
		const updated = withCurrentRate({ client: sorted, rate: 42, today: '2026-10-16' });
		expect(updated.rate).toBe(history.rate);
		expect(updated.rates).toEqual([
			{ from: '2026-01-01', rate: 23 },
			{ from: '2026-02-01', rate: 42 }
		]);
		expect(withCurrentRate({ client: svelte, rate: 41, today: '2026-10-16' })).toEqual({
			...svelte,
			rate: 41,
			rates: undefined
		});
	});
});

describe('days off', () => {
	it('reads CSV and pasted rows with either date format', () => {
		const { days, skipped } = parseDaysOff(
			[
				'date,name',
				'2026-01-01,New Year’s Day',
				'"Thaipusam, observed",02/02/2026',
				'7/7/2026\tGeorge Town World Heritage City Day',
				'',
				'not a date,really'
			].join('\n')
		);
		expect(days).toEqual([
			{ date: '2026-01-01', name: 'New Year’s Day' },
			{ date: '2026-02-02', name: 'Thaipusam, observed' },
			{ date: '2026-07-07', name: 'George Town World Heritage City Day' }
		]);
		expect(skipped).toEqual(['date,name', 'not a date,really']);
	});

	it('skips a date that does not exist, like one with the month first', () => {
		const rows = ['12/25/2026,Christmas', '2026-02-30,Never', '31/04/2026,Nor this'];
		expect(parseDaysOff(rows.join('\n'))).toEqual({ days: [], skipped: rows });
	});

	it('merges in date order, replacing the same date', () => {
		const list: DayOff[] = [{ date: '2026-03-01', name: 'a' }];
		expect(
			mergeDaysOff({
				list,
				days: [
					{ date: '2026-01-01', name: 'b' },
					{ date: '2026-03-01', name: 'c' }
				]
			})
		).toBe(1);
		expect(list).toEqual([
			{ date: '2026-01-01', name: 'b' },
			{ date: '2026-03-01', name: 'c' }
		]);
	});

	it('moves to the next month', () => {
		expect(addMonths('2026-12', 1)).toBe('2027-01');
		expect(addMonths('2026-01', -1)).toBe('2025-12');
	});
});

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

describe('projections', () => {
	const data: WorkLogData = {
		...emptyWorkLog(),
		clients: [svelte, zenos],
		exchange: { from: 'USD', to: 'MYR', rate: 4 },
		entries: [
			entry({ date: '2026-10-01', hours: 7 }),
			entry({ date: '2026-10-08', clientId: 'zenos', hours: 2 }),
			entry({ date: '2026-10-12', hours: 3 })
		]
	};
	const month = (log: WorkLogData) =>
		monthProjection({
			data: log,
			summary: summarizeMonth({ data: log, month: '2026-10', today: '2026-10-12' }),
			today: '2026-10-12'
		});

	it('ranges the hours still expected from the lowest rate to the highest', () => {
		// 484 USD earned is 1936 MYR; 164 hours left at 160 or 168 MYR an hour.
		expect(month(data)).toEqual({
			currency: 'MYR',
			earned: 1936,
			low: 28176,
			average: 28832,
			high: 29488,
			remaining: 164
		});
	});

	it('leaves out the hours short that days off cover, and the days off still to take', () => {
		const allowed = { ...data, allowance: { days: 10, holidays: false } };
		// The 7 working days before the 12th expected 56 hours and logged 9: 47 short, all days off.
		expect(month(allowed)).toMatchObject({ remaining: 117, low: 20656 });
		// The 33 hours of days off left come off the 117, 168 and 184 hours ahead, at 164 MYR an hour.
		expect(
			summarizeYear({ data: allowed, year: 2026, today: '2026-10-12' }).earnings?.projected
		).toBe(73440);
	});

	it('averages at each client’s share of the hours', () => {
		const shared = {
			...data,
			clients: [
				{ ...svelte, targetShare: 50 },
				{ ...zenos, targetShare: 50 }
			]
		};
		// 78 hours left toward svelte's 88 at 160, and 86 toward zenos's at 168.
		expect(month(shared)?.average).toBe(28864);
	});
});

describe('year', () => {
	const data: WorkLogData = {
		...emptyWorkLog(),
		clients: [svelte, zenos],
		exchange: { from: 'USD', to: 'MYR', rate: 4 },
		entries: [
			entry({ date: '2026-10-01', hours: 7 }),
			entry({ date: '2026-10-08', clientId: 'zenos', hours: 2 }),
			entry({ date: '2026-10-12', hours: 3 })
		]
	};
	const year = summarizeYear({ data, year: 2026, today: '2026-10-12' });

	it('counts from the first month logged, so starting partway through is not a shortfall', () => {
		expect(year.months.map((summary) => summary.month)).toEqual(['2026-10', '2026-11', '2026-12']);
		// 22, 21 and 23 working days at 8 hours; 64 of them expected by the 12th.
		expect(year).toMatchObject({
			expected: 528,
			expectedSoFar: 64,
			logged: 12,
			pace: -52,
			remaining: 516,
			workingDaysLeft: 59,
			neededPerDay: 8.75
		});
	});

	it('runs the totals through the year, with logged only up to today', () => {
		expect(year.days[0]).toEqual({ date: '2026-10-01', expected: 8, logged: 7 });
		expect(year.days.find((day) => day.date === '2026-10-12')).toEqual({
			date: '2026-10-12',
			expected: 64,
			logged: 12
		});
		expect(year.days.at(-1)).toEqual({ date: '2026-12-31', expected: 528, logged: null });
	});

	it('projects the hours still expected at the clients’ average rate', () => {
		// October as projected for the month, then November's 168 and December's 184 hours at 164.
		expect(year.earnings).toEqual({
			currency: 'MYR',
			earned: 1936,
			projected: 86560,
			monthsSoFar: 1,
			months: 3
		});
	});

	it('takes the pace apart into empty, short and long days and days off worked', () => {
		// Eight working days by Monday the 12th: five empty, and 7, 2 and 3 hours against 8.
		const habits = dayHabits({ summary: year, today: '2026-10-12' });
		expect(habits).toEqual({
			empty: { days: 5, hours: 40 },
			short: { days: 3, hours: 12 },
			long: { days: 0, hours: 0 },
			weekend: { days: 0, hours: 0 },
			holiday: { days: 0, hours: 0 },
			streak: { days: 1, from: '2026-10-01', to: '2026-10-01' },
			weekends: { worked: 0, total: 2 },
			// Nothing on a Tuesday, a Wednesday or a Friday, and Tuesday comes first.
			lightest: { weekday: 2, average: 0 }
		});
		expect(
			habits.long.hours +
				habits.weekend.hours +
				habits.holiday.hours -
				habits.empty.hours -
				habits.short.hours
		).toBe(year.pace);
	});

	it('names no lightest weekday before each has had a working day', () => {
		// Thursday the 1st and Friday the 2nd only.
		expect(dayHabits({ summary: year, today: '2026-10-02' }).lightest).toBeUndefined();
	});

	it('counts a weekend worked once, and a run of days through it', () => {
		const through = {
			...data,
			entries: [
				...data.entries,
				entry({ date: '2026-10-09', hours: 10 }),
				entry({ date: '2026-10-10', hours: 4.5 }),
				entry({ date: '2026-10-11', hours: 1 })
			]
		};
		const summary = summarizeYear({ data: through, year: 2026, today: '2026-10-12' });
		expect(dayHabits({ summary, today: '2026-10-12' })).toMatchObject({
			empty: { days: 4, hours: 32 },
			long: { days: 1, hours: 2 },
			weekend: { days: 2, hours: 5.5 },
			streak: { days: 5, from: '2026-10-08', to: '2026-10-12' },
			weekends: { worked: 1, total: 2 }
		});
	});

	it('counts a holiday worked apart from a weekend, unless it falls on one', () => {
		const worked = {
			...data,
			replaceHolidays: false,
			holidays: [
				{ date: '2026-10-09', name: 'Friday' },
				{ date: '2026-10-10', name: 'Saturday' }
			],
			entries: [entry({ date: '2026-10-09', hours: 6 }), entry({ date: '2026-10-10', hours: 4 })]
		};
		const summary = summarizeYear({ data: worked, year: 2026, today: '2026-10-12' });
		expect(dayHabits({ summary, today: '2026-10-12' })).toMatchObject({
			weekend: { days: 1, hours: 4 },
			holiday: { days: 1, hours: 6 }
		});
	});

	it('averages the months finished, taking the deductions from the average month', () => {
		const logged: WorkLogData = {
			...data,
			deductions: [{ id: 'tax', name: 'Tax', kind: 'percent', rate: 20, base: 'gross', order: 0 }],
			entries: [
				entry({ date: '2026-10-01', hours: 100 }),
				entry({ date: '2026-11-02', clientId: 'zenos', hours: 60 }),
				entry({ date: '2026-12-01', hours: 5 })
			]
		};
		const average = (today: string) =>
			monthlyAverage({
				data: logged,
				summary: summarizeYear({ data: logged, year: 2026, today }),
				today
			});
		// October and November: 160 hours of the 344 expected, and 4000 and 2520 USD, which is
		// 26080 MYR. December, ten days in, is left out.
		expect(average('2026-12-10')).toMatchObject({
			months: 2,
			hours: 80,
			expected: 172,
			clients: { svelte: 50, zenos: 30 },
			pay: { currency: 'MYR', gross: 13040, net: 10432 }
		});
		expect(average('2026-12-10')?.pay?.lines.map((line) => line.amount)).toEqual([2608]);
		// Once the year is over, December counts too.
		expect(average('2027-01-05')).toMatchObject({ months: 3, hours: 55 });
		// Nothing to average while the first month logged is under way.
		expect(average('2026-10-20')).toBeUndefined();
	});
});

describe('cost of time off', () => {
	// October pays 160 MYR an hour and November 200. December is still to come.
	const data: WorkLogData = {
		...emptyWorkLog(),
		clients: [svelte, zenos],
		exchange: { from: 'USD', to: 'MYR', rate: 4 },
		entries: [
			...monthDates('2026-10')
				.filter((date) => isWeekday(date) && date !== '2026-10-05')
				.map((date) => entry({ date, hours: date === '2026-10-06' ? 5 : 8 })),
			entry({ date: '2026-10-10', hours: 4 }),
			...monthDates('2026-11')
				.filter((date) => isWeekday(date) && date !== '2026-11-02')
				.map((date) => entry({ date, hours: 8, rate: 50 }))
		]
	};
	const cost = (log: WorkLogData) =>
		timeOffCost({
			data: log,
			summary: summarizeYear({ data: log, year: 2026, today: '2026-11-30' })
		});

	it('prices each month’s hours under or over at its own rate', () => {
		// October is 7 hours under, a day and three hours less four on a Saturday. November is 8 under.
		expect(cost(data)).toEqual({
			currency: 'MYR',
			gross: -2720,
			months: { '2026-10': -1120, '2026-11': -1600, '2026-12': 0 }
		});
	});

	it('takes off what the top band would have, and nothing for a fixed deduction', () => {
		const result = cost({
			...data,
			deductions: [
				{ id: 'fee', name: 'Fee', kind: 'fixed', amount: 100, base: 'gross', order: 0 },
				{
					id: 'tax',
					name: 'Tax',
					kind: 'bands',
					yearly: true,
					bands: [{ upTo: 10000, rate: 0 }, { rate: 25 }],
					base: 'gross',
					order: 1
				}
			]
		});
		expect(result?.gross).toBe(-2720);
		expect(result?.months).toMatchObject({ '2026-10': -840, '2026-11': -1200 });
	});

	it('leaves out the deductions of other years', () => {
		const tax = (rate: number, years: { fromYear?: number; toYear?: number }) =>
			({
				id: `${rate}`,
				name: 'Tax',
				kind: 'percent',
				rate,
				base: 'gross',
				order: 0,
				...years
			}) as const;
		const deductions = [tax(25, { toYear: 2026 }), tax(50, { fromYear: 2027 })];
		expect(cost({ ...data, deductions })?.months['2026-11']).toBe(-1200);
	});

	it('uses the year’s rate for a month with nothing logged', () => {
		const october = { ...data, entries: data.entries.filter((e) => e.date < '2026-11-01') };
		// November's 21 working days at October's 160 an hour.
		expect(cost(october)?.months['2026-11']).toBe(-26880);
	});

	it('has no cost where nothing was paid', () => {
		expect(cost({ ...data, clients: [{ ...svelte, rate: 0 }], entries: [data.entries[0]] })).toBe(
			undefined
		);
	});
});

describe('days-off budget', () => {
	it('takes hours short off the allowance and adds counted holidays on top', () => {
		const data: WorkLogData = {
			...emptyWorkLog(),
			clients: [svelte],
			allowance: { days: 14, holidays: true },
			holidays: [
				{ date: '2026-08-31', name: 'Merdeka' },
				{ date: '2026-12-25', name: 'Christmas' }
			],
			entries: [entry({ date: '2026-10-01', hours: 12 })]
		};
		// By the 12th, October expected 64 hours: 52 short is 6.5 days, and Christmas is still to come.
		expect(daysOffBudget({ data, year: 2026, today: '2026-10-12' })).toEqual({
			total: 16,
			holidays: 2,
			holidaysLeft: 1,
			short: 6.5,
			left: 8.5,
			coveredHours: 52
		});
		// November logged nothing, so all 21 of its days count, but nothing before October does. The
		// allowance covers 14 days of the 41.5 short.
		expect(daysOffBudget({ data, year: 2026, today: '2026-11-30' })).toMatchObject({
			short: 41.5,
			left: -26.5,
			coveredHours: 112
		});
		expect(
			daysOffBudget({ data: { ...data, allowance: undefined }, year: 2026, today: '2026-10-12' })
		).toBe(undefined);
	});
});

describe('month pace', () => {
	it('takes hours short as days off until the allowance runs out', () => {
		const data: WorkLogData = {
			...emptyWorkLog(),
			clients: [svelte],
			entries: [entry({ date: '2026-10-01', hours: 12 })]
		};
		const pace = (days: number) => {
			const log = { ...data, allowance: { days, holidays: false } };
			const summary = summarizeMonth({ data: log, month: '2026-10', today: '2026-10-12' });
			return monthPace({ data: log, summary, today: '2026-10-12' });
		};
		// 52 hours short by the 12th is 6.5 days. The 44 short before today are not made up, so the
		// 120 hours left take 8 a day over the 15 working days from the 12th.
		expect(pace(10)).toMatchObject({ pace: 0, daysOff: 6.5, neededPerDay: 8, daysOffToTake: 0 });
		expect(pace(2)).toMatchObject({ pace: -36, daysOff: 2, neededPerDay: 9.87 });

		// 12 hours against the 8 expected by the 1st are 4 over, which earn half a day off.
		const summary = summarizeMonth({ data, month: '2026-10', today: '2026-10-01' });
		expect(monthPace({ data, summary, today: '2026-10-01' })).toMatchObject({
			pace: 4,
			daysOff: -0.5
		});
	});
});

describe('December', () => {
	// October and November are worked in full, so all 5 days off are still free in December.
	const data: WorkLogData = {
		...emptyWorkLog(),
		clients: [svelte],
		allowance: { days: 5, holidays: false },
		entries: [
			...monthDates('2026-10'),
			...monthDates('2026-11'),
			...monthDates('2026-12').filter((date) => date < '2026-12-22')
		]
			.filter(isWeekday)
			.map((date) => entry({ date, hours: 8 }))
	};
	const today = '2026-12-22';
	const summary = summarizeMonth({ data, month: '2026-12', today });

	it('takes the days off still free out of the days left to work', () => {
		// 8 working days are left from the 22nd: 5 are days off, and the other 3 take 8 hours each.
		expect(monthPace({ data, summary, today })).toMatchObject({
			daysOffToTake: 5,
			remaining: 24,
			neededPerDay: 8
		});
		expect(monthProjection({ data, summary, today })).toMatchObject({ remaining: 24 });
	});

	it('stops counting today once its hours are in, and divides by the days before rounding them', () => {
		// The 22nd logged leaves 7 working days: 5 are days off, so two days of 8 hours are left.
		const logged = { ...data, entries: [...data.entries, entry({ date: today, hours: 8 })] };
		const month = summarizeMonth({ data: logged, month: '2026-12', today });
		expect(monthPace({ data: logged, summary: month, today })).toMatchObject({
			remaining: 16,
			workingDaysLeft: 2,
			neededPerDay: 8
		});
		const year = summarizeYear({ data: logged, year: 2026, today });
		expect(yearPace({ data: logged, summary: year, today })).toMatchObject({
			workingDaysLeft: 2,
			neededPerDay: 8
		});
		// 3.6 hours of days off are 0.45 of a day, shown as 0.5, and the days worked still take 8.
		const part = { ...data, allowance: { days: 0.45, holidays: false } };
		expect(monthPace({ data: part, summary, today })).toMatchObject({
			daysOffToTake: 0.5,
			neededPerDay: 8
		});
	});

	it('takes no more days off than the month has left', () => {
		const log = { ...data, allowance: { days: 20, holidays: false } };
		expect(monthPace({ data: log, summary, today })).toMatchObject({
			daysOffToTake: 8,
			remaining: 0,
			neededPerDay: 0
		});
	});

	it('asks the same of a day over the year as over the month', () => {
		const year = summarizeYear({ data, year: 2026, today });
		expect(yearPace({ data, summary: year, today })).toEqual({
			remaining: 24,
			daysOffToTake: 5,
			workingDaysLeft: 3,
			neededPerDay: 8
		});
		// Two days short in October use two of the five, and the other three are still to take.
		const entries = data.entries.filter((each) => each.date > '2026-10-02');
		const short = summarizeYear({ data: { ...data, entries }, year: 2026, today });
		expect(yearPace({ data: { ...data, entries }, summary: short, today })).toMatchObject({
			remaining: 40,
			daysOffToTake: 3,
			neededPerDay: 8
		});
	});

	it('leaves the days off out of the year’s projected earnings once', () => {
		const year = (days: number) =>
			summarizeYear({ data: { ...data, allowance: { days, holidays: false } }, year: 2026, today })
				.earnings?.projected;
		expect(year(0)! - year(5)!).toBe(40 * svelte.rate);
	});
});

describe('dropDays', () => {
	it('offers the night before to small-hours entries', () => {
		expect(dropDays({ date: '2030-01-02', start: '01:00' })).toEqual(['2030-01-01', '2030-01-02']);
		expect(dropDays({ date: '2030-01-02', start: '09:00' })).toEqual([]);
		expect(dropDays({ date: '2030-01-02' })).toEqual([]);
	});

	it('counts from the day a marked entry was worked on', () => {
		expect(dropDays({ date: '2030-01-01', start: '01:00', afterMidnight: true })).toEqual([
			'2030-01-01',
			'2030-01-02'
		]);
	});
});

describe('invoice notes', () => {
	const invoicing = { ...emptyInvoicing(), notes: 'Thank you.', taxId: 'IG1' };

	it("adds a client's own notes to that client's invoices only", () => {
		const zenos = { invoiceNotes: 'Tax Status: W-8BEN on file with Zenos LLC.' };
		expect(invoicingNotes({ invoicing, client: zenos })).toBe(
			'Thank you.\nTax Status: W-8BEN on file with Zenos LLC.\nIncome tax number: IG1'
		);
		expect(invoicingNotes({ invoicing, client: {} })).toBe('Thank you.\nIncome tax number: IG1');
	});

	it("leaves out the tax number when a client's notes give it", () => {
		expect(invoicingNotes({ invoicing, client: { invoiceNotes: 'Tax number IG1' } })).toBe(
			'Thank you.\nTax number IG1'
		);
	});
});
