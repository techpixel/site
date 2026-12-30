/** The `sizes` width of an image slot `px` wide in the layout, which `.cs-page` zooms past a 1440x800 window, up to twice. */
export function zoomed(px: number): string {
	const vw = ((px / 1440) * 100).toFixed(2);
	const vh = ((px / 800) * 100).toFixed(2);
	return `clamp(${px}px, min(${vw}vw, ${vh}vh), ${px * 2}px)`;
}

const STEPS = [480, 720, 960, 1200, 1600, 2000, 2400];

/** Srcset widths up to and including the source's own, so large zoomed slots stay sharp. */
export function widthsUpTo(max: number): number[] {
	return [...STEPS.filter((w) => w < max), max];
}
