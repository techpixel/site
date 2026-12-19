import { placeAtPointer } from './cursor-pill';
import type { PortalWindow } from './ph4-portal';

// Pointer-following caption while a PH4 portal is open, sized and placed like #cursor-pill.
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
		if (this.el) placeAtPointer(this.el, pointerX, pointerY);
	}

	hide() {
		this.visible = false;
		if (this.el) this.el.dataset.visible = 'false';
	}
}
