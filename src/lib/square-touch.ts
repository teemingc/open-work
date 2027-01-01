interface TooltipContext {
	tooltip: { show: (event: PointerEvent, data: unknown) => void; hide: () => void };
}

/** Shows the tooltips of a calendar's squares under a mouse, a tap or a finger dragged across them. */
export class SquareTouch {
	/**
	 * The touch that brought up the tooltip shown, and what hides it. The same touch reaches the
	 * document after the square, where it must not hide the tooltip it brought up.
	 */
	#touched: { event: PointerEvent; hide: () => void } | undefined;

	/** For the document: a press anywhere else hides the tooltip a tap left up. */
	release = (event: PointerEvent) => {
		if (!this.#touched || this.#touched.event === event) return;
		this.#touched.hide();
		this.#touched = undefined;
	};

	/** The pointer handlers of one square, whose tooltip shows `data`. */
	handlers({ context, data }: { context: TooltipContext; data: unknown }) {
		const show = (event: PointerEvent) => context.tooltip.show(event, data);
		const hide = () => context.tooltip.hide();
		return {
			onpointerdown: (event: PointerEvent) => {
				if (event.pointerType === 'mouse') return;
				// A touch is held by the square it lands on. Let go, the squares it is dragged across
				// each get it in turn.
				const held = event.currentTarget as Element;
				if (held.hasPointerCapture(event.pointerId)) held.releasePointerCapture(event.pointerId);
				this.#touched = { event, hide };
				show(event);
			},
			onpointermove: show,
			onpointerleave: (event: PointerEvent) => {
				// Lifting a finger leaves the square too, and would take the tooltip away as soon as a
				// tap brought it up.
				if (event.pointerType === 'mouse') hide();
			},
			onpointercancel: hide
		};
	}
}
