import * as v from 'valibot';

/** Empty text inputs submit `""`; store those as `undefined`. */
const optionalText = v.pipe(
	v.optional(v.string(), ''),
	v.trim(),
	v.transform((value) => value || undefined)
);

export const SettingsSchema = v.object({
	githubUsername: optionalText,
	githubToken: optionalText,
	organization: v.pipe(v.optional(v.string(), ''), v.trim()),
	/** Repository names to include. Empty means everything in the organization. */
	repositories: v.optional(v.array(v.pipe(v.string(), v.trim(), v.nonEmpty())), []),

	/** The rate and currency a new client starts with. */
	hourlyRate: v.pipe(v.number('Enter a number'), v.minValue(0, 'Rate cannot be negative')),
	currency: v.pipe(v.string(), v.regex(/^[A-Z]{3}$/, 'Use a three-letter code like USD')),

	/** Keep a summary of the month in My Drive, for other apps connected to the Drive to read. */
	monthFile: v.optional(v.boolean(), false),

	/**
	 * The one collective every invoice went to, before each client had its own. Only read to give
	 * Open Collective clients without a collective this one; see `moveCollective`.
	 */
	collectiveSlug: v.pipe(v.optional(v.string(), ''), v.trim()),
	payoutMethodId: optionalText,
	payoutMethodLabel: optionalText,
	accountingCategoryId: optionalText,

	/**
	 * Moved into the work log's invoicing details, which emailed invoices share: read only to move
	 * them there, then cleared. See `moveToInvoicing`.
	 */
	invoiceNote: optionalText,
	payeeAddress: optionalText,
	payeeCountry: optionalText
});

export type Settings = v.InferOutput<typeof SettingsSchema>;

/** A fresh start: nothing assumed about who you work for or what you charge. */
export const DEFAULT_SETTINGS: Settings = v.parse(SettingsSchema, {
	hourlyRate: 0,
	currency: 'USD'
});

export type SettingsRequirement = 'Open Collective connection' | 'payout method' | 'hourly rate';

export type SubmitRequirement = SettingsRequirement | 'collective';

/** What to do about a requirement, read as "<fix> to submit invoices", and where. */
export type RequirementFix = {
	fix: string;
	page: '/settings/connections' | '/settings/invoicing' | '/settings/clients';
	/** The field on `page` to link to. */
	id?: string;
};

/** How to explain `requirement`, given the client invoiced through Open Collective, if any. */
export function requirementFix({
	requirement,
	clientId
}: {
	requirement: SettingsRequirement;
	clientId: string | undefined;
}): RequirementFix {
	switch (requirement) {
		case 'Open Collective connection':
			return {
				fix: 'Connect Open Collective',
				page: '/settings/connections',
				id: 'oc-connection'
			};
		case 'payout method':
			return {
				fix: 'Choose a payout method',
				page: '/settings/invoicing',
				id: 'payout-method'
			};
		case 'hourly rate':
			return clientId
				? {
						fix: "Set your Open Collective client's rate",
						page: '/settings/clients',
						id: `${clientId}-rate`
					}
				: {
						fix: 'Add a client invoiced through Open Collective',
						page: '/settings/clients'
					};
	}
}

/** What settings still lack before any invoice can be sent to Open Collective. */
export function missingFromSettings({
	settings,
	connected,
	rate
}: {
	settings: Settings;
	/** Whether `getMe()` found an account. */
	connected: boolean;
	/** The Open Collective client's hourly rate. Unknown while the work log opens. */
	rate: number | undefined;
}): SettingsRequirement[] {
	const missing: SettingsRequirement[] = [];
	if (!connected) missing.push('Open Collective connection');
	if (!settings.payoutMethodId) missing.push('payout method');
	if (rate !== undefined && !(rate > 0)) missing.push('hourly rate');
	return missing;
}

/** What is still missing before this invoice can be sent to its client's collective. */
export function missingForSubmit({
	settings,
	connected,
	rate,
	collective
}: {
	settings: Settings;
	connected: boolean;
	/** The invoice's hourly rate. */
	rate: number | undefined;
	/** The collective the invoice goes to, from its client. */
	collective: string | undefined;
}): SubmitRequirement[] {
	return [
		...missingFromSettings({ settings, connected, rate }),
		...(collective ? [] : ['collective' as const])
	];
}

/**
 * Settings saved by earlier versions, brought up to date: the tax income number became a
 * general invoice note, keeping its wording so invoices read the same.
 */
export function upgradeSettings(raw: Record<string, unknown>): Record<string, unknown> {
	const { taxIncomeNumber, ...rest } = raw;
	if (typeof taxIncomeNumber === 'string' && taxIncomeNumber.trim() && !rest.invoiceNote) {
		return { ...rest, invoiceNote: `Tax income number: ${taxIncomeNumber.trim()}` };
	}
	return rest;
}

/** The last version of the settings-only backup, before settings moved into the work log's. */
const BACKUP_VERSION = 3;

/**
 * A settings-only backup, in the format used before settings moved into the work log's, for
 * moving settings without the work log. The GitHub token is left out.
 */
export function exportSettingsBackup(settings: Settings): string {
	const { githubToken: _githubToken, ...rest } = settings;
	void _githubToken;
	return JSON.stringify({ version: BACKUP_VERSION, data: { settings: rest } }, null, 2);
}

/**
 * Settings from an old settings backup file, or from what older versions kept in localStorage. Invoices and
 * the Open Collective token they stored are dropped. Throws if the data is not valid.
 */
export function parseBackup(json: string): Settings {
	const parsed = JSON.parse(json) as {
		version?: number;
		data?: { settings?: Record<string, unknown> & { defaultCurrency?: string } };
	};
	if (!parsed.data || !parsed.version || parsed.version > BACKUP_VERSION) {
		throw new Error('Not a backup file');
	}
	const { defaultCurrency, ...settings } = parsed.data.settings ?? {};
	return v.parse(SettingsSchema, {
		...DEFAULT_SETTINGS,
		...(defaultCurrency && { currency: defaultCurrency }),
		...upgradeSettings(settings)
	});
}

/** Where versions before the settings cookie kept everything, settings included. */
export const LEGACY_STORAGE_KEY = 'oc-invoice-data';
