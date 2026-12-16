import type { PortalWindow } from './ph4-portal';

// Pointer-following caption while a PH4 portal is open, scaled to match #cursor-pill.
const MARGIN = 8;
const OFFSET_X = 14;
const OFFSET_Y = 16;
const DESIGN_VIEWPORT = { width: 1920, height: 1080 } as const;
const MIN_SCALE = 0.6;

const popoverScale = () => {
	const raw = Math.min(
		window.innerWidth / DESIGN_VIEWPORT.width,
		window.innerHeight / DESIGN_VIEWPORT.height,
	);
	return Math.min(1, Math.max(MIN_SCALE, raw));
};

export class Ph4Popover {
	private readonly title: HTMLElement | null;
	private readonly blurb: HTMLElement | null;
	private shownFor = '';
	private visible = false;

	constructor(private readonly el: HTMLElement | null) {
		this.title = el?.querySelector('.ph4-popover-title') ?? null;
		this.blurb = el?.querySelector('.ph4-popover-desc') ?? null;
	}

	/** Follows the pointer while a portal window is open, or hides when there is none. */
	update(window: PortalWindow | null, pointer: { x: number; y: number } | null) {
		const { el } = this;
		if (!el) return;
		if (!window || !pointer) {
			this.hide();
			return;
		}
		const text = `${window.title}\n${window.blurb}`;
		if (text !== this.shownFor) {
			this.shownFor = text;
			if (this.title) this.title.textContent = window.title;
			if (this.blurb) this.blurb.textContent = window.blurb;
		}
		this.visible = true;
		this.place(pointer.x, pointer.y);
		el.dataset.visible = 'true';
	}

	/** Keeps the popover glued to the pointer between animation frames. */
	move(x: number, y: number) {
		if (!this.visible) return;
		this.place(x, y);
	}

	private place(pointerX: number, pointerY: number) {
		const { el } = this;
		if (!el) return;
		const scale = popoverScale();
		const width = el.offsetWidth * scale;
		const height = el.offsetHeight * scale;
		const left = Math.min(pointerX + OFFSET_X, Math.max(MARGIN, innerWidth - MARGIN - width));
		const top = Math.min(pointerY + OFFSET_Y, Math.max(MARGIN, innerHeight - MARGIN - height));
		el.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0) scale(${scale})`;
	}

	hide() {
		this.visible = false;
		if (this.el) this.el.dataset.visible = 'false';
	}
}
