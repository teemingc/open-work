import { describe, expect, it } from 'vitest';
import {
	emptyInvoicing,
	emptyWorkLog,
	type Invoice,
	type WorkLogData,
	type WorkLogEntry
} from './worklog';
import { mergeWorkLogs, removedBy, sameWorkLog } from './worklog-merge';
import { DEFAULT_SETTINGS } from './settings';

const now = new Date('2026-10-18T12:00:00Z');
const at = (hour: number) => `2026-10-18T${String(hour).padStart(2, '0')}:00:00.000Z`;

function entry(id: string, updatedAt: string, partial: Partial<WorkLogEntry> = {}): WorkLogEntry {
	return { id, date: '2026-10-15', clientId: 'svelte', items: [], updatedAt, ...partial };
}

function log(partial: Partial<WorkLogData>): WorkLogData {
	return { ...emptyWorkLog(), ...partial };
}

function invoice(id: string, updatedAt: string, partial: Partial<Invoice> = {}): Invoice {
	return {
		id,
		clientId: 'zenos',
		startDate: '2026-09-01',
		endDate: '2026-09-30',
		hours: 42.5,
		rate: 42,
		amount: 1785,
		currency: 'USD',
		status: 'sent',
		updatedAt,
		...partial
	};
}

describe('mergeWorkLogs', () => {
	it('merges invoices like entries, in period order, and remembers deleted ones', () => {
		const merged = mergeWorkLogs({
			ours: log({
				invoices: [invoice('oct', at(9), { startDate: '2026-10-01' }), invoice('sep', at(9))],
				deleted: [{ kind: 'invoice', id: 'aug', at: at(10) }]
			}),
			theirs: log({
				invoices: [invoice('sep', at(11), { status: 'paid' }), invoice('aug', at(8))]
			}),
			now
		});
		expect(merged.invoices.map((i) => [i.id, i.status])).toEqual([
			['sep', 'paid'],
			['oct', 'sent']
		]);
	});

	it('keeps entries added on either device', () => {
		const merged = mergeWorkLogs({
			ours: log({ entries: [entry('laptop', at(9), { date: '2026-10-16' })] }),
			theirs: log({ entries: [entry('phone', at(10), { date: '2026-10-14' })] }),
			now
		});
		// In date order, whichever device added them.
		expect(merged.entries.map((e) => e.id)).toEqual(['phone', 'laptop']);
	});

	it('keeps the version of a record that changed last', () => {
		const merged = mergeWorkLogs({
			ours: log({ entries: [entry('a', at(9), { hours: 2 })] }),
			theirs: log({ entries: [entry('a', at(11), { hours: 3 })] }),
			now
		});
		expect(merged.entries).toEqual([entry('a', at(11), { hours: 3 })]);
	});

	it('lets a deletion win over older edits, but not newer ones', () => {
		const deleted = log({
			deleted: [
				{ kind: 'entry', id: 'old-edit', at: at(10) },
				{ kind: 'entry', id: 'new-edit', at: at(10) }
			]
		});
		const edited = log({
			entries: [entry('old-edit', at(9)), entry('new-edit', at(11))]
		});
		for (const [ours, theirs] of [
			[deleted, edited],
			[edited, deleted]
		]) {
			const merged = mergeWorkLogs({ ours, theirs, now });
			expect(merged.entries.map((e) => e.id)).toEqual(['new-edit']);
			expect(merged.deleted).toHaveLength(2);
		}
	});

	it('merges days off by date and the schedule by when it changed', () => {
		const merged = mergeWorkLogs({
			ours: log({
				holidays: [{ date: '2026-07-07', name: 'Heritage Day', updatedAt: at(9) }],
				hoursPerDay: 8,
				scheduleUpdatedAt: at(9)
			}),
			theirs: log({
				holidays: [
					{ date: '2026-07-07', name: 'George Town Heritage Day', updatedAt: at(10) },
					{ date: '2026-01-01', name: "New Year's Day", updatedAt: at(10) }
				],
				hoursPerDay: 7,
				exchange: { from: 'USD', to: 'MYR', rate: 4 },
				scheduleUpdatedAt: at(10)
			}),
			now
		});
		expect(merged.holidays.map((day) => day.name)).toEqual([
			"New Year's Day",
			'George Town Heritage Day'
		]);
		expect(merged.hoursPerDay).toBe(7);
		expect(merged.exchange).toEqual({ from: 'USD', to: 'MYR', rate: 4 });
	});

	it('keeps the invoice details changed last', () => {
		const merged = mergeWorkLogs({
			ours: log({ invoicing: { ...emptyInvoicing(), name: 'Old' }, invoicingUpdatedAt: at(10) }),
			theirs: log({
				invoicing: { ...emptyInvoicing(), name: 'Older' },
				invoicingUpdatedAt: at(9)
			}),
			now
		});
		expect(merged.invoicing?.name).toBe('Old');
	});

	it('keeps settings changed elsewhere over a new device’s defaults', () => {
		const changed = log({
			settings: { ...DEFAULT_SETTINGS, hourlyRate: 60 },
			settingsUpdatedAt: { hourlyRate: at(9) }
		});
		const defaults = log({ settings: DEFAULT_SETTINGS });
		expect(mergeWorkLogs({ ours: defaults, theirs: changed, now }).settings?.hourlyRate).toBe(60);
		expect(mergeWorkLogs({ ours: changed, theirs: defaults, now }).settings?.hourlyRate).toBe(60);
	});

	it('takes only the settings a device changed', () => {
		const set = log({
			settings: { ...DEFAULT_SETTINGS, hourlyRate: 60, collectiveSlug: 'svelte' },
			settingsUpdatedAt: { hourlyRate: at(9), collectiveSlug: at(9) }
		});
		const fresh = log({
			settings: { ...DEFAULT_SETTINGS, hourlyRate: 80 },
			settingsUpdatedAt: { hourlyRate: at(10) }
		});
		const merged = mergeWorkLogs({ ours: set, theirs: fresh, now });
		expect(merged.settings).toMatchObject({ hourlyRate: 80, collectiveSlug: 'svelte' });
		expect(merged.settingsUpdatedAt).toEqual({ hourlyRate: at(10), collectiveSlug: at(9) });
	});

	it('fills settings never changed anywhere from whichever copy has them set', () => {
		const set = log({ settings: { ...DEFAULT_SETTINGS, collectiveSlug: 'svelte' } });
		const defaults = log({ settings: DEFAULT_SETTINGS });
		for (const [ours, theirs] of [
			[set, defaults],
			[defaults, set]
		]) {
			expect(mergeWorkLogs({ ours, theirs, now }).settings?.collectiveSlug).toBe('svelte');
		}
	});

	it('merges invoice details stamped all at once field by field', () => {
		const merged = mergeWorkLogs({
			ours: log({
				invoicing: { ...emptyInvoicing(), name: 'Old', email: 'me@example.com' },
				invoicingUpdatedAt: at(9)
			}),
			theirs: log({
				invoicing: { ...emptyInvoicing(), name: 'New' },
				invoicingFieldsUpdatedAt: { name: at(10) }
			}),
			now
		});
		expect(merged.invoicing).toMatchObject({ name: 'New', email: 'me@example.com' });
		expect(merged.invoicingUpdatedAt).toBeUndefined();
	});

	it('gives the same result whichever copy is ours', () => {
		const a = log({
			entries: [entry('x', at(9), { hours: 1 }), entry('y', at(9))],
			clients: [{ id: 'svelte', name: 'svelte', rate: 40, currency: 'USD', openCollective: true }]
		});
		const b = log({
			// Same timestamp, different content: a tie both devices must break the same way.
			entries: [entry('x', at(9), { hours: 2 })],
			clients: [{ id: 'svelte', name: 'svelte', rate: 40, currency: 'USD', openCollective: true }]
		});
		const ab = mergeWorkLogs({ ours: a, theirs: b, now });
		const ba = mergeWorkLogs({ ours: b, theirs: a, now });
		expect(ab.entries).toEqual(ba.entries);
		expect(sameWorkLog(mergeWorkLogs({ ours: ab, theirs: ba, now }), ab)).toBe(true);
	});

	it('keeps a suggestion hidden on another device, and shown again if logged since', () => {
		const ours = log({ hiddenTasks: [{ text: 'Triage', hidden: false, updatedAt: at(9) }] });
		const theirs = log({
			hiddenTasks: [
				{ text: 'Triage', hidden: true, updatedAt: at(8) },
				{ text: 'Standup', hidden: true, updatedAt: at(8) }
			]
		});
		expect(mergeWorkLogs({ ours, theirs, now }).hiddenTasks).toEqual([
			{ text: 'Triage', hidden: false, updatedAt: at(9) },
			{ text: 'Standup', hidden: true, updatedAt: at(8) }
		]);
	});

	it('forgets deletions after six months', () => {
		const merged = mergeWorkLogs({
			ours: log({ deleted: [{ kind: 'client', id: 'gone', at: '2026-01-01T00:00:00.000Z' }] }),
			theirs: log({}),
			now
		});
		expect(merged.deleted).toEqual([]);
	});

	it('remembers what a restored backup no longer has', () => {
		const current = log({
			entries: [entry('kept', at(9)), entry('dropped', at(9))],
			holidays: [{ date: '2026-07-20', name: '' }]
		});
		const backup = log({ entries: [entry('kept', at(8))] });
		expect(removedBy({ current, next: backup, at: at(12) })).toEqual([
			{ kind: 'entry', id: 'dropped', at: at(12) },
			{ kind: 'holiday', id: '2026-07-20', at: at(12) }
		]);
	});
});

describe('sameWorkLog', () => {
	const log = (ids: string[]): WorkLogData => ({
		...emptyWorkLog(),
		entries: ids.map((id) => ({ id, date: '2026-10-15', clientId: 'zenos', items: [] }))
	});

	it('ignores the order of records, keys and fields never set', () => {
		expect(sameWorkLog(log(['a', 'b']), log(['b', 'a']))).toBe(true);
		expect(sameWorkLog(log([]), { ...log([]), invoicing: undefined, settingsUpdatedAt: {} })).toBe(
			true
		);
	});

	it('sees a record that differs, and the order of what one entry lists', () => {
		expect(sameWorkLog(log(['a']), log(['b']))).toBe(false);
		const items = [
			{ kind: 'task' as const, text: 'One' },
			{ kind: 'task' as const, text: 'Two' }
		];
		const one = log(['a']);
		const other = log(['a']);
		one.entries[0].items = items;
		other.entries[0].items = items.toReversed();
		expect(sameWorkLog(one, other)).toBe(false);
	});
});
