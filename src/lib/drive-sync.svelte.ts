import { isHttpError } from '@sveltejs/kit';
import {
	getDriveStatus,
	pullWorkLog,
	pushMonthFile,
	pushWorkLog,
	removeMonthFile,
	type DriveStatus
} from './drive.remote';
import { monthFileToday } from './month-file';
import { parseWorkLog, type WorkLogStore } from './worklog-store.svelte';
import { mergeWorkLogs, sameWorkLog } from './worklog-merge';
import { emptyWorkLog, type WorkLogData } from './worklog';

/** Wait this long after a change before syncing, so a burst of edits is one upload. */
const PUSH_DELAY_MS = 1500;

/** Give up after this many saves lost to another device saving at the same moment. */
const MAX_CONFLICTS = 5;

const ACCOUNT_KEY = 'open-work:drive-account';

/** The Google account this browser's work log was last synced with. */
function syncedAccount(): string | undefined {
	try {
		return localStorage.getItem(ACCOUNT_KEY) ?? undefined;
	} catch {
		return undefined;
	}
}

function rememberSyncedAccount(email: string) {
	try {
		localStorage.setItem(ACCOUNT_KEY, email);
	} catch {
		// Storage blocked: the next sign-in merges as if it were the first.
	}
}

const SAVED_KEY = 'open-work:drive-saved';

/** Whether Drive has every change in `data`, so replacing it here loses nothing. */
function savedToDrive(data: WorkLogData): boolean {
	try {
		return localStorage.getItem(SAVED_KEY) === (data.updatedAt ?? '');
	} catch {
		return false;
	}
}

function rememberSavedToDrive(data: WorkLogData) {
	try {
		localStorage.setItem(SAVED_KEY, data.updatedAt ?? '');
	} catch {
		// Storage blocked: so is which account it was, so nothing gets replaced.
	}
}

const LINKED_KEY = 'open-work:drive-linked';

/**
 * Whether this browser's work log was syncing with Drive when it was last open, and nobody signed
 * out since. Signed out with this set, the sign-in ran out by itself.
 */
function wasLinked(): boolean {
	try {
		return localStorage.getItem(LINKED_KEY) !== null;
	} catch {
		return false;
	}
}

function rememberLinked(linked: boolean) {
	try {
		if (linked) localStorage.setItem(LINKED_KEY, '1');
		else localStorage.removeItem(LINKED_KEY);
	} catch {
		// Storage blocked: a sign-in that runs out reads as never having signed in.
	}
}

const MONTH_FILE_KEY = 'open-work:month-file';

/** The month summary this browser last saved to Drive, or `undefined` when it saved none. */
function savedMonthFile(): string | undefined {
	try {
		return localStorage.getItem(MONTH_FILE_KEY) ?? undefined;
	} catch {
		return undefined;
	}
}

function rememberMonthFile(json: string | undefined) {
	try {
		if (json === undefined) localStorage.removeItem(MONTH_FILE_KEY);
		else localStorage.setItem(MONTH_FILE_KEY, json);
	} catch {
		// storage blocked so the summary is saved again on the next sync
	}
}

/** The Google account signed in here: `null` when none, `undefined` until known. */
const google = $state<{ account: DriveStatus['account'] | undefined }>({ account: undefined });
let statusRequest: Promise<DriveStatus> | undefined;

/** Whether Google sign-in is set up here, and for whom. Asked once per page load. */
function driveStatus(): Promise<DriveStatus> {
	statusRequest ??= getDriveStatus().catch((error) => {
		statusRequest = undefined;
		throw error;
	});
	return statusRequest;
}

/** Find out who is signed in to Google, for pages that do not sync, such as the header. */
export function loadGoogleAccount() {
	driveStatus().then(
		({ account }) => (google.account ??= account),
		() => {}
	);
}

/** The Google account signed in here, once `loadGoogleAccount` or a sync has found out. */
export function googleAccount(): DriveStatus['account'] | undefined {
	return google.account;
}

export type SyncState =
	'checking' | 'unavailable' | 'signed-out' | 'syncing' | 'synced' | 'other-account' | 'error';

/** Another account is signed in, and its log would replace changes the last one's never got. */
class OtherAccountError extends Error {}

/**
 * Keeps the work log in the signed-in user's Google Drive. This browser's copy stays the one you
 * edit, so the app works offline and instantly; each sync merges it with Drive's record by record.
 */
export class DriveSync {
	state = $state<SyncState>('checking');
	get account(): DriveStatus['account'] {
		return google.account ?? null;
	}
	set account(account: DriveStatus['account']) {
		google.account = account;
	}
	error = $state<string | undefined>();
	/**
	 * The sign-in ran out, so only signing in again gets syncing going: Google refused it during a
	 * sync, or this browser was syncing when last open and now finds nobody signed in. Not set when
	 * the log was never synced from here or someone signed out, which is `signed-out` alone.
	 */
	expired = $state(false);
	/** Whose log this is, while `other-account` waits for `replaceLog` or the right account. */
	previousAccount = $state<string | undefined>();
	/** When the last sync finished, in milliseconds. */
	lastSynced = $state<number | undefined>();
	/** Why the month's summary file could not be saved, while the work log itself synced. */
	monthFileError = $state<string | undefined>();
	/** A sign-in from before the summary file existed cannot make it. */
	monthFileNeedsSignIn = $state(false);

	#store: WorkLogStore;
	#timer: ReturnType<typeof setTimeout> | undefined;
	#stopListening: (() => void) | undefined;

	constructor(store: WorkLogStore) {
		this.#store = store;
	}

	async start() {
		this.state = 'checking';
		let status: DriveStatus;
		try {
			status = await driveStatus();
		} catch {
			this.state = 'unavailable';
			return;
		}
		this.account = status.account;
		if (!status.available) {
			this.state = 'unavailable';
			return;
		}
		if (!status.account) {
			this.state = 'signed-out';
			this.expired = wasLinked();
			return;
		}
		this.#stopListening ??= this.#store.onChange(() => this.#schedulePush());
		await this.syncNow();
	}

	/** Runs one sync at a time; a change made during a sync queues one more. */
	#running: Promise<void> | undefined;
	#again = false;
	/** Whether you agreed to lose the changes the last account's Drive never got. */
	#replace = false;

	/**
	 * Merge with the copy in Drive: save what other devices changed here, and upload what this
	 * one changed. Nothing is overwritten, so edits made on two devices both survive.
	 */
	async syncNow() {
		if (this.#running) {
			this.#again = true;
			return this.#running;
		}
		this.#running = this.#attempt(async () => {
			let conflicts = 0;
			do {
				this.#again = false;
				const email = this.account?.email;
				const remote = await pullWorkLog();
				const theirs = remote ? parseWorkLog(remote.json) : null;
				const ours = $state.snapshot(this.#store.data);
				// This browser's log belongs to whoever last synced it. Another account gets its own
				// log instead, so nothing from the last person who signed in here reaches their Drive.
				const previous = syncedAccount();
				const switched = previous !== undefined && previous !== email;
				if (switched && !this.#replace && !savedToDrive(ours)) {
					this.previousAccount = previous;
					throw new OtherAccountError(
						`Changes in this browser were never saved to ${previous}’s Google Drive.`
					);
				}
				const merged = switched
					? (theirs ?? emptyWorkLog())
					: theirs
						? mergeWorkLogs({ ours, theirs })
						: ours;
				if (!sameWorkLog(merged, ours)) this.#store.adopt(merged);
				if (!theirs || !sameWorkLog(merged, theirs)) {
					const { conflict } = await pushWorkLog({
						json: JSON.stringify(merged),
						expected: remote?.version ?? null
					});
					// Another device saved in between: pull its changes and merge again.
					if (conflict) {
						if (++conflicts > MAX_CONFLICTS)
							throw new Error('Google Drive kept changing. Try again.');
						this.#again = true;
						continue;
					}
				}
				if (email) rememberSyncedAccount(email);
				rememberSavedToDrive(merged);
				this.#replace = false;
				rememberLinked(true);
				// In the loop, as a change made while it saves has to be uploaded too.
				await this.#syncMonthFile();
			} while (this.#again);
		}).finally(() => (this.#running = undefined));
		return this.#running;
	}

	/** Take the signed-in account's log in place of this one, losing the changes never saved. */
	replaceLog() {
		this.#replace = true;
		return this.syncNow();
	}

	/** A failure here leaves the work log synced. */
	async #syncMonthFile() {
		const saved = savedMonthFile();
		try {
			if (this.#store.settings.monthFile) {
				const json = JSON.stringify(monthFileToday($state.snapshot(this.#store.data)));
				if (json !== saved) {
					await pushMonthFile(json);
					rememberMonthFile(json);
				}
			} else if (saved !== undefined) {
				await removeMonthFile();
				rememberMonthFile(undefined);
			}
			this.monthFileError = undefined;
			this.monthFileNeedsSignIn = false;
		} catch (err) {
			this.monthFileNeedsSignIn = isHttpError(err, 403);
			this.monthFileError = isHttpError(err)
				? err.body.message
				: 'Could not save the summary file.';
		}
	}

	#schedulePush() {
		clearTimeout(this.#timer);
		this.#timer = setTimeout(() => void this.syncNow(), PUSH_DELAY_MS);
	}

	async #attempt(work: () => Promise<unknown>) {
		this.state = 'syncing';
		try {
			await work();
			this.state = 'synced';
			this.error = undefined;
			this.expired = false;
			this.lastSynced = Date.now();
		} catch (err) {
			this.state = err instanceof OtherAccountError ? 'other-account' : 'error';
			this.expired = isHttpError(err, 401);
			this.error = isHttpError(err)
				? err.body.message
				: err instanceof Error
					? err.message
					: 'Could not reach Google Drive.';
		}
	}

	/** Hold off syncing and wait out one under way, so nothing is saved while the copy in Drive is deleted. */
	async pause() {
		clearTimeout(this.#timer);
		this.#stopListening?.();
		this.#stopListening = undefined;
		await this.#running;
	}

	/** Sync again after `pause`, saving any change made meanwhile. */
	resume() {
		if (!this.account) return;
		this.#stopListening ??= this.#store.onChange(() => this.#schedulePush());
		void this.syncNow();
	}

	/** Stop syncing, after signing out. The work log stays in this browser. */
	stop() {
		clearTimeout(this.#timer);
		this.#stopListening?.();
		this.#stopListening = undefined;
		this.account = null;
		this.state = 'signed-out';
		this.expired = false;
		this.#replace = false;
		rememberLinked(false);
	}
}

let sync: DriveSync | undefined;

/** The one Drive sync for this browser's work log, started on first use. */
export function driveSync(store: WorkLogStore): DriveSync {
	if (!sync) {
		sync = new DriveSync(store);
		void sync.start();
	}
	return sync;
}

/** Stop syncing and forget which Google account this browser's work log belonged to. */
export function forgetDriveSync() {
	sync?.stop();
	google.account = null;
	rememberMonthFile(undefined);
	try {
		localStorage.removeItem(ACCOUNT_KEY);
		localStorage.removeItem(SAVED_KEY);
	} catch {
		// Storage blocked: nothing was remembered.
	}
}
