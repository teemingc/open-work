/**
 * The work log's copy in the user's Google Drive: one JSON file in the app data folder, which
 * only this app can see. And, when asked for, a small summary of the month in My Drive, where
 * other apps the user connects to their Drive can read it.
 * @see https://developers.google.com/workspace/drive/api/guides/appdata
 */

const FILES = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const FILE_NAME = 'work-log.json';
/** Plain text holding JSON: apps that read Drive take `text/*` and not all take `application/json`. */
export const MONTH_FILE_NAME = 'open-work-month.txt';

export class DriveError extends Error {
	status: number;

	constructor(message: string, status: number) {
		super(message);
		this.status = status;
	}
}

export interface DriveFile {
	id: string;
	modifiedTime: string;
}

async function drive(token: string, url: string, init: RequestInit = {}): Promise<Response> {
	const response = await fetch(url, {
		...init,
		headers: { ...init.headers, authorization: `Bearer ${token}` }
	});
	if (response.ok) return response;
	const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
	throw new DriveError(
		body?.error?.message ?? `Google Drive returned an error (${response.status}).`,
		response.status
	);
}

function listWorkLogs(token: string): Promise<DriveFile[]> {
	const url = new URL(FILES);
	url.searchParams.set('spaces', 'appDataFolder');
	url.searchParams.set('q', `name = '${FILE_NAME}' and trashed = false`);
	url.searchParams.set('fields', 'files(id,modifiedTime)');
	url.searchParams.set('orderBy', 'modifiedTime desc');
	return drive(token, url.toString())
		.then((response) => response.json())
		.then((body) => (body as { files: DriveFile[] }).files);
}

export async function findWorkLog(token: string): Promise<DriveFile | undefined> {
	return (await listWorkLogs(token))[0];
}

/** Delete every copy of the work log, so none is left to sync back. */
export async function deleteWorkLog(token: string): Promise<void> {
	for (const { id } of await listWorkLogs(token)) {
		await drive(token, `${FILES}/${id}`, { method: 'DELETE' });
	}
}

export async function readWorkLog(token: string, id: string): Promise<string> {
	return (await drive(token, `${FILES}/${id}?alt=media`)).text();
}

/** Create the file the first time, then replace its contents. */
async function upload({
	token,
	id,
	metadata,
	type,
	content
}: {
	token: string;
	id?: string;
	metadata: Record<string, unknown>;
	type: string;
	content: string;
}): Promise<DriveFile> {
	if (id) {
		const response = await drive(token, `${UPLOAD}/${id}?uploadType=media&fields=id,modifiedTime`, {
			method: 'PATCH',
			headers: { 'content-type': type },
			body: content
		});
		return (await response.json()) as DriveFile;
	}

	const boundary = `worklog${crypto.randomUUID()}`;
	const body = [
		`--${boundary}`,
		'content-type: application/json; charset=UTF-8',
		'',
		JSON.stringify(metadata),
		`--${boundary}`,
		`content-type: ${type}`,
		'',
		content,
		`--${boundary}--`
	].join('\r\n');
	const response = await drive(token, `${UPLOAD}?uploadType=multipart&fields=id,modifiedTime`, {
		method: 'POST',
		headers: { 'content-type': `multipart/related; boundary=${boundary}` },
		body
	});
	return (await response.json()) as DriveFile;
}

export function writeWorkLog({
	token,
	id,
	json
}: {
	token: string;
	id?: string;
	json: string;
}): Promise<DriveFile> {
	return upload({
		token,
		id,
		metadata: { name: FILE_NAME, parents: ['appDataFolder'] },
		type: 'application/json',
		content: json
	});
}

/** The month summaries this app made in My Drive: the only files there it is allowed to see. */
function listMonthFiles(token: string): Promise<DriveFile[]> {
	const url = new URL(FILES);
	url.searchParams.set('q', `name = '${MONTH_FILE_NAME}' and trashed = false`);
	url.searchParams.set('fields', 'files(id,modifiedTime)');
	url.searchParams.set('orderBy', 'modifiedTime desc');
	return drive(token, url.toString())
		.then((response) => response.json())
		.then((body) => (body as { files: DriveFile[] }).files);
}

export async function writeMonthFile({
	token,
	json
}: {
	token: string;
	json: string;
}): Promise<DriveFile> {
	const [file] = await listMonthFiles(token);
	return upload({
		token,
		id: file?.id,
		metadata: { name: MONTH_FILE_NAME },
		type: 'text/plain; charset=UTF-8',
		content: json
	});
}

export async function deleteMonthFile(token: string): Promise<void> {
	for (const { id } of await listMonthFiles(token)) {
		await drive(token, `${FILES}/${id}`, { method: 'DELETE' });
	}
}
