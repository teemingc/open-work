import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from './settings';
import { emptyWorkLog, type WorkLogData } from './worklog';
import { validateWorkLog, WorkLogStore } from './worklog-store.svelte';

const drive = vi.hoisted(() => ({
	file: null as { json: string; version: string } | null,
	email: 'me@example.com',
	pushes: 0,
	pushMonthFile: async () => {}
}));

vi.mock('./drive.remote', () => ({
	getDriveStatus: async () => ({ available: true, account: { email: drive.email, name: 'Me' } }),
	pullWorkLog: async () => drive.file,
	pushWorkLog: async ({ json }: { json: string }) => {
		drive.file = { json, version: String(++drive.pushes) };
		return { conflict: false };
	},
	pushMonthFile: () => drive.pushMonthFile(),
	removeMonthFile: async () => {}
}));

const at = '2026-10-01T00:00:00.000Z';
const client = { id: 'zenos', name: 'Zenos', rate: 40, currency: 'USD', updatedAt: at };
const entry = { date: '2026-10-15', clientId: 'zenos', start: '09:00', end: '10:00', items: [] };

function openStore(partial: Partial<WorkLogData> = {}) {
	return new WorkLogStore({
		backend: { load: async () => undefined, save: async () => {}, clear: async () => {} },
		data: validateWorkLog({
			...emptyWorkLog(),
			clients: [client],
			settings: DEFAULT_SETTINGS,
			...partial
		})
	});
}

/** A page load of its own, which asks again who is signed in. */
async function openSync(store: WorkLogStore) {
	vi.resetModules();
	const { DriveSync } = await import('./drive-sync.svelte');
	return new DriveSync(store);
}

const inDrive = () => JSON.parse(drive.file!.json) as WorkLogData;

beforeEach(() => {
	const kept = new Map<string, string>();
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => kept.get(key) ?? null,
		setItem: (key: string, value: string) => void kept.set(key, value),
		removeItem: (key: string) => void kept.delete(key)
	});
	Object.assign(drive, {
		file: null,
		email: 'me@example.com',
		pushes: 0,
		pushMonthFile: async () => {}
	});
});

describe('DriveSync', () => {
	it('uploads nothing when nothing changed', async () => {
		const sync = await openSync(openStore());
		await sync.start();
		await sync.syncNow();
		await sync.syncNow();
		expect(drive.pushes).toBe(1);
	});

	it('uploads an edit made while the month summary was being saved', async () => {
		let finish = () => {};
		const held = new Promise<void>((resolve) => (finish = resolve));
		const started = new Promise<void>((resolve) => {
			drive.pushMonthFile = () => {
				resolve();
				return held;
			};
		});
		const store = openStore({ settings: { ...DEFAULT_SETTINGS, monthFile: true } });
		const sync = await openSync(store);
		const first = sync.start();
		await started;
		store.addEntry(entry);
		const asked = sync.syncNow();
		finish();
		await Promise.all([first, asked]);
		expect(inDrive().entries).toHaveLength(1);
		expect(sync.state).toBe('synced');
	});
});

describe('signing in with another Google account', () => {
	async function syncedThenSwitched(edit: boolean) {
		const store = openStore();
		const before = await openSync(store);
		store.addEntry(entry);
		await before.start();
		before.stop();
		// An edit is told apart by when it was made, in milliseconds.
		await new Promise((resolve) => setTimeout(resolve, 5));
		if (edit) store.addEntry({ ...entry, date: '2026-10-16' });
		drive.file = null;
		drive.email = 'other@example.com';
		const sync = await openSync(store);
		await sync.start();
		return { store, sync };
	}

	it('gives that account its own log when everything here was saved', async () => {
		const { store, sync } = await syncedThenSwitched(false);
		expect(sync.state).toBe('synced');
		expect(store.data.entries).toHaveLength(0);
	});

	it('asks before replacing changes that were never saved', async () => {
		const { store, sync } = await syncedThenSwitched(true);
		expect(sync.state).toBe('other-account');
		expect(sync.previousAccount).toBe('me@example.com');
		expect(store.data.entries).toHaveLength(2);
		expect(drive.file).toBeNull();

		await sync.replaceLog();
		expect(sync.state).toBe('synced');
		expect(store.data.entries).toHaveLength(0);
	});
});
