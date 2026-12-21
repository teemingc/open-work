import type { Page } from '@playwright/test';
import type { WorkLogData } from '../src/lib/worklog';

/** Puts the log in IndexedDB, where the page that opens next reads it from. */
export function seed(page: Page, log: WorkLogData) {
	return page.evaluate(async (log) => {
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			const request = indexedDB.open('open-work', 1);
			request.onupgradeneeded = () => request.result.createObjectStore('worklog');
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
		await new Promise<void>((resolve, reject) => {
			const transaction = db.transaction('worklog', 'readwrite');
			transaction.objectStore('worklog').put(log, 'log');
			transaction.oncomplete = () => resolve();
			transaction.onerror = () => reject(transaction.error);
		});
		db.close();
	}, log);
}
