import { AutoScroller, Scroller, type DragDropManager } from '@dnd-kit/dom';

/**
 * Auto-scrolling for a list inside a drawer or panel, which never scrolls the page behind it.
 * dnd-kit scrolls every scrollable ancestor of what is under the pointer, and counts the page as
 * one for anything fixed in place: with the list already at its top, holding an entry at the top
 * of the panel scrolled the page instead, though the panel had locked it against the user.
 */
export class ContainedAutoScroller extends AutoScroller {
	constructor(manager: DragDropManager, options?: ConstructorParameters<typeof AutoScroller>[1]) {
		const scroller = manager.registry.plugins.get(Scroller);
		if (scroller) {
			const everything = scroller.getScrollableElements;
			scroller.getScrollableElements = () => {
				// The keyboard sensor turns off only dnd-kit's own AutoScroller, so this one scrolled the day
				// an arrow had moved to away from the entry.
				if (manager.dragOperation.activatorEvent instanceof KeyboardEvent) return null;
				const elements = everything();
				if (!elements) return elements;
				return new Set([...elements].filter((element) => element !== document.scrollingElement));
			};
		}
		super(manager, options);
	}
}
