/**
 * Where a list of days stops in the height it is given, beside the form or on a page of one column.
 */
export interface ListCut {
	/** The last day with its heading in view. */
	day: number;
	/** How many of that day's entries can be used. */
	entries: number;
	/** How many of the month's entries are cut or out of view. */
	more: number;
	/** The height of the fade over the cut one. */
	fade: number;
}

/**
 * Finds where a list of days is cut, unset where every day fits, and whether the month's own days
 * leave room for the month before, or for a drawing, under them.
 */
export function fitDays(list: HTMLOListElement): { carry: boolean; cut?: ListCut } {
	const rows = [...list.querySelectorAll<HTMLElement>(':scope > [data-day]')];
	const top = list.getBoundingClientRect().top;
	const end = (element: HTMLElement) => element.getBoundingClientRect().bottom - top;
	// The footer shows only while days are cut, so its height is room the days could have.
	const footer = list.parentElement?.querySelector<HTMLElement>('[data-slot="card-footer"]');
	const room = list.clientHeight + 0.5;
	const left = rows
		.filter((row) => !row.matches('[data-carried]'))
		.reduce((left, row) => left - row.offsetHeight, room + (footer?.offsetHeight ?? 0));
	const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
	// Room for the month's name, a day's heading and the first lines of its work.
	const carry = left >= 8 * rem;
	if (rows.every((row) => end(row) <= room + (footer?.offsetHeight ?? 0))) return { carry };
	// Each day's heading, then its entries, in the order they are read.
	const pieces = rows.flatMap((row, day) =>
		[...row.querySelectorAll<HTMLElement>(':scope > div, :scope > ul > li')].map(
			(element, index) => ({ element, day, entry: index - 1 })
		)
	);
	const first = pieces.findIndex((piece) => end(piece.element) > room);
	if (first === -1) return { carry };
	const { element, day, entry } = pieces[first];
	const start = end(element) - element.offsetHeight;
	// A cut entry stays in use while its first line, with its handle and menu, is in view.
	const inUse = entry !== -1 && start + 36 <= room ? 1 : 0;
	return {
		carry,
		cut: {
			day: entry === -1 ? day - 1 : day,
			entries: entry === -1 ? Infinity : entry + inUse,
			more: pieces
				.slice(first)
				.filter((piece) => piece.entry !== -1 && !rows[piece.day].hasAttribute('data-carried'))
				.length,
			fade: Math.min(96, Math.max(40, room - start))
		}
	};
}
