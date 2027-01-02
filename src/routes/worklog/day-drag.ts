import {
	KeyboardSensor,
	PointerSensor,
	type DragDropEventHandlers,
	type DragDropProvider
} from '@dnd-kit/svelte';
import { Accessibility, AutoScroller, Feedback } from '@dnd-kit/dom';
import type { ComponentProps } from 'svelte';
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
	contained: () => boolean;
	/** How many entries are going with the drag. */
	count: () => number;
	/** The day a drop zone stands for. */
	dropDate: (id: string) => string | undefined;
}): ComponentProps<typeof DragDropProvider>['plugins'] {
	return (defaults) => [
		...defaults
			.filter((plugin) => plugin !== Accessibility && plugin !== Feedback)
			// In a drawer or panel, holding an entry at an edge scrolls the list and not the page behind.
			.map((plugin) => (contained() && plugin === AutoScroller ? ContainedAutoScroller : plugin)),
		// The list sorts the entry into its new day as it lands, so it never flies back to where it was.
		Feedback.configure({ dropAnimation: null }),
		Accessibility.configure({
			screenReaderInstructions: {
				draggable:
					'To move this entry to another day, press space, then the arrow keys to move it there, and space again to drop it. Press escape to cancel.'
			},
			announcements: {
				dragstart: () => (count() > 1 ? `Picked up ${count()} entries.` : 'Picked up.'),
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
