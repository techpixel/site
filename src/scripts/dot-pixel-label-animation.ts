// The dot-pixel animation from the removed post-spiral footer, lifted out of conical-helix.ts so it can be reused.
// It drives a `PostSpiralLabel` (./dot-pixel-label.ts): an LED text line in Luminator 8X16, drawn on the section
// headers' LED grid. It now plays "this is manitej dot com" after the hand's snap (conical-helix.ts).
//
// - Entrance: characters come in left to right. Each one steps in from the left a whole LED at a time, lifts a little
//   early and settles back onto its line with no bounce, and fades in over the first half of its move.
// - Hover: the hovered letter rises 3 LED rows and sweeps 1 column back, against the entrance glide. Its neighbours move
//   with it at 0.35, then 0.1. Lift and sweep are damped springs, snapped to whole LEDs so they step dot by dot.
// - Exit: the line fades out as it stands over FADE_OUT seconds.
//
// The original wiring (what drove `setShown`, `hover` and `step` from the coil's frame loop) is in footer-scene.patch.

import * as THREE from 'three';
import type { LabelCharPose, PostSpiralLabel } from './dot-pixel-label';

/** Seconds: one character's move, and the delay from one character to the next. */
export const CHAR_IN = 0.5;
export const CHAR_STAGGER = 0.025;
/** LED columns a character swipes in from, and LED rows it lifts at most (pass these as the label's reachCols/Rows). */
export const CHAR_SWIPE = 16;
export const CHAR_LIFT = 4;
export const FADE_OUT = 0.2;
/**
 * Hovered, a letter rises this many LED rows and sweeps back this many columns, each on a spring (stiffness k, damping
 * c): the lift is quick with a little overshoot (damping ratio about 0.45), and the sweep is softer and lags (about 0.6).
 */
export const HOVER_ROWS = 3;
export const HOVER_SWEEP = 1;
export const HOVER_SPREAD = [1, 0.35, 0.1];
export const HOVER_LIFT_SPRING = { k: 260, c: 14.5 };
export const HOVER_SWEEP_SPRING = { k: 140, c: 14 };

/** Each character at `seconds` into the entrance, snapped to whole LEDs. */
export const entrancePoses = (count: number, seconds: number): LabelCharPose[] =>
	Array.from({ length: count }, (_, i) => {
		const p = THREE.MathUtils.clamp((seconds - i * CHAR_STAGGER) / CHAR_IN, 0, 1);
		return {
			x: Math.round(-CHAR_SWIPE * (1 - p) ** 3),
			y: Math.round(-CHAR_LIFT * Math.sin(Math.PI * (1 - (1 - p) ** 2))),
			alpha: THREE.MathUtils.smoothstep(p, 0, 0.5),
		};
	});

/** One step of a damped spring toward `target` (stiffness `k`, damping `c`); returns [position, velocity]. */
export const springStep = (x: number, v: number, target: number, k: number, c: number, dt: number): [number, number] => {
	const nv = v + (k * (target - x) - c * v) * dt;
	const nx = x + nv * dt;
	return Math.abs(nx - target) < 1e-3 && Math.abs(nv) < 1e-2 ? [target, 0] : [nx, nv];
};

/**
 * Entrance, hover and exit for a label, on time rather than scroll. Call `setShown(true/false)`, `hover(x, y)` with
 * canvas-relative px, and `step(dt)` each frame. `step` returns true while anything is still moving.
 */
export class DotPixelLabelAnimator {
	private readonly fadeIn: number;
	/** How far the label has come in (0-1). */
	private shown = 0;
	private wanted = 0;
	private readonly springs: { lift: number; liftV: number; sweep: number; sweepV: number }[];
	private hovered: number | null = null;

	constructor(private readonly label: PostSpiralLabel, textLength: number) {
		this.fadeIn = CHAR_IN + CHAR_STAGGER * textLength;
		this.springs = Array.from({ length: label.groupCount }, () => ({ lift: 0, liftV: 0, sweep: 0, sweepV: 0 }));
	}

	setShown(shown: boolean) {
		this.wanted = shown ? 1 : 0;
		if (!shown) this.hovered = null;
	}

	/** Points the hover at the letter under (`x`, `y`), once the label has fully come in. */
	hover(x: number, y: number) {
		this.hovered = this.wanted > 0 && this.shown >= 1 ? this.label.charAt(x, y) : null;
	}

	clearHover() {
		this.hovered = null;
	}

	get entranceComplete() {
		return this.wanted === 1 && this.shown === 1;
	}

	get isAnimating() {
		return this.shown !== this.wanted || this.hoverMoving();
	}

	step(dt: number) {
		let moved = false;
		if (this.shown !== this.wanted) {
			const span = this.wanted > this.shown ? this.fadeIn : FADE_OUT;
			this.shown = THREE.MathUtils.clamp(this.shown + Math.sign(this.wanted - this.shown) * (dt / span), 0, 1);
			// Coming in, the characters carry their own fades. Going out, the whole line fades together.
			this.label.setOpacity(this.wanted > 0 ? 1 : THREE.MathUtils.smoothstep(this.shown, 0, 1));
			moved = true;
		}
		if (this.hoverMoving()) {
			// Small fixed steps keep the springs steady through a slow frame.
			const steps = Math.max(1, Math.ceil(Math.min(dt, 0.1) / (1 / 240)));
			const h = Math.min(dt, 0.1) / steps;
			this.springs.forEach((s, i) => {
				const target = i === this.hovered ? 1 : 0;
				for (let n = 0; n < steps; n++) {
					[s.lift, s.liftV] = springStep(s.lift, s.liftV, target, HOVER_LIFT_SPRING.k, HOVER_LIFT_SPRING.c, h);
					[s.sweep, s.sweepV] = springStep(s.sweep, s.sweepV, target, HOVER_SWEEP_SPRING.k, HOVER_SWEEP_SPRING.c, h);
				}
			});
			moved = true;
		}
		if (moved) this.label.setCharPoses(this.poses());
		return moved;
	}

	private hoverMoving() {
		return this.springs.some((s, i) => {
			const target = i === this.hovered ? 1 : 0;
			return s.lift !== target || s.sweep !== target || s.liftV !== 0 || s.sweepV !== 0;
		});
	}

	/** The letters as they stand right now, or null when they all sit in place. */
	private poses(): LabelCharPose[] | null {
		const entering = this.wanted > 0 && this.shown < 1;
		const base = entering ? entrancePoses(this.springs.length, this.shown * this.fadeIn) : null;
		if (!base && this.springs.every((s) => s.lift === 0 && s.sweep === 0)) return null;
		return this.springs.map((_, i) => {
			const pose = base?.[i] ?? { x: 0, y: 0, alpha: 1 };
			// The letter's own hover, plus what spills over from its neighbours.
			let lift = 0;
			let sweep = 0;
			HOVER_SPREAD.forEach((weight, d) => {
				for (const j of d === 0 ? [i] : [i - d, i + d]) {
					lift += weight * (this.springs[j]?.lift ?? 0);
					sweep += weight * (this.springs[j]?.sweep ?? 0);
				}
			});
			return {
				...pose,
				x: pose.x - Math.round(HOVER_SWEEP * Math.min(1.25, sweep)),
				y: pose.y - Math.round(HOVER_ROWS * Math.min(1.25, lift)),
			};
		});
	}
}
