import * as THREE from 'three';
import { PROJECT_MOSAIC_MASKS_GLSL, type ProjectMaskUniforms } from './horizons-mask';
import { PH4_SECTION_PX } from './ph4-bento';
import { buildRibbonStripGeometry, RIBBON_HEIGHT_PX, type OutwardSurfaceSampler } from './ribbon-content';

// Figma DVD2 51:7904: a flip-dot display (mask 51:7907) beside three colour swatches (58:8198).

const TEXTURE_SCALE = 2;
const COLORS = ['#f8bdaf', '#eb8996', '#4f7995'] as const; // C1 peach, C2 pink, C3 slate
// The selector leads the section, 16px after the last PH4 card (8px of it is PH4's own trailing margin); the dots follow after a 16px gap.
export const DVD2_SWATCH_X = 8;
const SWATCH_W = 50;
const SWATCH_DOT_GAP = 16;
export const DVD2_GRID = { cols: 59, rows: 7, pitch: 27.7447, x: DVD2_SWATCH_X + SWATCH_W + SWATCH_DOT_GAP + 10.275, y: 4.266 + 12.5, radius: 10.275 } as const;
/** Black margin after the last dot; PH5's own 8px inset makes the visible gap 16px. */
const END_MARGIN_PX = 8;
export const DVD2_SECTION_PX = {
	left: PH4_SECTION_PX.left + PH4_SECTION_PX.width,
	width: DVD2_GRID.x + (DVD2_GRID.cols - 1) * DVD2_GRID.pitch + DVD2_GRID.radius + END_MARGIN_PX,
} as const;
// The selected swatch is the tall one; the others stay short (Figma 58:8198).
const SWATCH = { x: DVD2_SWATCH_X, w: SWATCH_W, top: 8, gap: 7.871, selectedH: 109.219, restH: 29.519, radius: 4 } as const;
const SWATCH_SLIDE_MS = 240;
export const DVD2_BACKSIDE_SWATCHES = [
	{ y: 8, h: 55.09 },
	{ y: 71.904, h: 56.192 },
	{ y: 136.91, h: 55.09 },
] as const;
const FLIP_MS = 260;
// A dot's flip to or from black, started by the scroll-driven wave front reaching it and always played out in full.
const BLACK_FLIP_MS = 300;
// Where the blackout front rests once the user takes over: the middle row black for its last two dots.
const SETTLED_BLACKOUT_FRONT = 4.5;
const SWEEP_DOTS_PER_SEC = 10;
const MAX_SWEEP_LINES_PER_FRAME = 12;
// Chevrons sweeping at once, evenly spread along the grid.
const SWEEP_LINES = 4;
// Each chevron is a gap this many dots wide. The line still moves a dot at a time, but a dot it passes closes to an edge-on
// sliver over one step, holds there and opens over one more, so the gap glides along at full width. The closing and
// opening dots each read as half a gap, so the hold is one step shorter than the width.
// In the black area it shows as one colour band per column.
const SWEEP_LINE_DOTS = 3;
const SWEEP_HOLD_STEPS = SWEEP_LINE_DOTS - 1;
const SWEEP_FLIP_STEPS = SWEEP_HOLD_STEPS + 2;
const SWEEP_FLIP_MS = SWEEP_FLIP_STEPS * 1000 / SWEEP_DOTS_PER_SEC;
// Every wave is chevron shaped: the middle row leads and each row away from it trails by one dot.
const MID_ROW = (DVD2_GRID.rows - 1) / 2;
const chevronOffset = (row: number) => Math.abs(row - MID_ROW);
/** A sweep flip's half-turns (0-1) after `steps` sweep steps: closing over the first, edge-on, then opening over the last. */
const sweepTurn = (steps: number) =>
	steps < 1 ? easeInOut(steps) / 2 : steps < SWEEP_HOLD_STEPS + 1 ? 0.5 : 0.5 + easeInOut(steps - SWEEP_HOLD_STEPS - 1) / 2;
const DOUBLE_CLICK_MS = 350;
const EXPLOSION_RADIUS_DOTS = 4.5;
const EXPLOSION_RIPPLE_MS = 45;
/** A dot's face: 0-2 index COLORS, BLACK shows nothing. */
const BLACK = 3;
const easeInOut = (t: number) => t * t * (3 - 2 * t);

/**
 * One flip pipeline for every source of flips (reveal, sweep loop, painting, explosion, blackout): a dot
 * only ever turns from `from` to `face`, and a request that arrives mid-flip waits in `pending` until the
 * flip in progress has finished, so flips never cut each other off.
 */
interface Dot {
	face: number;
	from: number;
	/** Infinity parks the dot on `from` until a reveal schedules its flip. */
	flipStart: number;
	dur: number;
	pending: { face: number; delay: number; dur: number } | null;
	/** The colour the dot shows when nothing overrides it. */
	base: number;
	/** Taken by the blackout wave. */
	blacked: boolean;
}

type Hit = { kind: 'dot'; col: number; row: number } | { kind: 'swatch'; index: number };

export class Dvd2FlipDotsOverlay {
	readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
	private readonly canvas = document.createElement('canvas');
	private readonly ctx: CanvasRenderingContext2D;
	private readonly texture: THREE.CanvasTexture;
	private readonly raycaster = new THREE.Raycaster();
	private readonly pointer = new THREE.Vector2();
	private readonly dots: Dot[] = [];
	private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	private selected = 0;
	private blackProgress = 0;
	private sweepPhase = 0;
	private looping = false;
	/** Set by the first press on the dots: the sweep and the blackout stop and the display settles as is. */
	private settled = false;
	private lastLoopTime = 0;
	private flipping = 0;
	private painting = false;
	private swatchSlideStart = -Infinity;
	private swatchFromH: number[] = [SWATCH.selectedH, SWATCH.restH, SWATCH.restH];
	private lastDotPress: { col: number; row: number; time: number } | null = null;
	private lastPaintPoint: { x: number; y: number } | null = null;

	constructor(
		sampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
		maskUniforms: ProjectMaskUniforms,
		private readonly requestRender: () => void,
	) {
		const { width } = DVD2_SECTION_PX;
		this.canvas.width = width * TEXTURE_SCALE;
		this.canvas.height = RIBBON_HEIGHT_PX * TEXTURE_SCALE;
		this.ctx = this.canvas.getContext('2d')!;
		this.texture = new THREE.CanvasTexture(this.canvas);
		this.texture.minFilter = THREE.LinearFilter;
		this.texture.generateMipmaps = false;

		// Soft colour clusters like the Figma frame; every dot rests on a single full colour.
		for (let row = 0; row < DVD2_GRID.rows; row++) {
			for (let col = 0; col < DVD2_GRID.cols; col++) {
				const wave = Math.sin(col * 0.21 + row * 0.9) + Math.sin(col * 0.067 - row * 0.4 + 2) + (Math.random() - 0.5) * 1.1;
				const color = wave < -0.5 ? 2 : wave < 0.55 ? 1 : 0;
				this.dots.push({ face: color, from: color, flipStart: -Infinity, dur: FLIP_MS, pending: null, base: color, blacked: false });
			}
		}
		this.arm();

		const geometry = buildRibbonStripGeometry(sampler, DVD2_SECTION_PX.left, width, radialThickness, faceHeight);
		const material = new THREE.ShaderMaterial({
			vertexShader: /* glsl */ `
				varying vec2 vUv;
				void main() {
					vUv = uv;
					gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
				}
			`,
			fragmentShader: /* glsl */ `
				uniform sampler2D uMap;
				varying vec2 vUv;
				${PROJECT_MOSAIC_MASKS_GLSL}
				void main() {
					if (projectMosaicCoverage(gl_FragCoord.xy) > 0.5) discard;
					gl_FragColor = vec4(texture2D(uMap, vUv).rgb, 1.0);
				}
			`,
			uniforms: { uMap: { value: this.texture }, ...maskUniforms },
			polygonOffset: true,
			polygonOffsetFactor: 1,
			polygonOffsetUnits: 1,
		});
		this.mesh = new THREE.Mesh(geometry, material);
		this.paint(performance.now());
	}

	private flipInProgress(dot: Dot, now: number) {
		return now < dot.flipStart + dot.dur;
	}

	private targetOf(dot: Dot) {
		return dot.pending?.face ?? dot.face;
	}

	private startFlip(dot: Dot, face: number, start: number, dur: number) {
		dot.from = dot.face;
		dot.face = face;
		dot.flipStart = start;
		dot.dur = dur;
		dot.pending = null;
	}

	/** Asks a dot to end up on `face`; mid-flip it finishes the flip it is in first. */
	private flipTo(dot: Dot, face: number, now: number, delay = 0, dur = FLIP_MS) {
		if (this.reducedMotion) {
			Object.assign(dot, { face, from: face, flipStart: -Infinity, pending: null });
			return;
		}
		if (dot.flipStart === Infinity) {
			// Still parked before its reveal: just change where the reveal lands.
			dot.face = face;
			if (dot.from === face) dot.from = (face + 1) % COLORS.length;
			return;
		}
		if (face === this.targetOf(dot)) return;
		if (face === dot.face) {
			dot.pending = null;
			return;
		}
		if (this.flipInProgress(dot, now)) dot.pending = { face, delay, dur };
		else this.startFlip(dot, face, now + delay, dur);
	}

	/** What a dot should be showing: the blackout wins, then its own colour. */
	private desiredFace(dot: Dot) {
		if (dot.blacked) return BLACK;
		return dot.base;
	}

	/** Parks every dot on its back face (a colour other than its own) until the next reveal. */
	private arm() {
		this.dots.forEach((dot) => {
			if (dot.blacked) return;
			dot.pending = null;
			dot.face = dot.base;
			dot.from = (dot.base + 1 + Math.floor(Math.random() * 2)) % COLORS.length;
			dot.flipStart = Infinity;
			dot.dur = FLIP_MS;
		});
	}

	/** Flips every parked dot to its colour in a staggered wave travelling right. */
	reveal() {
		const now = performance.now();
		this.dots.forEach((dot, i) => {
			if (dot.flipStart !== Infinity) return;
			const col = i % DVD2_GRID.cols;
			const row = Math.floor(i / DVD2_GRID.cols);
			dot.flipStart = now + col * 14 + chevronOffset(row) * 22 + Math.random() * 90;
		});
		this.paint(now);
		this.requestRender();
	}

	/**
	 * Scroll-driven blackout: a wave front travelling left (from the right edge, its chevron pointing right: the middle row trails) reaches the dots as DVD2's section scrolls past,
	 * and each dot it reaches flips to black. `progress` (0-1) is a pure function of scroll position, so it holds once scrolled past and plays in reverse when scrolling back.
	 * The front only decides which dots should flip; flips in progress always finish.
	 */
	setBlackout(progress: number) {
		if (this.settled) return;
		this.moveBlackout(progress);
	}

	/** Moves the blackout front to `progress` (0-1), flipping every dot it crosses. */
	private moveBlackout(progress: number) {
		const next = THREE.MathUtils.clamp(progress, 0, 1);
		if (next === this.blackProgress) return;
		this.blackProgress = next;
		const travel = DVD2_GRID.cols - 1 + MID_ROW;
		const front = next * travel;
		const now = performance.now();
		this.dots.forEach((dot, i) => {
			const col = i % DVD2_GRID.cols;
			const row = Math.floor(i / DVD2_GRID.cols);
			const black = next > 0 && front >= DVD2_GRID.cols - 1 - col + (MID_ROW - chevronOffset(row));
			if (black === dot.blacked) return;
			dot.blacked = black;
			this.flipTo(dot, this.desiredFace(dot), now, 0, BLACK_FLIP_MS);
		});
		this.paint(now);
		this.requestRender();
	}

	/** Runs the sweep loop (only while the section is on screen). */
	setLooping(on: boolean) {
		const looping = on && !this.reducedMotion && !this.settled;
		if (looping === this.looping) return;
		this.looping = looping;
		this.lastLoopTime = performance.now();
	}

	/** Several chevrons of colour flips sweep rightward across the dots, looping constantly, one flip per dot per pass. */
	private sweep(now: number) {
		const dt = Math.min(now - this.lastLoopTime, 100);
		this.lastLoopTime = now;
		const before = Math.floor(this.sweepPhase);
		this.sweepPhase += dt / 1000 * SWEEP_DOTS_PER_SEC;
		const after = Math.floor(this.sweepPhase);
		const span = DVD2_GRID.cols + MID_ROW;
		const steps = Math.min(after - before, MAX_SWEEP_LINES_PER_FRAME);
		for (let i = 1; i <= steps; i++) {
			for (let k = 0; k < SWEEP_LINES; k++) {
				const line = (after - steps + i + Math.round(k * span / SWEEP_LINES)) % span;
				const tail = (line - SWEEP_LINE_DOTS + span) % span;
				for (let row = 0; row < DVD2_GRID.rows; row++) {
					const col = line - chevronOffset(row);
					const tailCol = tail - chevronOffset(row);
					if (tailCol >= 0 && tailCol < DVD2_GRID.cols) {
						const tailDot = this.dots[row * DVD2_GRID.cols + tailCol];
						if (tailDot.blacked) this.flipTo(tailDot, BLACK, now);
					}
					if (col < 0 || col >= DVD2_GRID.cols) continue;
					const index = row * DVD2_GRID.cols + col;
					const dot = this.dots[index];
					// In the black area the chevron is a tri-colour band on black rather than a colour change.
					if (dot.blacked) {
						this.flipTo(dot, line % COLORS.length, now);
						continue;
					}
					if (this.flipInProgress(dot, now)) continue;
					dot.base = (dot.base + 1) % COLORS.length;
					this.flipTo(dot, this.desiredFace(dot), now, 0, SWEEP_FLIP_MS);
				}
			}
		}
		if (!steps) return false;
		this.paint(now);
		return true;
	}

	/** Called once the section has scrolled away, so the next scroll-in plays the reveal again. */
	rearm() {
		this.settled = false;
		if (this.painting) return;
		this.arm();
		this.paint(performance.now());
	}

	private swatchSliding(now: number) {
		return !this.reducedMotion && now - this.swatchSlideStart < SWATCH_SLIDE_MS;
	}

	get isAnimating() {
		return this.flipping > 0 || this.looping || this.swatchSliding(performance.now());
	}

	private paintDot(cx: number, cy: number, dot: Dot, now: number) {
		const { ctx } = this;
		const { radius } = DVD2_GRID;
		const progress = this.reducedMotion ? 1 : (now - dot.flipStart) / dot.dur;
		// The disc turns half a revolution about its vertical axis: it narrows to an edge-on sliver,
		// then widens again showing its other face. A black face is simply no disc. A sweep flip
		// holds edge-on through the middle of its turn (see SWEEP_LINE_DOTS).
		const t = THREE.MathUtils.clamp(progress, 0, 1);
		const turn = (dot.dur === SWEEP_FLIP_MS ? sweepTurn(t * SWEEP_FLIP_STEPS) : easeInOut(t)) * Math.PI;
		const face = turn < Math.PI / 2 ? dot.from : dot.face;
		if (face === BLACK) return;
		ctx.fillStyle = COLORS[face];
		ctx.beginPath();
		ctx.ellipse(cx, cy, Math.max(radius * Math.abs(Math.cos(turn)), 0.4), radius, 0, 0, Math.PI * 2);
		ctx.fill();
	}

	/** Swatch rows as [y, height], easing between the old and new selection. */
	private swatchRows(now: number) {
		const t = this.reducedMotion ? 1 : Math.min(1, (now - this.swatchSlideStart) / SWATCH_SLIDE_MS);
		const ease = easeInOut(t);
		let y: number = SWATCH.top;
		return COLORS.map((_, index) => {
			const target = index === this.selected ? SWATCH.selectedH : SWATCH.restH;
			const h = this.swatchFromH[index] + (target - this.swatchFromH[index]) * ease;
			const row = [y, h] as const;
			y += h + SWATCH.gap;
			return row;
		});
	}

	private paintSwatches(now: number) {
		const { ctx } = this;
		this.swatchRows(now).forEach(([y, h], index) => {
			ctx.fillStyle = COLORS[index];
			ctx.beginPath();
			ctx.roundRect(SWATCH.x, y, SWATCH.w, h, SWATCH.radius);
			ctx.fill();
		});
	}

	private paint(now: number) {
		const { ctx } = this;
		const { width } = DVD2_SECTION_PX;
		ctx.setTransform(TEXTURE_SCALE, 0, 0, TEXTURE_SCALE, 0, 0);
		ctx.fillStyle = '#000';
		ctx.fillRect(0, 0, width, RIBBON_HEIGHT_PX);
		let flipping = 0;
		for (let row = 0; row < DVD2_GRID.rows; row++) {
			for (let col = 0; col < DVD2_GRID.cols; col++) {
				const dot = this.dots[row * DVD2_GRID.cols + col];
				if (dot.pending && now >= dot.flipStart + dot.dur) {
					this.startFlip(dot, dot.pending.face, now + dot.pending.delay, dot.pending.dur);
				}
				if (Number.isFinite(dot.flipStart) && !this.reducedMotion && this.flipInProgress(dot, now)) flipping++;
				this.paintDot(DVD2_GRID.x + col * DVD2_GRID.pitch, DVD2_GRID.y + row * DVD2_GRID.pitch, dot, now);
			}
		}
		this.flipping = flipping;
		this.paintSwatches(now);
		this.texture.needsUpdate = true;
	}

	/** Advances the sweep loop and repaints while any dot is mid-flip. */
	update(): boolean {
		const now = performance.now();
		const swept = this.looping && this.sweep(now);
		if (!this.flipping && !this.swatchSliding(now)) return swept;
		this.paint(now);
		return true;
	}

	private pick(clientX: number, clientY: number, canvas: HTMLCanvasElement, camera: THREE.Camera, occluders: THREE.Object3D[]) {
		const rect = canvas.getBoundingClientRect();
		if (!rect.width || !rect.height) return null;
		if (clientX < rect.left || clientX >= rect.right || clientY < rect.top || clientY >= rect.bottom) return null;
		this.pointer.set((clientX - rect.left) / rect.width * 2 - 1, 1 - (clientY - rect.top) / rect.height * 2);
		this.raycaster.setFromCamera(this.pointer, camera);
		const [hit] = this.raycaster.intersectObject(this.mesh);
		if (!hit?.uv) return null;
		const [occluder] = this.raycaster.intersectObjects(occluders, false);
		if (occluder && occluder.distance < hit.distance - 1e-4) return null;
		return { x: hit.uv.x * DVD2_SECTION_PX.width, y: (1 - hit.uv.y) * RIBBON_HEIGHT_PX };
	}

	private hitAt(x: number, y: number): Hit | null {
		const swatch = this.swatchRows(performance.now()).findIndex(([top, h]) => x >= SWATCH.x && x <= SWATCH.x + SWATCH.w && y >= top && y <= top + h);
		if (swatch >= 0) return { kind: 'swatch', index: swatch };
		const col = Math.round((x - DVD2_GRID.x) / DVD2_GRID.pitch);
		const row = Math.round((y - DVD2_GRID.y) / DVD2_GRID.pitch);
		if (col < 0 || col >= DVD2_GRID.cols || row < 0 || row >= DVD2_GRID.rows) return null;
		if (Math.hypot(x - (DVD2_GRID.x + col * DVD2_GRID.pitch), y - (DVD2_GRID.y + row * DVD2_GRID.pitch)) > DVD2_GRID.pitch / 2) return null;
		return { kind: 'dot', col, row };
	}

	hitTest(clientX: number, clientY: number, canvas: HTMLCanvasElement, camera: THREE.Camera, occluders: THREE.Object3D[]) {
		const point = this.pick(clientX, clientY, canvas, camera, occluders);
		return point ? this.hitAt(point.x, point.y)?.kind ?? null : null;
	}

	/** Starts a stroke on a dot, or selects a swatch. Returns whether the press was consumed. */
	handlePointerDown(e: PointerEvent, canvas: HTMLCanvasElement, camera: THREE.Camera, occluders: THREE.Object3D[]) {
		if (e.button !== 0) return false;
		const point = this.pick(e.clientX, e.clientY, canvas, camera, occluders);
		const hit = point && this.hitAt(point.x, point.y);
		if (!point || !hit) return false;
		if (hit.kind === 'swatch') {
			if (hit.index === this.selected) return true;
			const now = performance.now();
			this.swatchFromH = this.swatchRows(now).map(([, h]) => h);
			this.selected = hit.index;
			this.swatchSlideStart = now;
			this.paint(now);
			this.requestRender();
			return true;
		}
		const now = performance.now();
		this.settle(now);
		const last = this.lastDotPress;
		if (last && now - last.time < DOUBLE_CLICK_MS && Math.abs(last.col - hit.col) <= 1 && Math.abs(last.row - hit.row) <= 1) {
			this.lastDotPress = null;
			this.explode(hit.col, hit.row, now);
			return true;
		}
		this.lastDotPress = { col: hit.col, row: hit.row, time: now };
		this.painting = true;
		this.lastPaintPoint = point;
		canvas.setPointerCapture(e.pointerId);
		this.setDot(hit.col, hit.row, performance.now());
		this.requestRender();
		return true;
	}

	/** Stops the sweep and the blackout, wherever they are, and settles the blackout to a small chevron of black at the right end. */
	private settle(now: number) {
		if (this.settled) return;
		this.settled = true;
		this.looping = false;
		this.dots.forEach((dot) => {
			if (dot.blacked) this.flipTo(dot, BLACK, now);
		});
		this.blackProgress = -1;
		this.moveBlackout(SETTLED_BLACKOUT_FRONT / (DVD2_GRID.cols - 1 + MID_ROW));
	}

	/** Double click: every dot within a radius flips to the selected colour, rippling out from the centre. */
	private explode(col: number, row: number, now: number) {
		for (let r = 0; r < DVD2_GRID.rows; r++) {
			for (let c = 0; c < DVD2_GRID.cols; c++) {
				const distance = Math.hypot(c - col, r - row);
				if (distance > EXPLOSION_RADIUS_DOTS) continue;
				const dot = this.dots[r * DVD2_GRID.cols + c];
				if (dot.blacked) continue;
				dot.base = this.selected;
				this.flipTo(dot, this.desiredFace(dot), now, distance * EXPLOSION_RIPPLE_MS);
			}
		}
		this.paint(now);
		this.requestRender();
	}

	/** Paints every dot along the drag, interpolating so quick strokes leave no gaps. */
	handlePointerDrag(e: PointerEvent, canvas: HTMLCanvasElement, camera: THREE.Camera, occluders: THREE.Object3D[]) {
		if (!this.painting) return false;
		const point = this.pick(e.clientX, e.clientY, canvas, camera, occluders);
		if (!point) return true;
		const from = this.lastPaintPoint ?? point;
		const steps = Math.max(1, Math.ceil(Math.hypot(point.x - from.x, point.y - from.y) / (DVD2_GRID.pitch / 2)));
		const now = performance.now();
		for (let i = 1; i <= steps; i++) {
			const x = from.x + (point.x - from.x) * i / steps;
			const y = from.y + (point.y - from.y) * i / steps;
			const hit = this.hitAt(x, y);
			if (hit?.kind === 'dot') this.setDot(hit.col, hit.row, now);
		}
		this.lastPaintPoint = point;
		this.requestRender();
		return true;
	}

	handlePointerRelease(pointerId: number, canvas: HTMLCanvasElement) {
		if (!this.painting) return false;
		this.painting = false;
		this.lastPaintPoint = null;
		if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
		return true;
	}

	get isPainting() {
		return this.painting;
	}

	private setDot(col: number, row: number, now: number) {
		const dot = this.dots[row * DVD2_GRID.cols + col];
		if (dot.blacked) return;
		dot.base = this.selected;
		this.flipTo(dot, this.desiredFace(dot), now);
		this.paint(now);
	}

	dispose() {
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
		this.texture.dispose();
	}
}
