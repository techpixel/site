// Pointer-following labels (the #cursor-pill badge and PH4's portal caption) share one size and placement.

/** The labels are sized for an XL monitor; smaller viewports scale them down proportionally, to no less than this. */
const DESIGN_VIEWPORT = { width: 1920, height: 1080 } as const;
const MIN_SCALE = 0.6;
/** Offset from the pointer to the label's top-left corner. */
const OFFSET = { x: 14, y: 16 } as const;
/** Closest the label gets to the viewport's edges. */
const MARGIN = 8;

export function pointerLabelScale() {
	return Math.max(MIN_SCALE, Math.min(1, innerWidth / DESIGN_VIEWPORT.width, innerHeight / DESIGN_VIEWPORT.height));
}

/**
 * Puts `el` (fixed at the viewport's top-left, `transform-origin: top left`) just below-right of the pointer, scaled
 * to the viewport and kept inside it. `measure` is the element whose size counts, when it isn't `el` itself.
 */
export function placeAtPointer(el: HTMLElement, clientX: number, clientY: number, scaleFactor = 1, measure: HTMLElement = el) {
	const scale = pointerLabelScale() * scaleFactor;
	const x = Math.min(clientX + OFFSET.x, Math.max(MARGIN, innerWidth - MARGIN - measure.offsetWidth * scale));
	const y = Math.min(clientY + OFFSET.y, Math.max(MARGIN, innerHeight - MARGIN - measure.offsetHeight * scale));
	el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0) scale(${scale})`;
}
