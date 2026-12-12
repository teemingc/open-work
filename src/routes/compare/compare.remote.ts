import { query } from '$app/server';
import { isHttpError } from '@sveltejs/kit';
import * as v from 'valibot';
import { getCollectiveStats } from '#lib/collective-stats.remote.js';
import type { Compared, Missing } from './comparison';
import { logoTint } from './logo-color.server';

const Slug = v.pipe(v.string(), v.trim(), v.toLowerCase(), v.maxLength(100));

/**
 * A collective's months, from the same stored stats its own page shows, so comparing collectives
 * someone has looked at asks Open Collective nothing. Only the months are sent: the payees and
 * grants that come with the stats are most of their size, and the comparison draws none of them.
 *
 * A collective that does not exist, or that Open Collective did not give just now, is said to be
 * missing rather than failing the others.
 */
export const getCompared = query(Slug, async (slug): Promise<Compared | Missing> => {
	try {
		const { name, imageUrl, currency, fetchedAt, months } = await getCollectiveStats(slug);
		return {
			slug,
			name,
			imageUrl,
			logo: await logoTint(imageUrl),
			currency,
			fetchedAt,
			months
		};
	} catch (err) {
		if (isHttpError(err, 404)) return { slug, missing: err.body.message, retry: false };
		return {
			slug,
			missing: isHttpError(err)
				? err.body.message
				: `Open Collective did not answer for "${slug}". Try again in a minute.`,
			retry: true
		};
	}
});
