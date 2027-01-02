import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { summarizeMonth } from './calendar';
import {
	WORK_LOG_HEADER,
	WorkLogSchema,
	activeClients,
	clientChoices,
	daySpans,
	describeRef,
	dragSpan,
	dropDays,
	emptyWorkLog,
	entriesFor,
	entryHours,
	entryRate,
	groupByRepository,
	inDayOrder,
	insertionIndex,
	invoiceFrequency,
	latestEnd,
	neighbourSpans,
	nudgeEnd,
	overlapping,
	parseRef,
	rateOn,
	refUrl,
	startsPastMidnight,
	taskNames,
	totalHours,
	unloggedItems,
	withCurrentRate,
	withRates,
	workLogText,
	type Client,
	type WorkLogEntry,
	type WorkRef
} from './worklog';

const organization = 'sveltejs';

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
