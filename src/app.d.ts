// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		interface Platform {
			env: Env;
			ctx: ExecutionContext;
			caches: CacheStorage;
			cf?: IncomingRequestCfProperties;
		}

		interface Error {
			message: string;
			/** Seconds to wait before trying again, when a service is rate-limiting us. */
			retryAfter?: number;
			/** Connecting Open Collective in settings would raise the rate limit that caused this. */
			connect?: boolean;
		}
		// interface Locals {}
		// interface PageData {}
		interface PageState {
			/** The work log's sheet of every day in the month is open. */
			allDays?: boolean;
		}
	}
}

export {};
