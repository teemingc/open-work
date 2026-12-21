import { eachMinute } from '#lib/components/each-minute.js';
import { toIsoDate } from '#lib/format.js';

/**
 * Today's date, checked each minute while it is read, so a page left open overnight moves on to the
 * new day. A timer set for midnight ran hours late on a computer that slept through it.
 */
export function today(): string {
	eachMinute();
	return toIsoDate(new Date());
}
