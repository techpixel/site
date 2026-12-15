// Figma 130:278 ("Personal Website 2027"): the left section nav. A heading or item turns black only while its own
// phase faces the camera; clicking one scrolls the coil to it, holding the highlight on it until the coil arrives.
// The six-tick marks after each section stand for the dividers between phases (PH2, DVD1, DVD2, the ribbon's end); while one faces
// the camera its ticks turn black one by one, left to right, as it scrolls past.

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
	private jump: { angle: number; section: string; item: string } | null = null;
	/** While a view other than the coil is open (All Projects), the highlight stays on it whatever the scroll angle. */
	private held: { section: string; item: string } | null = null;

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

	private readonly onClick = (e: MouseEvent) => {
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
		for (const section of this.sections) {
			const target = section.id === id ? section : section.items.find((item) => item.id === id);
			if (target?.angle === undefined) continue;
			this.hooks.beforeJump?.();
			this.jump = { angle: target.angle, section: section.id, item: target === section ? '' : target.id };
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

	/** Moves the highlight to the given scroll angle. */
	update(angle: number) {
		const { sections } = this;
		if (!this.el) return;

		let sectionId: string;
		let itemId: string;
		let divider = -1;
		let lines = 0;
		if (this.held) {
			({ section: sectionId, item: itemId } = this.held);
		} else if (this.jump && Math.abs(angle - this.jump.angle) > ARRIVED) {
			({ section: sectionId, item: itemId } = this.jump);
		} else {
			this.jump = null;
			// Only the phase at the front of the coil counts: while a divider (DVD1, DVD2, the ribbon's end) faces the camera, nothing is lit.
			const facing = ({ start, end }: SectionNavItem) => angle >= start && angle <= end;
			const section = sections.find(facing);
			sectionId = section?.id ?? '';
			itemId = section?.items.find(facing)?.id ?? '';
			if (!section) {
				const dividerEnd = (i: number) => sections[i + 1]?.start ?? this.endAngle;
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
