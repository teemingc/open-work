import { describe, expect, it, vi } from 'vitest';
import { emptyWorkLog, type WorkLogData } from './worklog';
import {
	validateWorkLog,
	WorkLogStore,
	type TabChange,
	type WorkLogBackend
} from './worklog-store.svelte';

const at = '2026-10-01T00:00:00.000Z';
const entry = (id: string) => ({
	id,
	date: '2026-10-15',
	clientId: 'zenos',
	items: [],
	updatedAt: at
});

function log(partial: Partial<WorkLogData>): WorkLogData {
	return validateWorkLog({ ...emptyWorkLog(), ...partial });
}

/** What every tab shares: one stored log, and the word that it was saved. */
function browser(stored: WorkLogData) {
	let disk = structuredClone(stored);
	const tabs: { id: number; hear: (change: TabChange) => void }[] = [];
	const save = vi.fn();
	const open = (id: number) => {
		const backend: WorkLogBackend = {
			load: async () => validateWorkLog(structuredClone(disk)),
			save: async (data) => {
				disk = structuredClone(data);
				save();
				for (const tab of tabs) if (tab.id !== id) setTimeout(() => tab.hear('saved'));
			},
			clear: async () => {},
			watch: (hear) => {
				tabs.push({ id, hear });
				return () => {};
			}
		};
		return new WorkLogStore({ backend, data: structuredClone(stored) });
	};
	return { open, save };
}

describe('two tabs', () => {
	it('settle after an edit in one rather than saving back and forth', async () => {
		vi.useFakeTimers();
		try {
			const { open, save } = browser(
				log({
					clients: [{ id: 'zenos', name: 'Zenos', rate: 40, currency: 'USD', updatedAt: at }],
					// Neither has a start, so nothing but the order they were logged in tells them apart.
					entries: [entry('a'), entry('b')]
				})
			);
			const one = open(1);
			const two = open(2);
			one.updateEntry({ ...one.data.entries[0], start: '09:00', end: '10:00' });
			one.updateEntry({ ...one.data.entries[0], start: undefined, end: undefined });
			await vi.advanceTimersByTimeAsync(1000);
			const settled = save.mock.calls.length;
			await vi.advanceTimersByTimeAsync(1000);
			expect(save.mock.calls.length).toBe(settled);
			expect(settled).toBeLessThan(5);
			expect(two.data.entries.find((other) => other.id === 'a')?.updatedAt).toBe(
				one.data.entries.find((other) => other.id === 'a')?.updatedAt
			);
		} finally {
			vi.useRealTimers();
		}
	});
});
