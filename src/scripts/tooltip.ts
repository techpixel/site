import { DitherReveal, ditherSwap, type Size } from './dither-reveal';

// Every tooltip on the page (Tooltips.astro) runs on this: at the pointer, at one scale, dithering in, out and over
// from one thing to the next. Only one shows at a time (Tooltip.astro's styles hide any other at once).

export interface Point {
	x: number;
	y: number;
}

/** Tooltips are drawn at their Figma size at this window height, and grow with taller windows up to MAX_SCALE. */
const DESIGN_VIEWPORT_HEIGHT = 895;
const MAX_SCALE = 1.6;
/** Offset from the pointer to the tooltip's nearest top corner. */
const OFFSET = { x: 14, y: 16 } as const;
/** Closest a tooltip gets to the window's edges. */
const MARGIN = 8;
/** Changing sides of the pointer, a tooltip glides over (easeOutQuart). */
const SIDE_SWITCH = { duration: 400, easing: 'cubic-bezier(0.25, 1, 0.5, 1)' } as const;
/** Going straight from one thing to another, how long the contents and the size take to dither over. */
const MORPH_MS = 420;

/** An element of the tooltip's contents and the one that takes its place. */
export type Swap = readonly [leaving: HTMLElement, entering: HTMLElement];

export abstract class Tooltip<Key extends string> {
	/** What fades, glides and is measured; the element around it is what follows the pointer. */
	protected readonly surface: HTMLElement;
	private readonly reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
	/** The surface's own size, measured when it changes so that following the pointer never has to wait for layout. */
	private size: Size = { width: 0, height: 0 };
	private readonly el: HTMLElement;
	private readonly reveal: DitherReveal;
	private shownKey: Key | null = null;
	/** What is still on the tooltip while it fades out. */
	private leavingKey: Key | null = null;
	private placedAt = '';
	/** Which side of the pointer the tooltip is on, once placed, and its glide over from the other one. */
	private onRight: boolean | null = null;
	private sideSwitch: Animation | null = null;
	private morphFrame = 0;
	/** The size on its way from one thing's to another's, which the edges only get to in dithered steps. */
	private morphSize: Size | null = null;
	private swaps: readonly Swap[] = [];
	private pointer: Point | null = null;

	constructor(id: string) {
		const el = document.getElementById(id);
		const surface = el?.querySelector<HTMLElement>('.tooltip-surface');
		if (!el || !surface) throw new Error(`No tooltip #${id}`);
		this.el = el;
		this.surface = surface;
		this.reveal = new DitherReveal(surface);
		// Catches what changes the size without new contents, such as a font arriving.
		new ResizeObserver(() => this.measure()).observe(surface);
	}

	/**
	 * Puts `key`'s contents on the tooltip and hides `previous`'s, if there are any to animate over from. Returns the
	 * elements to dither over between the two.
	 */
	protected abstract change(key: Key, previous: Key | null): readonly Swap[];

	/** What the tooltip shows, or null once it is on its way out. */
	get shown(): Key | null {
		return this.shownKey;
	}

	/** Shows `key` at the pointer, or dithers the tooltip out, still following the pointer, when there is none. */
	protected set(key: Key | null, pointer: Point | null) {
		const next = pointer ? key : null;
		if (next !== this.shownKey) {
			// Brought back while still fading out, the tooltip carries on from there.
			const previous = this.shownKey ?? this.leavingKey;
			this.shownKey = next;
			this.leavingKey = null;
			if (next) {
				if (!previous) {
					this.sideSwitch?.cancel();
					this.onRight = null;
				}
				if (next !== previous) this.changeTo(next, this.reducedMotion.matches ? null : previous);
				if (this.reducedMotion.matches) this.reveal.set(1);
				else this.reveal.in();
			} else if (this.reducedMotion.matches) {
				this.reveal.set(0);
			} else {
				this.leavingKey = previous;
				this.reveal.out(() => {
					this.leavingKey = null;
					delete this.el.dataset.leaving;
				});
			}
			this.el.dataset.visible = String(next !== null);
			if (this.leavingKey) this.el.dataset.leaving = 'true';
			else delete this.el.dataset.leaving;
		}
		if (next && pointer) this.place(pointer);
	}

	hide() {
		this.set(null, null);
	}

	/** Keeps the tooltip glued to the pointer between animation frames, and until it has faded out. */
	move(pointer: Point) {
		if (this.shownKey || this.leavingKey) this.place(pointer);
	}

	private measure() {
		this.size = { width: this.surface.offsetWidth, height: this.surface.offsetHeight };
	}

	private changeTo(key: Key, previous: Key | null) {
		const from = this.morphSize ?? this.size;
		this.endMorph();
		const swaps = this.change(key, previous);
		this.measure();
		if (previous === null) return;
		const to = this.size;
		this.swaps = swaps;
		for (const [leaving] of swaps) {
			leaving.hidden = false;
			leaving.dataset.leaving = 'true';
		}
		this.surface.style.width = `${Math.max(from.width, to.width)}px`;
		this.surface.style.height = `${Math.max(from.height, to.height)}px`;
		const drawSwaps = swaps.map(([leaving, entering]) => ditherSwap(leaving, entering));
		const draw = (progress: number) => {
			this.morphSize = {
				width: from.width + (to.width - from.width) * progress,
				height: from.height + (to.height - from.height) * progress,
			};
			for (const drawSwap of drawSwaps) drawSwap(progress);
			this.reveal.setResize({ from, to, progress });
			if (this.pointer) this.place(this.pointer);
		};
		let start: number | null = null;
		const step = (now: number) => {
			start ??= now;
			const t = (now - start) / MORPH_MS;
			if (t >= 1) {
				this.endMorph();
				if (this.pointer) this.place(this.pointer);
				return;
			}
			draw(1 - (1 - t) ** 2);
			this.morphFrame = requestAnimationFrame(step);
		};
		draw(0);
		this.morphFrame = requestAnimationFrame(step);
	}

	private endMorph() {
		cancelAnimationFrame(this.morphFrame);
		if (!this.morphSize) return;
		this.morphSize = null;
		this.surface.style.width = '';
		this.surface.style.height = '';
		this.measure();
		this.reveal.setResize(null);
		for (const [leaving, entering] of this.swaps) {
			leaving.hidden = true;
			delete leaving.dataset.leaving;
			leaving.style.clipPath = '';
			entering.style.clipPath = '';
		}
		this.swaps = [];
	}

	private place(pointer: Point) {
		const scale = Math.min(MAX_SCALE, Math.max(1, innerHeight / DESIGN_VIEWPORT_HEIGHT));
		const { width, height } = this.morphSize ?? this.size;
		this.pointer = pointer;
		// Right of the pointer, or left of it where the window ends, so the tooltip never slides over the pointer.
		const rightX = pointer.x + OFFSET.x;
		const leftX = Math.max(MARGIN, pointer.x - OFFSET.x - width * scale);
		const onRight = rightX + width * scale <= innerWidth - MARGIN;
		const x = onRight ? rightX : leftX;
		const y = Math.max(MARGIN, Math.min(pointer.y + OFFSET.y, innerHeight - MARGIN - height * scale));
		if (this.onRight !== null && this.onRight !== onRight && !this.reducedMotion.matches) {
			this.glideFrom(((onRight ? leftX : rightX) - x) / scale);
		}
		this.onRight = onRight;
		const transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0) scale(${scale})`;
		if (transform === this.placedAt) return;
		this.placedAt = transform;
		this.el.style.transform = transform;
	}

	/** Eases the surface in from `distance` px to the side, on top of its place at the pointer. */
	private glideFrom(distance: number) {
		// Changing sides again mid-glide, it goes on from where it is.
		const start = distance + (parseFloat(getComputedStyle(this.surface).translate) || 0);
		this.sideSwitch?.cancel();
		this.sideSwitch = this.surface.animate({ translate: [`${start}px`, '0px'] }, SIDE_SWITCH);
	}
}

/** What a text tooltip says. Each part goes in the element of the same `data-part`, where its tooltip has one. */
export interface TooltipContent {
	name: string;
	blurb?: string;
	/** Shown as "Click to visit <link>". */
	link?: string;
}

/** A tooltip of text alone. It has two panes that take turns, so that one can dither over into the other. */
export class TextTooltip extends Tooltip<string> {
	/** The pane showing, and the one used next. */
	private panes = Array.from(this.surface.querySelectorAll<HTMLElement>('.tooltip-pane'));
	private content: TooltipContent | null = null;

	update(content: TooltipContent | null, pointer: Point | null) {
		this.content = content;
		this.set(content && [content.name, content.blurb].filter(Boolean).join('\n'), pointer);
	}

	protected change(): readonly Swap[] {
		const [leaving, entering] = this.panes;
		this.panes = [entering, leaving];
		for (const part of entering.querySelectorAll<HTMLElement>('[data-part]')) {
			part.textContent = this.content?.[part.dataset.part as keyof TooltipContent] ?? '';
		}
		entering.hidden = false;
		leaving.hidden = true;
		return [[leaving, entering]];
	}
}
