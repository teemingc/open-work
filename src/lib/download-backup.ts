import { downloadJson } from '#lib/download.js';
import { exportSettingsBackup } from '#lib/settings.js';
import type { WorkLogStore } from '#lib/worklog-store.svelte.js';

/** Downloads a backup of the work log, your settings or both. */
export function downloadBackup({
	store,
	parts
}: {
	store: WorkLogStore;
	parts: { workLog: boolean; settings: boolean };
}) {
	const date = new Date().toISOString().slice(0, 10);
	if (!parts.workLog) {
		downloadJson({
			text: exportSettingsBackup(store.settings),
			name: `open-work-settings-${date}.json`
		});
		return;
	}
	const { settings, settingsUpdatedAt, ...workLog } = store.data;
	const data = {
		...workLog,
		// A backup is a plain file that gets copied about, so it holds no way into your GitHub.
		...(parts.settings &&
			settings && { settings: { ...settings, githubToken: '' }, settingsUpdatedAt })
	};
	downloadJson({
		text: JSON.stringify(data, null, '\t'),
		name: `open-work-${parts.settings ? 'backup' : 'work-log'}-${date}.json`
	});
}
