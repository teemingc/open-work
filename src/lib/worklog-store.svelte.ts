import * as v from 'valibot';
import {
	clientTax,
	emptyWorkLog,
	insertionIndex,
	mergeDaysOff,
	workedOn,
	nowIso,
	type FieldStamps,
	carriesOn,
	nameForYear,
	deductionChains,
	WorkLogSchema,
	type Allowance,
	type Client,
	type Deduction,
	type DayOff,
	type Invoice,
	type InvoiceStatus,
	type Invoicing,
	type Submitted,
	type Tombstone,
	type WorkLogData,
	type WorkLogEntry
} from './worklog';
import { addDays } from './format';
import { invoicingStamps, mergeWorkLogs, removedBy, sameWorkLog } from './worklog-merge';
import { DEFAULT_SETTINGS, type Settings } from './settings';

/** Where this browser keeps the work log. */
export interface WorkLogBackend {
	load(): Promise<WorkLogData | undefined>;
	save(data: WorkLogData): Promise<void>;
	/** Delete the log from this browser. */
	clear(): Promise<void>;
	/** Calls back when another tab saves or clears the log. Returns a cleanup function. */
	watch?(onChange: (change: TabChange) => void): () => void;
}

/** What another tab did to the log. */
export type TabChange = 'saved' | 'cleared';

/** Where earlier versions kept the log. Read once, to move it into IndexedDB. */
const LEGACY_STORAGE_KEY = 'invoicer:worklog';
/** Where earlier versions kept hidden suggestions, in this browser only. Read once, into the log. */
const LEGACY_HIDDEN_TASKS_KEY = 'invoicer:hidden-tasks';
const DB_NAME = 'open-work';
const DB_STORE = 'worklog';
const DB_KEY = 'log';

/** Every field of `value` stamped as changed `at`. */
function stampAll(value: object, at: string): FieldStamps {
	return Object.fromEntries(Object.keys(value).map((key) => [key, at]));
}

/** `stamps`, with each field `next` changes from `current` stamped as changed now. */
function restamp({
	current = {},
	next,
	stamps
}: {
	current?: object;
	next: object;
	stamps: FieldStamps;
}): FieldStamps {
	const at = nowIso();
	const before: Record<string, unknown> = { ...current };
	const after: Record<string, unknown> = { ...next };
	const restamped = { ...stamps };
	for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
		if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) restamped[key] = at;
	}
	return restamped;
}
const CHANNEL = 'open-work:worklog';

export class WorkLogParseError extends Error {}

/** Read a backup or stored log, filling in fields added since it was written. */
export function parseWorkLog(json: string): WorkLogData {
	let raw: unknown;
	try {
		raw = JSON.parse(json);
	} catch {
		throw new WorkLogParseError('That file is not JSON.');
	}
	return validateWorkLog(raw);
}

/** A work log read from anywhere, filling in fields added since it was written. */
export function validateWorkLog(raw: unknown): WorkLogData {
	const result = v.safeParse(WorkLogSchema, raw);
	if (!result.success) {
		const issue = result.issues[0];
		const path = issue.path?.map((item) => item.key).join('.');
		throw new WorkLogParseError(
			`That is not a work log backup${path ? ` (${path}: ${issue.message})` : ''}.`
		);
	}
	return result.output;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
	return new Promise((resolve, reject) => {
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
}

let database: Promise<IDBDatabase> | undefined;
let channel: BroadcastChannel | undefined;

/**
 * One channel for telling other tabs about saves and hearing theirs. A channel never receives its
 * own messages, so a tab does not reload its own save over edits made since.
 */
function tabs(): BroadcastChannel {
	channel ??= new BroadcastChannel(CHANNEL);
	return channel;
}

function openDatabase(): Promise<IDBDatabase> {
	database ??= new Promise((resolve, reject) => {
		const req = indexedDB.open(DB_NAME, 1);
		req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE);
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
	return database;
}

/**
 * IndexedDB: no 5MB cap like localStorage, and reads and writes never block the page. The
 * whole log is one record; a year of work is a few hundred kilobytes.
 */
export const indexedDbBackend: WorkLogBackend = {
	async load() {
		const db = await openDatabase();
		const stored = await request(db.transaction(DB_STORE).objectStore(DB_STORE).get(DB_KEY));
		if (stored !== undefined) return validateWorkLog(stored);

		// Move a log from an earlier version, which kept it in localStorage.
		let legacy: string | null = null;
		try {
			legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
		} catch {
			// Storage blocked: nothing to move.
		}
		if (!legacy) return undefined;
		const data = parseWorkLog(legacy);
		await this.save(data);
		localStorage.removeItem(LEGACY_STORAGE_KEY);
		return data;
	},
	async save(data) {
		const db = await openDatabase();
		const transaction = db.transaction(DB_STORE, 'readwrite');
		transaction.objectStore(DB_STORE).put(data, DB_KEY);
		await new Promise<void>((resolve, reject) => {
			transaction.oncomplete = () => resolve();
			transaction.onerror = () => reject(transaction.error);
			transaction.onabort = () => reject(transaction.error);
		});
		tabs().postMessage('saved' satisfies TabChange);
	},
	async clear() {
		const db = await openDatabase();
		const transaction = db.transaction(DB_STORE, 'readwrite');
		transaction.objectStore(DB_STORE).delete(DB_KEY);
		await new Promise<void>((resolve, reject) => {
			transaction.oncomplete = () => resolve();
			transaction.onerror = () => reject(transaction.error);
			transaction.onabort = () => reject(transaction.error);
		});
		try {
			localStorage.removeItem(LEGACY_STORAGE_KEY);
			localStorage.removeItem(LEGACY_HIDDEN_TASKS_KEY);
		} catch {
			// Storage blocked: nothing was kept there.
		}
		tabs().postMessage('cleared' satisfies TabChange);
	},
	watch(onChange) {
		const channel = tabs();
		const listener = (event: MessageEvent<TabChange>) => onChange(event.data);
		channel.addEventListener('message', listener);
		return () => channel.removeEventListener('message', listener);
	}
};

export interface WorkLogDefaults {
	rate: number;
	currency: string;
	/** The collective settings named before each client had its own. */
	collective?: string;
}

/** Starts you off with the collective you invoiced as a client, if settings named one. */
function starterLog({ rate, currency, collective }: WorkLogDefaults): WorkLogData {
	if (!collective) return emptyWorkLog();
	return {
		...emptyWorkLog(),
		clients: [
			{
				id: crypto.randomUUID(),
				name: collective,
				rate,
				currency,
				openCollective: true,
				collective,
				updatedAt: nowIso()
			}
		]
	};
}

/**
 * The work log, saved after every change. Mutate it only through these methods: each one
 * stamps what it changed, and deletions are remembered, so copies on other devices merge.
 */
export class WorkLogStore {
	data: WorkLogData = $state(emptyWorkLog());
	/** Set when the log could not be saved, for example because storage is full. */
	saveError = $state<string | undefined>();
	#backend: WorkLogBackend;
	#listeners: (() => void)[] = [];
	#replacedListeners: (() => void)[] = [];
	/** Saves in the order they were made, so an older one never lands after a newer one. */
	#writes: Promise<void> = Promise.resolve();

	constructor({ backend, data }: { backend: WorkLogBackend; data: WorkLogData }) {
		this.#backend = backend;
		this.data = data;
		// Another tab saved. Merge rather than replace, so an edit made here at the same moment
		// survives, and save the result if it differs, so that tab picks this one's edit up too.
		backend.watch?.(async (change) => {
			// Another tab deleted all data: start over without saving, or the log would come back.
			if (change === 'cleared') {
				this.data = emptyWorkLog();
				return;
			}
			const latest = await backend.load().catch(() => undefined);
			if (!latest) return;
			const merged = mergeWorkLogs({ ours: $state.snapshot(this.data), theirs: latest });
			this.data = merged;
			if (!sameWorkLog(merged, latest)) this.#write();
		});
	}

	/** Calls back after every change you make, for example to sync it elsewhere. */
	onChange(listener: () => void): () => void {
		this.#listeners.push(listener);
		return () => {
			this.#listeners = this.#listeners.filter((other) => other !== listener);
		};
	}

	/** Resolves once every change so far is kept in this browser. */
	saved(): Promise<void> {
		return this.#writes;
	}

	/** Calls back after another copy replaces this one, from Drive or a backup. Returns a cleanup function. */
	onReplace(listener: () => void): () => void {
		this.#replacedListeners.push(listener);
		return () => {
			this.#replacedListeners = this.#replacedListeners.filter((other) => other !== listener);
		};
	}

	#save() {
		this.data.updatedAt = nowIso();
		this.#write();
		for (const listener of this.#listeners) listener();
	}

	/** Keep in this browser without counting as a change of yours. */
	#write() {
		const snapshot = $state.snapshot(this.data);
		// A log this browser could not read back would be replaced with a fresh one on the next visit.
		if (!v.safeParse(WorkLogSchema, snapshot).success) {
			this.saveError = 'That change could not be saved, as the work log would no longer open.';
			return;
		}
		this.#writes = this.#writes
			.then(() => this.#backend.save(snapshot))
			.then(
				() => (this.saveError = undefined),
				(error: unknown) => {
					this.saveError =
						error instanceof Error ? error.message : 'Could not save the work log in this browser.';
				}
			);
	}

	#bury(kind: Tombstone['kind'], id: string) {
		this.data.deleted.push({ kind, id, at: nowIso() });
	}

	/** Logging a hidden task again brings it back to the suggestions. */
	#showTasks(items: WorkLogEntry['items']) {
		const at = nowIso();
		for (const item of items) {
			if (item.kind !== 'task') continue;
			const hidden = this.data.hiddenTasks.find((task) => task.text === item.text && task.hidden);
			if (hidden) Object.assign(hidden, { hidden: false, updatedAt: at });
		}
	}

	/** Leave a task name out of the suggestions, on every device. */
	hideTask(text: string) {
		const updatedAt = nowIso();
		const existing = this.data.hiddenTasks.find((task) => task.text === text);
		if (existing) Object.assign(existing, { hidden: true, updatedAt });
		else this.data.hiddenTasks.push({ text, hidden: true, updatedAt });
		this.#save();
	}

	client(id: string): Client | undefined {
		return this.data.clients.find((client) => client.id === id);
	}

	/* Entries */

	addEntry(entry: Omit<WorkLogEntry, 'id' | 'updatedAt'>): WorkLogEntry {
		const created = { ...entry, id: crypto.randomUUID(), updatedAt: nowIso() };
		this.#showTasks(entry.items);
		this.data.entries.splice(
			insertionIndex({ entries: this.data.entries, entry: created }),
			0,
			created
		);
		this.#save();
		return created;
	}

	updateEntry(entry: WorkLogEntry) {
		const index = this.data.entries.findIndex((other) => other.id === entry.id);
		if (index === -1) return;
		const previous = this.data.entries[index];
		const updated = { ...entry, updatedAt: nowIso() };
		// The form knows nothing of it, so an edit that keeps the day keeps it after midnight.
		if (previous.afterMidnight && previous.date === entry.date && !('afterMidnight' in entry)) {
			updated.afterMidnight = true;
		}
		this.#showTasks(entry.items);
		this.data.entries.splice(index, 1);
		this.data.entries.splice(
			insertionIndex({ entries: this.data.entries, entry: updated }),
			0,
			updated
		);
		this.#save();
	}

	/** Log several entries on another day at once, keeping their times. */
	moveEntries({ ids, date }: { ids: string[]; date: string }) {
		for (const id of ids) {
			const index = this.data.entries.findIndex((other) => other.id === id);
			if (index === -1) continue;
			const [entry] = this.data.entries.splice(index, 1);
			const moved: WorkLogEntry = { ...entry, date, updatedAt: nowIso() };
			delete moved.afterMidnight;
			this.data.entries.splice(
				insertionIndex({ entries: this.data.entries, entry: moved }),
				0,
				moved
			);
		}
		this.#save();
	}

	/**
	 * Count entries toward the day before the one they were worked on, as part of a late night, or
	 * put them back on that day. Their times and the calendar day they show stay the same.
	 */
	countTowardDayBefore({ ids, dayBefore }: { ids: string[]; dayBefore: boolean }) {
		for (const id of ids) {
			const index = this.data.entries.findIndex((other) => other.id === id);
			if (index === -1) continue;
			const [entry] = this.data.entries.splice(index, 1);
			const day = workedOn(entry);
			const moved: WorkLogEntry = { ...entry, date: day, updatedAt: nowIso() };
			delete moved.afterMidnight;
			if (dayBefore && entry.start) {
				moved.date = addDays(day, -1);
				moved.afterMidnight = true;
			}
			this.data.entries.splice(
				insertionIndex({ entries: this.data.entries, entry: moved }),
				0,
				moved
			);
		}
		this.#save();
	}

	removeEntry(id: string) {
		const index = this.data.entries.findIndex((entry) => entry.id === id);
		if (index === -1) return;
		this.data.entries.splice(index, 1);
		this.#bury('entry', id);
		this.#save();
	}

	/** Add items to that day's untimed entry for the client, creating it if needed. */
	addItems({ date, clientId, items }: Pick<WorkLogEntry, 'date' | 'clientId' | 'items'>): void {
		const existing = this.data.entries.find(
			(other) => other.date === date && other.clientId === clientId && !other.start && !other.hours
		);
		this.#showTasks(items);
		if (existing) {
			existing.items.push(...items);
			existing.updatedAt = nowIso();
		} else {
			const entry = { id: crypto.randomUUID(), date, clientId, items, updatedAt: nowIso() };
			this.data.entries.splice(insertionIndex({ entries: this.data.entries, entry }), 0, entry);
		}
		this.#save();
	}

	/* Clients */

	addClient(client: Omit<Client, 'id' | 'updatedAt'>): Client {
		const created = { ...client, id: crypto.randomUUID(), updatedAt: nowIso() };
		this.data.clients.push(created);
		this.#save();
		return created;
	}

	/**
	 * Gives Open Collective clients without a collective the one settings named for every
	 * invoice, before each client had its own.
	 */
	adoptCollective(collective: string) {
		const at = nowIso();
		const orphans = this.data.clients.filter(
			(client) => client.openCollective && !client.collective
		);
		for (const client of orphans) Object.assign(client, { collective, updatedAt: at });
		if (orphans.length > 0) this.#save();
	}

	updateClient(client: Client) {
		const index = this.data.clients.findIndex((other) => other.id === client.id);
		if (index === -1) return;
		const before = clientTax(this.data.clients[index]);
		if (JSON.stringify(before) !== JSON.stringify(clientTax(client))) {
			// Invoices sent before they kept their own VAT went out with the one that changes now.
			for (const invoice of this.data.invoices) {
				if (invoice.clientId !== client.id || invoice.status === 'draft' || invoice.tax) continue;
				Object.assign(invoice, { tax: $state.snapshot(before), updatedAt: nowIso() });
			}
		}
		this.data.clients[index] = { ...client, updatedAt: nowIso() };
		this.#save();
	}

	/** Only clients without logged time can go, so no entry loses its client. */
	removeClient(id: string): boolean {
		if (this.data.entries.some((entry) => entry.clientId === id)) return false;
		const index = this.data.clients.findIndex((client) => client.id === id);
		if (index !== -1) {
			this.data.clients.splice(index, 1);
			this.#bury('client', id);
		}
		this.#save();
		return true;
	}

	/* Invoices */

	invoice(id: string): Invoice | undefined {
		return this.data.invoices.find((invoice) => invoice.id === id);
	}

	/** Add an invoice, or replace the one with its id. */
	saveInvoice(invoice: Omit<Invoice, 'id' | 'updatedAt'> & { id?: string }): Invoice {
		const saved = { ...invoice, id: invoice.id ?? crypto.randomUUID(), updatedAt: nowIso() };
		const index = this.data.invoices.findIndex((other) => other.id === saved.id);
		if (index !== -1) this.data.invoices.splice(index, 1);
		const at = this.data.invoices.findIndex((other) => other.startDate > saved.startDate);
		this.data.invoices.splice(at === -1 ? this.data.invoices.length : at, 0, saved);
		this.#save();
		return saved;
	}

	/** Move an invoice on to sent or paid, noting the day, or back to an earlier status. */
	/** `dueOn` is kept from when the invoice is first sent, so later payment days leave it be. */
	setInvoiceStatus({
		id,
		status,
		on,
		dueOn,
		paidAmount
	}: {
		id: string;
		status: InvoiceStatus;
		on: string;
		dueOn?: string;
		/** What arrived, for a paid invoice. */
		paidAmount?: number;
	}) {
		const invoice = this.invoice(id);
		if (!invoice) return;
		const client = this.client(invoice.clientId);
		invoice.tax =
			status === 'draft'
				? undefined
				: (invoice.tax ?? (client && $state.snapshot(clientTax(client))));
		invoice.status = status;
		invoice.sentOn = status === 'draft' ? undefined : (invoice.sentOn ?? on);
		invoice.dueOn = status === 'draft' ? undefined : (invoice.dueOn ?? dueOn);
		invoice.paidOn = status === 'paid' ? (invoice.paidOn ?? on) : undefined;
		invoice.paidAmount = status === 'paid' ? (paidAmount ?? invoice.paidAmount) : undefined;
		invoice.updatedAt = nowIso();
		this.#save();
	}

	removeInvoice(id: string) {
		const index = this.data.invoices.findIndex((invoice) => invoice.id === id);
		if (index === -1) return;
		this.data.invoices.splice(index, 1);
		this.#bury('invoice', id);
		this.#save();
	}

	/** Keep the end of the period an expense covers, for one whose title does not say. */
	rememberSubmitted(submitted: Omit<Submitted, 'updatedAt'>) {
		this.data.submitted.push({ ...submitted, updatedAt: nowIso() });
		this.#save();
	}

	/* Settings */

	/** Your settings, or the defaults before you have any. */
	get settings(): Settings {
		return this.data.settings ?? DEFAULT_SETTINGS;
	}

	setSettings(settings: Settings) {
		this.data.settingsUpdatedAt = restamp({
			current: this.data.settings,
			next: settings,
			stamps: this.data.settingsUpdatedAt ?? {}
		});
		this.data.settings = settings;
		this.#save();
	}

	/* Schedule */

	setSchedule({ hoursPerDay, exchange }: Pick<WorkLogData, 'hoursPerDay' | 'exchange'>) {
		this.data.hoursPerDay = hoursPerDay;
		this.data.exchange = exchange;
		this.data.scheduleUpdatedAt = nowIso();
		this.#save();
	}

	/* Days off and deductions */

	setAllowance(allowance: Allowance | undefined) {
		this.data.allowance = allowance;
		this.data.allowanceUpdatedAt = nowIso();
		this.#save();
	}

	setReplaceHolidays(replace: boolean) {
		this.data.replaceHolidays = replace;
		this.data.replaceHolidaysUpdatedAt = nowIso();
		this.#save();
	}

	/** A new deduction, taken after the others. */
	addDeduction(deduction: Omit<Deduction, 'id' | 'updatedAt' | 'order'>): Deduction {
		const order = Math.max(0, ...this.data.deductions.map((other) => other.order + 1));
		const created = { ...deduction, order, id: crypto.randomUUID(), updatedAt: nowIso() };
		this.data.deductions.push(created);
		this.#save();
		return created;
	}

	updateDeduction(deduction: Deduction) {
		const index = this.data.deductions.findIndex((other) => other.id === deduction.id);
		if (index === -1) return;
		this.data.deductions[index] = { ...deduction, updatedAt: nowIso() };
		this.#save();
	}

	/** Rename a deduction in every year, with each year's own in a name that has one. */
	renameDeduction({ id, name }: { id: string; name: string }) {
		const chain = this.#deductionChains().find((chain) => chain.some((one) => one.id === id));
		if (!chain) return;
		const updatedAt = nowIso();
		for (const deduction of chain) {
			const year = chain.length > 1 ? (deduction.fromYear ?? deduction.toYear) : undefined;
			Object.assign(deduction, {
				name: year === undefined ? name : nameForYear({ name, year }),
				updatedAt
			});
		}
		this.#save();
	}

	/**
	 * Swap a deduction, in all its years, with the one before (-1) or after (1) it, so it is taken
	 * earlier or later.
	 */
	moveDeduction({ id, by }: { id: string; by: -1 | 1 }) {
		const chains = this.#deductionChains();
		const index = chains.findIndex((chain) => chain.some((deduction) => deduction.id === id));
		const other = chains[index + by];
		if (index === -1 || !other) return;
		[chains[index], chains[index + by]] = [other, chains[index]];
		this.#renumberDeductions(chains.flat());
		this.#save();
	}

	/**
	 * Change a deduction from `year` on: it ends the year before, unless it already ended, and a copy
	 * to edit is taken in its place. A year in its name becomes the new one.
	 */
	changeDeductionFrom({ id, year }: { id: string; year: number }): Deduction | undefined {
		const ordered = this.#deductionChains().flat();
		const index = ordered.findIndex((deduction) => deduction.id === id);
		const earlier = ordered[index];
		if (!earlier) return;
		const later: Deduction = {
			...$state.snapshot(earlier),
			id: crypto.randomUUID(),
			updatedAt: nowIso(),
			name: nameForYear({ name: earlier.name, year }),
			fromYear: year,
			toYear: undefined
		};
		if (earlier.toYear === undefined) {
			Object.assign(earlier, { toYear: year - 1, updatedAt: nowIso() });
		}
		this.data.deductions.push(later);
		this.#renumberDeductions(ordered.toSpliced(index + 1, 0, later));
		this.#save();
		return later;
	}

	#deductionChains(): Deduction[][] {
		return deductionChains(this.data.deductions);
	}

	/** Renumbered in place, so equal orders from older copies come apart too. */
	#renumberDeductions(ordered: Deduction[]) {
		const at = nowIso();
		ordered.forEach((deduction, position) => {
			const stored = this.data.deductions.find((one) => one.id === deduction.id)!;
			if (stored.order !== position) Object.assign(stored, { order: position, updatedAt: at });
		});
	}

	/** Remove a deduction. One it took over from goes on in its place, as if never changed. */
	removeDeduction(id: string) {
		const index = this.data.deductions.findIndex((deduction) => deduction.id === id);
		if (index === -1) return;
		const [later] = this.data.deductions.splice(index, 1);
		const earlier = this.data.deductions.find((other) => carriesOn({ earlier: other, later }));
		if (earlier) Object.assign(earlier, { toYear: later.toYear, updatedAt: nowIso() });
		this.#bury('deduction', id);
		this.#save();
	}

	/* Invoices by email */

	setInvoicing(invoicing: Invoicing) {
		this.data.invoicingFieldsUpdatedAt = restamp({
			current: this.data.invoicing,
			next: invoicing,
			stamps: invoicingStamps(this.data)
		});
		this.data.invoicingUpdatedAt = undefined;
		this.data.invoicing = invoicing;
		this.#save();
	}

	#stampDays(days: DayOff[]): DayOff[] {
		const updatedAt = nowIso();
		return days.map((day) => ({ ...day, updatedAt }));
	}

	addHolidays(days: DayOff[]): number {
		const added = mergeDaysOff({ list: this.data.holidays, days: this.#stampDays(days) });
		this.#save();
		return added;
	}

	updateHoliday({ index, day }: { index: number; day: DayOff }) {
		const list = this.data.holidays;
		const [previous] = list.splice(index, 1);
		if (previous && previous.date !== day.date) this.#bury('holiday', previous.date);
		mergeDaysOff({ list, days: this.#stampDays([day]) });
		this.#save();
	}

	removeHoliday(date: string) {
		const index = this.data.holidays.findIndex((day) => day.date === date);
		if (index === -1) return;
		this.data.holidays.splice(index, 1);
		this.#bury('holiday', date);
		this.#save();
	}

	/* Backups and sync */

	/** Take a copy merged with another device's, without counting it as a change of yours. */
	adopt(data: WorkLogData) {
		this.data = data;
		this.#write();
		for (const listener of this.#replacedListeners) listener();
	}

	/** Delete the log from this browser, after any saves still on their way. */
	async forget(): Promise<void> {
		this.data = emptyWorkLog();
		const cleared = this.#writes.then(() => this.#backend.clear());
		this.#writes = cleared.catch(() => {});
		await cleared;
	}

	/**
	 * Replace everything with a backup. The backup counts as the newest change, so it also
	 * replaces what other devices have when they sync.
	 */
	restore(backup: WorkLogData) {
		const at = nowIso();
		const stamp = <T extends object>(record: T): T => ({ ...record, updatedAt: at });
		const gone = removedBy({ current: $state.snapshot(this.data), next: backup, at });
		this.data = {
			...backup,
			entries: backup.entries.map(stamp),
			clients: backup.clients.map(stamp),
			holidays: backup.holidays.map(stamp),
			invoices: backup.invoices.map(stamp),
			deductions: backup.deductions.map(stamp),
			hiddenTasks: backup.hiddenTasks.map(stamp),
			submitted: backup.submitted.map(stamp),
			scheduleUpdatedAt: at,
			invoicingUpdatedAt: undefined,
			invoicingFieldsUpdatedAt: backup.invoicing && stampAll(backup.invoicing, at),
			allowanceUpdatedAt: at,
			replaceHolidaysUpdatedAt: at,
			// A backup from before settings were in the log keeps the ones you have.
			settings: backup.settings ?? this.data.settings,
			settingsUpdatedAt: backup.settings
				? stampAll(backup.settings, at)
				: this.data.settingsUpdatedAt,
			deleted: [...backup.deleted, ...gone]
		};
		this.#save();
		for (const listener of this.#replacedListeners) listener();
	}
}

/** Move suggestions hidden by an earlier version, which kept them in this browser only. */
function moveHiddenTasks(store: WorkLogStore) {
	try {
		const stored: unknown = JSON.parse(localStorage.getItem(LEGACY_HIDDEN_TASKS_KEY) ?? '[]');
		if (Array.isArray(stored)) {
			for (const text of stored) if (typeof text === 'string') store.hideTask(text);
		}
		localStorage.removeItem(LEGACY_HIDDEN_TASKS_KEY);
	} catch {
		// Blocked or unreadable storage: nothing to move.
	}
}

let opening: Promise<WorkLogStore> | undefined;

/**
 * The one work log for this browser, opened on first use. Pages open it in their `load`, so
 * it is ready before anything renders and no edit can land before the saved log is read.
 */
export function openWorkLog(defaults: () => Promise<WorkLogDefaults>): Promise<WorkLogStore> {
	opening ??= (async () => {
		// Ask the browser not to clear the log to free space.
		void navigator.storage?.persist?.();
		let data: WorkLogData | undefined;
		let unreadable = false;
		try {
			data = await indexedDbBackend.load();
		} catch (error) {
			unreadable = true;
			console.error('Could not read the saved work log', error);
		}
		const store = new WorkLogStore({
			backend: indexedDbBackend,
			data: data ?? starterLog(await defaults())
		});
		// A log that could not be read stays as it is until you change something, so it can be recovered.
		if (!data && !unreadable) store.adopt(store.data);
		moveHiddenTasks(store);
		return store;
	})();
	return opening;
}

/** Delete the work log kept in this browser, whether or not this tab has opened it. */
export async function forgetWorkLog(): Promise<void> {
	if (opening) await (await opening).forget();
	else await indexedDbBackend.clear();
}
