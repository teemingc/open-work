import { defineConfig } from '@playwright/test';

export default defineConfig({
	webServer: {
		command: 'pnpm run build && pnpm run preview',
		port: 4173,
		// The app does not start without these, and no test signs in to Open Collective.
		env: {
			CLOUDFLARE_INCLUDE_PROCESS_ENV: 'true',
			OC_CLIENT_ID: 'e2e',
			OC_CLIENT_SECRET: 'e2e'
		}
	},
	testDir: 'e2e'
});
