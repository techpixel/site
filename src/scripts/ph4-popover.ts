import type { PortalWindow } from './ph4-portal';

// Figma 89:9855: the caption that hangs from the bottom edge of an open PH4 portal, centred on it.
const MARGIN = 12;
/** The card grows past this to match a wider portal window; the blurb wraps when it is this narrow. */
const MIN_WIDTH = 260;

export class Ph4Popover {
	private readonly title: HTMLElement | null;
	private readonly blurb: HTMLElement | null;
	private readonly surface: HTMLElement | null;
	private shownFor = '';

	constructor(private readonly el: HTMLElement | null) {
		this.title = el?.querySelector('.ph4-popover-title') ?? null;
		this.blurb = el?.querySelector('.ph4-popover-desc') ?? null;
		this.surface = el?.querySelector('.ph4-popover-surface') ?? null;
	}

	/** Follows the open portal's window, or hides when there is none. */
	update(window: PortalWindow | null) {
		const { el } = this;
		if (!el) return;
		if (!window) {
			this.hide();
			return;
		}
		const text = `${window.title}\n${window.blurb}`;
		if (text !== this.shownFor) {
			this.shownFor = text;
			if (this.title) this.title.textContent = window.title;
			if (this.blurb) this.blurb.textContent = window.blurb;
		}
		// The card is as wide as the portal window, which takes the footage's proportions, but never narrower than the design.
		if (this.surface) this.surface.style.width = `${Math.max(MIN_WIDTH, Math.round(window.hx * 2))}px`;
		const { offsetWidth: width, offsetHeight: height } = el;
		const left = Math.min(Math.max(window.x - width / 2, MARGIN), Math.max(MARGIN, innerWidth - MARGIN - width));
		const top = Math.min(window.y + window.hy, innerHeight - MARGIN - height);
		el.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
		el.dataset.visible = 'true';
	}

	hide() {
		if (this.el) this.el.dataset.visible = 'false';
	}
}
