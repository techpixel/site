// Figma 130:278 ("Personal Website 2027"): the left section nav. A heading or item turns black only while its own
// phase faces the camera; clicking one scrolls the coil to it, holding the highlight on it until the coil arrives.
// The six-tick marks after each section stand for the dividers between phases (PH2, DVD1, DVD2, the ribbon's end); while one faces
// the camera its ticks turn black one by one, left to right, as it scrolls past. Each mark is one
// target: hovering it lights all its ticks, and a click scrolls to the middle of its divider.
// Figma 174:3320: a small rectangle after the last divider stands for the footer (the black ending after the hand's snap).
// It is hollow until the footer is on screen, then fills, and a click scrolls to the end of the coil.

/** The footer mark's nav id. */
const FOOTER = 'footer';

/** A jump has arrived once the scroll angle is this close to its target (radians). */
const ARRIVED = 0.02;
/** Ticks in each divider mark; they light one by one across the divider's span. */
const DIVIDER_TICKS = 6;

export interface SectionNavItem {
	id: string;
	/** The scroll angles over which this item's phase faces the camera. */
	start: number;
	end: number;
	/** Scroll angle a click on this item scrolls to; All Projects leaves it out and opens its own view instead. */
	angle?: number;
}

export interface SectionNavSection extends SectionNavItem {
	angle: number;
	items: SectionNavItem[];
}

export class SectionNav {
	private readonly buttons = new Map<string, HTMLElement>();
	/** One mark after each section, for the ribbon between its end and the next section's start (the last runs to the end). */
	private readonly dividers: HTMLElement[] = [];
	private activeDivider = -1;
	private activeLines = 0;
	private activeSection = '';
	private activeItem = '';
	/** While a click's jump is under way, the highlight stays on its target instead of each section scrolled past. */
	private jump: { angle: number; section: string; item: string; divider: number; lines: number } | null = null;
	/** While a view other than the coil is open (All Projects), the highlight stays on it whatever the scroll angle. */
	private held: { section: string; item: string } | null = null;
	/** Whether the footer (the snap's black ending) is on screen; it outranks the scroll angle's section and divider. */
	private footer = false;
	private lastAngle = 0;

	constructor(
		private readonly el: HTMLElement | null,
		private readonly sections: SectionNavSection[],
		private readonly scrollTo: (angle: number) => void,
		/** Where the last mark's divider (after the last section) ends: the end of the scroll. */
		private readonly endAngle: number,
		private readonly hooks: {
			/** A click on All Projects, the one item with no angle. */
			onAllProjects?: () => void;
			/** Runs before any click scrolls the coil, e.g. to bring the coil back from the All Projects view. */
			beforeJump?: () => void;
		} = {},
	) {
		if (!el) return;

		for (const button of el.querySelectorAll<HTMLElement>('[data-nav-id]')) {
			this.buttons.set(button.dataset.navId!, button);
		}
		this.dividers.push(...el.querySelectorAll<HTMLElement>('[data-nav-divider]'));
		el.addEventListener('click', this.onClick);
	}

	/** The scroll angle where a divider's span ends: the next section's start, or the end of the scroll for the last. */
	private dividerEnd(i: number) {
		return this.sections[i + 1]?.start ?? this.endAngle;
	}

	/** Scrolls to the middle of a divider's span, carrying the ticks lit there through the jump. */
	private goDivider(divider: number) {
		const start = this.sections[divider].end;
		const angle = (start + this.dividerEnd(divider)) / 2;
		const lines = Math.min(DIVIDER_TICKS, Math.floor(0.5 * DIVIDER_TICKS) + 1);
		this.hooks.beforeJump?.();
		this.jump = { angle, section: '', item: '', divider, lines };
		this.scrollTo(angle);
	}

	private readonly onClick = (e: MouseEvent) => {
		const mark = (e.target as Element | null)?.closest<HTMLElement>('[data-nav-divider]');
		const divider = mark ? this.dividers.indexOf(mark) : -1;
		if (divider >= 0) {
			this.goDivider(divider);
			return;
		}
		const button = (e.target as Element | null)?.closest<HTMLElement>('[data-nav-id]');
		const id = button?.dataset.navId;
		if (id) this.go(id);
	};

	/** Does what a click on the section or item with this id does, e.g. for the corner wordmark going Home. */
	go(id: string) {
		if (id === 'more') {
			this.hooks.onAllProjects?.();
			return;
		}
		if (id === FOOTER) {
			this.hooks.beforeJump?.();
			this.jump = { angle: this.endAngle, section: FOOTER, item: '', divider: -1, lines: 0 };
			this.scrollTo(this.endAngle);
			return;
		}
		for (const section of this.sections) {
			const target = section.id === id ? section : section.items.find((item) => item.id === id);
			if (target?.angle === undefined) continue;
			this.hooks.beforeJump?.();
			this.jump = {
				angle: target.angle,
				section: section.id,
				item: target === section ? '' : target.id,
				divider: -1,
				lines: 0,
			};
			this.scrollTo(target.angle);
			return;
		}
	}

	/** Drops a click's held highlight, e.g. when the visitor scrolls the coil themselves mid-jump. */
	cancelJump() {
		this.jump = null;
	}

	/** Pins the highlight on a section and item until `release`, then `update` follows the scroll again. */
	hold(section: string, item: string) {
		this.held = { section, item };
	}

	release() {
		this.held = null;
	}

	/** Fills the footer mark while the footer is on screen, and lights nothing else meanwhile. */
	setFooter(shown: boolean) {
		if (shown === this.footer) return;
		this.footer = shown;
		this.update(this.lastAngle);
	}

	/** Moves the highlight to the given scroll angle. */
	update(angle: number) {
		const { sections } = this;
		if (!this.el) return;
		this.lastAngle = angle;

		let sectionId: string;
		let itemId: string;
		let divider = -1;
		let lines = 0;
		if (this.held) {
			({ section: sectionId, item: itemId } = this.held);
		} else if (this.jump && Math.abs(angle - this.jump.angle) > ARRIVED) {
			({ section: sectionId, item: itemId, divider, lines } = this.jump);
		} else if (this.footer) {
			this.jump = null;
			sectionId = FOOTER;
			itemId = '';
		} else {
			this.jump = null;
			// Only the phase at the front of the coil counts: while a divider (DVD1, DVD2, the ribbon's end) faces the camera, nothing is lit.
			const facing = ({ start, end }: SectionNavItem) => angle >= start && angle <= end;
			const section = sections.find(facing);
			sectionId = section?.id ?? '';
			itemId = section?.items.find(facing)?.id ?? '';
			if (!section) {
				const dividerEnd = (i: number) => this.dividerEnd(i);
				divider = sections.findIndex((s, i) => angle > s.end && angle < dividerEnd(i));
				if (divider >= 0) {
					const start = sections[divider].end;
					const progress = (angle - start) / Math.max(1e-6, dividerEnd(divider) - start);
					lines = Math.min(DIVIDER_TICKS, Math.floor(progress * DIVIDER_TICKS) + 1);
				}
			}
		}
		if (divider !== this.activeDivider || lines !== this.activeLines) {
			this.dividers[this.activeDivider]?.removeAttribute('data-lines');
			if (lines > 0) this.dividers[divider]?.setAttribute('data-lines', String(lines));
			this.activeDivider = divider;
			this.activeLines = lines;
		}
		this.setCurrent(this.activeSection, sectionId, 'location');
		this.activeSection = sectionId;
		this.setCurrent(this.activeItem, itemId, 'true');
		this.activeItem = itemId;
	}

	private setCurrent(previous: string, next: string, value: string) {
		if (previous === next) return;
		this.buttons.get(previous)?.removeAttribute('aria-current');
		this.buttons.get(next)?.setAttribute('aria-current', value);
	}

	dispose() {
		this.el?.removeEventListener('click', this.onClick);
	}
}
