/**
 * Why your Open Collective account could not be loaded, for `getMe().error`. That is the error's
 * body, not an `HttpError`, so `isHttpError` is always false for it.
 */
export function accountErrorMessage(error: App.Error): string {
	if (!navigator.onLine) return 'You are offline.';
	// Without this, a request that never reached Open Work's server would read "Internal Error", and
	// an error page from its host would show no reason at all.
	if (!error.message || error.message === 'Internal Error') {
		return 'Open Work could not ask Open Collective.';
	}
	return error.message;
}
