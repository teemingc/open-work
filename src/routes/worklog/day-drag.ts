import { KeyboardSensor, PointerSensor, type DragDropEventHandlers } from '@dnd-kit/svelte';
import {
	Accessibility,
	AutoScroller,
	Feedback,
	type DragDropManager,
	type DragDropManagerInput
} from '@dnd-kit/dom';
import { ContainedAutoScroller } from './contained-auto-scroller.js';
import { formatDay } from './DayName.svelte';

type DragEvent<K extends keyof DragDropEventHandlers> = Parameters<
	Required<DragDropEventHandlers>[K]
>[0];

export const sensors = [
	// Only the handle starts a drag, so it can start at once rather than after a long press.
	PointerSensor.configure({ activationConstraints: () => undefined }),
	KeyboardSensor
];

/**
 * Puts focus back on an entry after a keyboard drag, or on the link to the rest of its month where
 * it landed under the cut. dnd-kit does neither with no drop animation, which leaves focus on the page.
 */
export async function keepFocus(manager: DragDropManager, id: string) {
	const frame = () => new Promise(requestAnimationFrame);
	do {
		await frame();
		// Closed with the list, where the drag never ends.
		if (!manager.registry.draggables.has(id)) return;
	} while (!manager.dragOperation.status.idle);
	// Where the list is cut is measured in the frame the entry lands.
	await frame();
	const handle = manager.registry.draggables.get(id)?.handle;
	if (!(handle instanceof HTMLElement)) return;
	if (handle.closest('[inert]')) {
		// The card's own link is hidden while only the month before is cut, whose name is then the link.
		const link = handle.closest('[data-carried]')
			? handle.closest('ol')?.querySelector<HTMLElement>(':scope > li > h3 > a')
			: handle
					.closest('[data-slot="card"]')
					?.querySelector<HTMLElement>('[data-slot="card-footer"] a');
		link?.focus();
	} else handle.focus();
}

/** Whether an entry was picked up with the keyboard rather than a pointer. */
export function isKeyboardDrag(manager: DragDropManager) {
	return manager.dragOperation.activatorEvent instanceof KeyboardEvent;
}

/**
 * Takes an entry dragged with the keyboard to a day, scrolled into view, and holds it by the
 * day's name. dnd-kit's arrows move it 10px at a time, and only 3px near the edge of the screen.
 */
export async function moveToDay(manager: DragDropManager, date: string) {
	await manager.actions.setDropTarget(date);
	const day = manager.registry.droppables.get(date)?.element;
	// Days with nothing logged slide open and shut, and the drawer to its full height. Only those, as
	// a spinner never finishes, and the entry stayed behind while one showed.
	const sliding = document.getAnimations().filter((motion) => motion instanceof CSSTransition);
	await Promise.allSettled(sliding.map((motion) => motion.finished));
	const { shape, position, target } = manager.dragOperation;
	const name = day?.querySelector('h3');
	// Another arrow may have been pressed since, or the entry dropped.
	if (!name || !shape || target?.id !== date) return;
	const { height } = shape.current.boundingRectangle;
	const fits = () => name.getBoundingClientRect().bottom + 8 + height <= window.innerHeight;
	name.scrollIntoView({ block: 'nearest' });
	if (!fits()) name.scrollIntoView({ block: 'center' });
	const { top, bottom } = name.getBoundingClientRect();
	// Above the name on the last days of a list, which cannot scroll further.
	const y = fits() ? bottom + 8 + height / 2 : top - 8 - height / 2;
	manager.actions.move({ to: { x: position.current.x, y }, propagate: false });
}

/** How dragging an entry to another day scrolls, lands and is announced to a screen reader. */
export function dragPlugins({
	contained,
	count,
	dropDate
}: {
	/** In a drawer or panel, which scrolls its own list. */
	contained: boolean;
	/** How many entries go with a drag of this one. */
	count: (id: string) => number;
	/** The day a drop zone stands for. */
	dropDate: (id: string) => string | undefined;
}): DragDropManagerInput['plugins'] {
	return (defaults) => [
		...defaults
			.filter((plugin) => plugin !== Accessibility && plugin !== Feedback)
			// In a drawer or panel, holding an entry at an edge scrolls the list and not the page behind.
			.map((plugin) => (contained && plugin === AutoScroller ? ContainedAutoScroller : plugin)),
		// The list sorts the entry into its new day as it lands, so it never flies back to where it was.
		Feedback.configure({ dropAnimation: null }),
		Accessibility.configure({
			screenReaderInstructions: {
				draggable:
					'To move this entry to another day, press space, then the arrow keys to move it there, and space again to drop it. Press escape to cancel.'
			},
			announcements: {
				dragstart: ({ operation: { source } }: DragEvent<'onDragStart'>) => {
					const entries = source ? count(String(source.id)) : 1;
					return entries > 1 ? `Picked up ${entries} entries.` : 'Picked up.';
				},
				dragover: ({ operation: { target } }: DragEvent<'onDragOver'>) => {
					const date = target && dropDate(String(target.id));
					return date ? `Over ${formatDay(date)}.` : undefined;
				},
				dragend: ({ operation: { target }, canceled }: DragEvent<'onDragEnd'>) => {
					const date = target && dropDate(String(target.id));
					return canceled || !date ? 'Put back.' : `Dropped on ${formatDay(date)}.`;
				}
			}
		})
	];
}
