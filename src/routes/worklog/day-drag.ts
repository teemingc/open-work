import { KeyboardSensor, PointerSensor, type DragDropEventHandlers } from '@dnd-kit/svelte';
import { Accessibility, AutoScroller, Feedback, type DragDropManagerInput } from '@dnd-kit/dom';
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
		// Not null, with which dnd-kit leaves someone on a keyboard at the top of the page after a drop.
		Feedback.configure({ dropAnimation: () => {} }),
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
