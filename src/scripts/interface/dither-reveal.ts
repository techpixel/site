// Fades an element in and out through a dithered gradient that sweeps across it from the top left, so that every part goes from sparse dots to dense
// ones to full, and back again on the way out. Each cell is either there or not, so it is done with a clip path, which also needs no mask images to be
// decoded in time.

/** Size of the dither's cells in CSS px, as in the PJ portals. */
const CELL = 4;
/** How long the whole sweep takes each way. */
const SWEEP_MS = { in: 420, out: 300 } as const;
/** The gradient's length, as a share of the way it sweeps. */
const GRADIENT = 0.8;
/** The order the cells of each 4x4 block fill in (a Bayer matrix, as in the portals): always evenly spaced, never random. */
const ORDER = [
	[0, 8, 2, 10],
	[12, 4, 14, 6],
	[3, 11, 1, 9],
	[15, 7, 13, 5],
] as const;

/** How filled a cell `at` cells along a sweep of `distance` cells is, with the sweep `progress`, 0-1, of the way. */
function sweptAt(at: number, distance: number, progress: number) {
	const length = distance * GRADIENT;
	return (progress * (distance + length) - at) / length;
}

/** A clip path of the cells of a `columns` by `rows` area that `coverageAt` fills, joined into runs along each row. */
function clipCells(columns: number, rows: number, coverageAt: (column: number, row: number) => number, inverted = false) {
	let path = '';
	for (let row = 0; row < rows; row++) {
		const order = ORDER[row % 4];
		let runStart = -1;
		for (let column = 0; column <= columns; column++) {
			const filled = column < columns && coverageAt(column, row) > (order[column % 4] + 0.5) / 16 !== inverted;
			if (filled && runStart < 0) runStart = column;
			if (filled || runStart < 0) continue;
			path += `M${runStart * CELL} ${row * CELL}H${column * CELL}v${CELL}H${runStart * CELL}Z`;
			runStart = -1;
		}
	}
	return path ? `path("${path}")` : 'inset(100%)';
}

/**
 * Swaps `leaving` for `entering`, lying over each other from the same corner, cell by cell from the top left, as the
 * returned function is called with the progress, 0-1. Their size is read once, here, so drawing never forces a layout.
 */
export function ditherSwap(leaving: HTMLElement, entering: HTMLElement) {
	const columns = Math.ceil(Math.max(leaving.offsetWidth, entering.offsetWidth) / CELL);
	const rows = Math.ceil(Math.max(leaving.offsetHeight, entering.offsetHeight) / CELL);
	return (progress: number) => {
		const coverageAt = (column: number, row: number) => sweptAt(column + row, columns + rows, progress);
		entering.style.clipPath = clipCells(columns, rows, coverageAt);
		leaving.style.clipPath = clipCells(columns, rows, coverageAt, true);
	};
}

export interface Size {
	width: number;
	height: number;
}

/** How filled in the cell `at` cells along one side is while that side goes `from` one length `to` another. */
function resizedAt(at: number, from: number, to: number, progress: number) {
	const shorter = Math.min(from, to);
	return at < shorter ? 1 : sweptAt(at - shorter, Math.abs(to - from), to > from ? progress : 1 - progress);
}

export class DitherReveal {
	private frame = 0;
	/** How far the gradient has swept: 0 with the element gone, 1 with it whole. */
	private progress = 0;
	/** While the element changes size: from and to how many cells, and how far it is, 0-1. */
	private resize: { columns: [from: number, to: number]; rows: [from: number, to: number]; progress: number } | null = null;

	/** The element's size in cells, kept up to date by an observer so that drawing never forces a layout. */
	private columns = 0;
	private rows = 0;

	constructor(private readonly el: HTMLElement) {
		new ResizeObserver(() => this.measure()).observe(el);
	}

	private measure() {
		this.columns = Math.ceil(this.el.offsetWidth / CELL);
		this.rows = Math.ceil(this.el.offsetHeight / CELL);
	}

	/** Fades the element in, from wherever it is if it was still on its way out. */
	in() {
		this.sweepTo(1, SWEEP_MS.in);
	}

	/** Fades the element back out the way it came, then calls `onGone` unless it was brought back first. */
	out(onGone: () => void) {
		this.sweepTo(0, SWEEP_MS.out, onGone);
	}

	/** Goes straight to whole or gone. */
	set(progress: 0 | 1) {
		cancelAnimationFrame(this.frame);
		this.draw(progress);
	}

	private sweepTo(to: 0 | 1, fullMs: number, onDone?: () => void) {
		cancelAnimationFrame(this.frame);
		this.measure();
		const from = this.progress;
		const ms = fullMs * Math.abs(to - from);
		let start: number | null = null;
		const step = (now: number) => {
			start ??= now;
			const t = ms > 0 ? Math.min(1, (now - start) / ms) : 1;
			this.draw(t < 1 ? from + (to - from) * (1 - (1 - t) ** 2) : to);
			if (t < 1) this.frame = requestAnimationFrame(step);
			else onDone?.();
		};
		this.draw(from);
		this.frame = requestAnimationFrame(step);
	}

	/**
	 * Shows the element `progress`, 0-1, of the way from one size to another, its edges dithering over, or all of it again
	 * with `null`. The element itself should be as wide and as high as the larger of each meanwhile.
	 */
	setResize(resize: { from: Size; to: Size; progress: number } | null) {
		const cells = (from: number, to: number): [number, number] => [Math.ceil(from / CELL), Math.ceil(to / CELL)];
		this.resize = resize && {
			columns: cells(resize.from.width, resize.to.width),
			rows: cells(resize.from.height, resize.to.height),
			progress: resize.progress,
		};
		// The element was just given that size, which the observer only hears of after this frame's drawing.
		if (this.resize) {
			this.columns = Math.max(...this.resize.columns);
			this.rows = Math.max(...this.resize.rows);
		}
		this.draw(this.progress);
	}

	private draw(progress: number) {
		this.progress = progress;
		const { el, resize, columns, rows } = this;
		if (progress >= 1 && !resize) {
			el.style.clipPath = '';
			return;
		}
		el.style.clipPath = clipCells(columns, rows, (column, row) => {
			const coverage = progress < 1 ? sweptAt(column + row, columns + rows, progress) : 1;
			if (!resize) return coverage;
			return Math.min(
				coverage,
				resizedAt(column, ...resize.columns, resize.progress),
				resizedAt(row, ...resize.rows, resize.progress),
			);
		});
	}
}
