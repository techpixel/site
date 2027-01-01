/**
 * The intro's picture: the spiral as a wireframe with black faces, in dots like the site's hand. It is a small
 * software renderer on a 2D canvas, with no three.js in it, so it can run in a worker (intro-dots.worker.ts) and keep
 * moving whatever the site is doing on the main thread.
 *
 * It is black until told to start. Then the spiral fades in from a way down it up to its top, and the camera climbs to
 * where the site has it, for longer.
 *
 * With the camera still climbing, the black opens onto the site from the top of the screen to the bottom, with the
 * uneven, dithered edge of the hand's snap.
 */

type Vec = readonly [number, number, number];

export interface DotsCamera {
	position: Vec;
	target: Vec;
	right: Vec;
	up: Vec;
	back: Vec;
	/** Half the field of view's height, one unit away. */
	halfHeight: number;
}

/** The coil as cross-sections, from its bottom end up. */
export interface DotsCoil {
	/** Each one's four corners: 12 numbers. */
	corners: Float32Array;
	/** How far along the ribbon each one is, from the bottom. */
	px: Float32Array;
	/** The line art on its faces. */
	marks: DotsMark[];
	/** Marks further down than this are already coming in as the intro starts, further along the further down they are. */
	aheadFrom: number;
}

/**
 * Something drawn on the ribbon, in ribbon px: x along it from its top end, y down from its upper edge. `wait` puts one off
 * by that many ms, or brings it forward.
 */
export type DotsMark =
	/**
	 * An outline that scales up, is drawn out from its right end as the fade passes it, or dithers in. Or a panel that flips on the outer
	 * face, starting `from` (0 to 1) of the way open; the inner one's scales up.
	 */
	| { kind: 'box'; enter: 'scale' | 'sweep' | 'flip' | 'dither'; from?: number; wait?: number; x: number; y: number; w: number; h: number }
	| { kind: 'dot'; x: number; y: number; r: number }
	/**
	 * Solid bars (x0, y0, x1, y1 each) on one or both faces. They open out from the level of `y`, are drawn one after another,
	 * dither in, or are uncovered as the fade passes the `w` around `x`.
	 */
	| { kind: 'solid'; enter: 'open' | 'draw' | 'sweep' | 'dither'; w?: number; face?: 'outer' | 'inner'; wait?: number; x: number; y: number; bars: number[] }
	/** Letters in solid bars, on the outer face, fading in and growing slightly one by one from the right. */
	| { kind: 'word'; x: number; y: number; letters: { x: number; y: number; bars: number[] }[] }
	/** A block as deep as the ribbon, along one of its edges: it rises out of the edge at `y` to the level of `to`. */
	| { kind: 'strip'; x0: number; x1: number; y: number; to: number }
	/** Drawn out from its right end. */
	| { kind: 'line'; x0: number; y0: number; x1: number; y1: number };

export type DotsMessage =
	| { type: 'size'; width: number; height: number; pixelRatio: number }
	| { type: 'camera'; camera: DotsCamera }
	| { type: 'coil'; coil: DotsCoil }
	| { type: 'start'; instant: boolean }
	/** Opens the black onto the site behind, over this long. */
	| { type: 'open'; ms: number };

/** How much of the opening's time it takes to get up to speed. Much longer and it seems to start late. */
const OPEN_EASE_IN = 0.25;
/** How far the opening is after this share of its time: a short ease in, then slowing all the way to the end. */
function openProgress(share: number) {
	const u = Math.min(1, Math.max(0, share));
	const eased = u < OPEN_EASE_IN ? u ** 2 / (2 * OPEN_EASE_IN) : u - OPEN_EASE_IN / 2;
	return Math.sin((Math.PI / 2) * (eased / (1 - OPEN_EASE_IN / 2)));
}

/** The fade gets up to speed, goes on evenly, then slows to a stop, for this long each. */
const SPEED_UP_MS = 350;
const STEADY_MS = 760;
const SLOW_DOWN_MS = 640;
/** The camera's climb starts with the fade and goes on long after it, so that it settles in the site. */
const CLIMB_MS = 3000;
/** When the black starts opening: just after the last letter of the name lands in the dots. */
export const OPEN_AT_MS = 1600;
/**
 * How far down from the top the fade starts, as a share of the spiral. What is further down fades in first, as one. The camera
 * starts as far down, between the site's view and the same view of the bottom.
 */
const FADE_DOWN = 0.42;
/** How much of the spiral's length is partly faded in at a time. Most of a turn (a third), so it rises rather than runs round. */
const FADE_LENGTH = 0.25;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** How much of the fade is done this long after it started. */
function fadeProgress(elapsed: number) {
	const up = clamp01(elapsed / SPEED_UP_MS);
	const steady = Math.min(STEADY_MS, Math.max(0, elapsed - SPEED_UP_MS));
	const down = clamp01((elapsed - SPEED_UP_MS - STEADY_MS) / SLOW_DOWN_MS);
	// Speeding up and slowing down evenly cover half of what full speed would.
	const covered = (SPEED_UP_MS / 2) * up ** 2 + steady + (SLOW_DOWN_MS / 2) * (1 - (1 - down) ** 2);
	return covered / (SPEED_UP_MS / 2 + STEADY_MS + SLOW_DOWN_MS / 2);
}

/** How long after it started this much of the fade is done. */
function fadeReaches(progress: number) {
	const covered = progress * (SPEED_UP_MS / 2 + STEADY_MS + SLOW_DOWN_MS / 2);
	if (covered <= SPEED_UP_MS / 2) return Math.sqrt(2 * SPEED_UP_MS * covered);
	const steady = covered - SPEED_UP_MS / 2;
	if (steady <= STEADY_MS) return SPEED_UP_MS + steady;
	const left = 1 - clamp01((steady - STEADY_MS) / (SLOW_DOWN_MS / 2));
	return SPEED_UP_MS + STEADY_MS + SLOW_DOWN_MS * (1 - Math.sqrt(left));
}

/** The ribbon's height in its own px, and how thick it is in them. */
const RIBBON_PX = 200;
const RIBBON_THICKNESS_PX = (0.8 / 1.35) * RIBBON_PX;
/** The marks: how bright against the wireframe's edges, and how long each kind takes to come in: about as long as the fade takes to
 * pass a place on the ribbon, so they are done when it is. */
const MARK_LIGHT = 0.6;
const MARK_MS = 500;
const MARK_DOT_MS = 380;
const MARK_SOLID_MS = 400;
const MARK_DITHER_MS = 380;
const MARK_FLIP_MS = 650;
/** How stiff the flip's spring is, over that time. Critically damped, as the site's: it picks up, then settles. */
const FLIP_SPRING = 7.5;
/** How long a flipping panel takes to fade in. */
const FLIP_FADE_IN_MS = 90;
/** The black kept beside a flipping panel, as a share of its width. */
const FLIP_GAP = 0.1;
/** How far into the fade's edge a place on the ribbon is, as a share of the spiral, when its marks start: just as it shows. */
const MARKS_AT = 0.05;
/** When the marks at a place on the ribbon start coming in, so that they keep pace with its fade. */
const startAt = (x: number, total: number) => fadeReaches((Math.max(0, FADE_DOWN - x / total) + MARKS_AT) / (FADE_DOWN + FADE_LENGTH));
/** How much of a mark at the ribbon's bottom end is there at AHEAD_AT_MS, when the fade first shows it. */
const AHEAD = 0.9;
const AHEAD_AT_MS = 250;
/** The strips go first: this long before the sections beside them. */
const STRIP_LEAD_MS = 100;
const STRIP_MS = 400;
/** The word: when its last letter starts, each one before it after that, how long a letter takes, and the size it grows from. */
const WORD_FROM_MS = 1050;
const WORD_STEP_MS = 20;
const WORD_LETTER_MS = 240;
const WORD_FROM_SCALE = 0.8;
/** The longest piece of a mark drawn straight, in ribbon px. */
const MARK_STEP_PX = 60;

/** How much of the camera's climb is left this long after it started (easeOutQuart). */
export const climbLeft = (elapsed: number) => (1 - clamp01(elapsed / CLIMB_MS)) ** 4;

/** The hand's dots on screen: their spacing in CSS pixels, and their radius against it. */
const DOT_PITCH_PX = 5;
/** Narrow screens get finer dots, as the coil is smaller there: this many across, down to this spacing. */
const DOTS_ACROSS = 180;
const MIN_DOT_PITCH_PX = 2.5;
const DOT_RADIUS = 0.4;
/** Samples across each dot, for how much of it is covered. */
const SAMPLES = 3;
/** The wireframe's lines: how wide, in dots, and how bright where they cover a dot. */
const LINE_DOTS = 1;
const LINE_LIGHT = 0.95;
/** How much nearer (as a share of its distance) a line counts as than the faces it borders, so they don't cover it. */
const LINE_LIFT = 0.01;

/** The opening's edge: how uneven it is, as a share of the screen's height, and how wide its dither is, in dots. */
const EDGE_WOBBLE = 0.35;
const EDGE_FEATHER = 13;

/**
 * What a triangle is: the ribbon's outer face or the rest of the ribbon, or part of a flipping panel: the opening it turns in, the
 * half inside that, seen only through it, the half sticking out, the black beside that, kept to the face, or its outline, kept off
 * the ribbon.
 */
type Layer = 'face' | 'ribbon' | 'opening' | 'inside' | 'panel' | 'gap' | 'outline';
/** What a sample shows, as far as a flipping panel cares. From OPENING up it is an opening, each its own number. */
const OTHER = 0;
const RIM = 1;
const FACE = 2;
const OPENING = 3;

/** How far up the ribbon a mark reaches. */
const markTop = (mark: DotsMark) => {
	switch (mark.kind) {
		// A flipping panel leans past its own place.
		case 'box': return mark.enter === 'flip' ? mark.x - mark.w : mark.x;
		case 'dot': return mark.x - mark.r;
		case 'solid': return Math.min(...mark.bars.filter((_, i) => i % 4 === 0));
		case 'word': return mark.letters[0].x;
		default: return mark.x0;
	}
};

/** Where along the ribbon a mark is. */
const markMiddle = (mark: DotsMark) =>
	mark.kind === 'line' || mark.kind === 'strip' ? (mark.x0 + mark.x1) / 2 : mark.kind === 'box' ? mark.x + mark.w / 2 : mark.x;

/** How long a mark takes to come in. */
const markMs = (mark: DotsMark) => {
	if (mark.kind === 'dot') return MARK_DOT_MS;
	if (mark.kind === 'box' && mark.enter === 'flip') return MARK_FLIP_MS;
	if ((mark.kind === 'box' || mark.kind === 'solid') && mark.enter === 'dither') return MARK_DITHER_MS;
	return mark.kind === 'solid' ? MARK_SOLID_MS : MARK_MS;
};

const fract = (v: number) => v - Math.floor(v);
const smoothstep = (from: number, to: number, v: number) => {
	const t = clamp01((v - from) / (to - from));
	return t * t * (3 - 2 * t);
};

// The noise and dither of MOSAIC_DITHER_GLSL (horizons-mask.ts).
const hash = (x: number, y: number) => {
	const px = fract(x * 123.34);
	const py = fract(y * 456.21);
	const d = px * (px + 45.32) + py * (py + 45.32);
	return fract((px + d) * (py + d));
};
const valueNoise = (x: number, y: number) => {
	const ix = Math.floor(x);
	const iy = Math.floor(y);
	const fx = x - ix;
	const fy = y - iy;
	const ux = fx * fx * (3 - 2 * fx);
	const uy = fy * fy * (3 - 2 * fy);
	const low = hash(ix, iy) * (1 - ux) + hash(ix + 1, iy) * ux;
	const high = hash(ix, iy + 1) * (1 - ux) + hash(ix + 1, iy + 1) * ux;
	return low * (1 - uy) + high * uy;
};
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

type Canvas = HTMLCanvasElement | OffscreenCanvas;

/** One of the ribbon's broad faces, as where its upper and lower corners are in a cross-section. */
interface Face {
	px: Float32Array;
	total: number;
	top: number;
	bottom: number;
}

export class IntroDots {
	private readonly ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
	private readonly gridCanvas: Canvas;
	private readonly gridCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
	/** The opening's own: Safari draws late, so on the grid's the cover would take the spiral's place before it is drawn. */
	private readonly coverCanvas: Canvas;
	private readonly coverCtx: CanvasRenderingContext2D;
	private mask: CanvasPattern | null = null;

	private camera: DotsCamera | null = null;
	private coil: DotsCoil | null = null;
	/** The marks from the bottom of the ribbon up, by where each one ends. */
	private marks: { mark: DotsMark; top: number; start: number }[] = [];
	/** The coil's lowest and highest points. */
	private floorY = 0;
	private topY = 0;
	/** How far above its own place the camera is; negative while it is still climbing. */
	private rise = 0;
	/** How far the section being drawn has faded in. */
	private glow = 1;
	/** The share of the dots being drawn, dithered. */
	private coverage = 1;
	/** The face being drawn on. */
	private face: Face = { px: new Float32Array(0), total: 1, top: 0, bottom: 0 };
	/** The number of the last flipping panel's opening. */
	private slot = OPENING;
	private phase: 'wait' | 'intro' | 'done' = 'wait';
	private frame: number | null = null;

	private width = 0;
	private height = 0;
	/** Device pixels between dots, and from the canvas's corner to the first dot's cell. */
	private pitch = 5;
	private originX = 0;
	private originY = 0;
	private cols = 0;
	private rows = 0;
	private image: ImageData | null = null;
	/** The cells still black during the opening. */
	private cover: ImageData | null = null;
	private opening: { start: number; ms: number } | null = null;
	/** Per sample: 1 / depth (0 where empty) and whether it is on a line. */
	private depth = new Float32Array(0);
	private light = new Float32Array(0);
	/** Per sample: how far what is in front of that line has faded in, on the same scale. */
	private veil = new Float32Array(0);
	/** OTHER, RIM, FACE or an opening's number. */
	private shows = new Uint8Array(0);
	/** The samples drawn on, as min x, min y, max x, max y. */
	private bounds = [0, 0, -1, -1];

	/** Every cross-section's corners in camera space, for the marks. */
	private placed = new Float64Array(0);
	// Kept to be written over, as they are needed many times a frame.
	private readonly wasFront = [false, false, false, false];
	private readonly stripWasFront = [false, false, false, false];
	private readonly lower = new Float64Array(12);
	private readonly upper = new Float64Array(12);
	private readonly from = new Float64Array(3);
	private readonly to = new Float64Array(3);
	private readonly fillCorners = new Float64Array(12);
	private readonly flipAxes = new Float64Array(15);

	private startedAt = 0;
	private askedToOpen = false;

	constructor(
		private readonly canvas: Canvas,
		private readonly makeCanvas: () => Canvas,
		private readonly nextFrame: (draw: (now: number) => void) => number,
		/** Told how far above its own place the camera started: below it, so negative. */
		private readonly onReadyToOpen: (startRise: number) => void,
	) {
		this.ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
		this.gridCanvas = makeCanvas();
		this.gridCtx = this.gridCanvas.getContext('2d') as CanvasRenderingContext2D;
		this.coverCanvas = makeCanvas();
		this.coverCtx = this.coverCanvas.getContext('2d') as CanvasRenderingContext2D;
	}

	handle(message: DotsMessage): void {
		switch (message.type) {
			case 'size':
				this.resize(message.width, message.height, message.pixelRatio);
				break;
			case 'camera':
				this.camera = message.camera;
				break;
			case 'coil':
				this.coil = message.coil;
				this.marks = message.coil.marks
					.map((mark) => ({ mark, top: markTop(mark), start: this.markStart(mark, message.coil) }))
					.sort((a, b) => b.top - a.top);
				this.floorY = Infinity;
				this.topY = -Infinity;
				for (let i = 1; i < this.coil.corners.length; i += 3) {
					this.floorY = Math.min(this.floorY, this.coil.corners[i]);
					this.topY = Math.max(this.topY, this.coil.corners[i]);
				}
				break;
			case 'start':
				if (this.phase !== 'wait') return;
				this.phase = 'intro';
				this.startedAt = performance.now();
				if (message.instant) {
					this.phase = 'done';
					this.askToOpen();
				}
				break;
			case 'open':
				this.opening = { start: performance.now(), ms: message.ms };
				this.coverAll();
				break;
		}
		this.schedule();
	}

	private schedule() {
		if (this.frame !== null || this.width === 0) return;
		this.frame = this.nextFrame(this.draw);
	}

	private readonly draw = () => {
		this.frame = null;
		// Not the frame's own time, which is only roughly in step with the clock the messages are timed by.
		this.paint(performance.now());
		if (this.phase === 'intro' || (this.opening && performance.now() - this.opening.start < this.opening.ms)) this.schedule();
	};

	private resize(width: number, height: number, pixelRatio: number) {
		this.width = Math.max(1, Math.round(width * pixelRatio));
		this.height = Math.max(1, Math.round(height * pixelRatio));
		this.canvas.width = this.width;
		this.canvas.height = this.height;
		// Whole device pixels, so every dot is the same. A dot's centre sits in the middle of the screen.
		this.pitch = Math.max(2, Math.round(Math.min(DOT_PITCH_PX, Math.max(MIN_DOT_PITCH_PX, width / DOTS_ACROSS)) * pixelRatio));
		this.originX = (((this.width - this.pitch) / 2) % this.pitch) - this.pitch;
		this.originY = (((this.height - this.pitch) / 2) % this.pitch) - this.pitch;
		this.cols = Math.ceil((this.width - this.originX) / this.pitch);
		this.rows = Math.ceil((this.height - this.originY) / this.pitch);
		this.gridCanvas.width = this.cols;
		this.gridCanvas.height = this.rows;
		this.coverCanvas.width = this.cols;
		this.coverCanvas.height = this.rows;
		this.image = this.gridCtx.createImageData(this.cols, this.rows);
		this.cover = this.coverCtx.createImageData(this.cols, this.rows);
		this.coverAll();
		const dots = this.cols * this.rows;
		this.depth = new Float32Array(dots * SAMPLES * SAMPLES);
		this.light = new Float32Array(dots * SAMPLES * SAMPLES);
		this.veil = new Float32Array(dots * SAMPLES * SAMPLES);
		this.shows = new Uint8Array(dots * SAMPLES * SAMPLES);
		this.bounds = [0, 0, -1, -1];
		this.buildMask();
	}

	private buildMask() {
		const tile = this.makeCanvas();
		tile.width = tile.height = this.pitch;
		const ctx = tile.getContext('2d') as CanvasRenderingContext2D;
		ctx.arc(this.pitch / 2, this.pitch / 2, this.pitch * DOT_RADIUS, 0, 2 * Math.PI);
		ctx.fill();
		this.mask = this.ctx.createPattern(tile as HTMLCanvasElement, 'repeat');
	}

	/** Where the camera's climb starts. The bottom's view is as far above it as the site's is below the top. */
	private startRise() {
		if (!this.camera) return 0;
		const targetY = this.camera.target[1];
		return FADE_DOWN * Math.min(0, this.floorY + Math.max(0, this.topY - targetY) - targetY);
	}

	private askToOpen() {
		if (this.askedToOpen) return;
		this.askedToOpen = true;
		this.onReadyToOpen(this.startRise());
	}

	private coverAll() {
		if (this.cover) new Uint32Array(this.cover.data.buffer).fill(0xff000000);
	}

	private paint(now: number) {
		this.clear();
		if (this.phase !== 'wait' && this.coil && this.camera) {
			let progress = 1;
			let toClimb = 0;
			if (this.phase === 'intro') {
				const elapsed = now - this.startedAt;
				progress = fadeProgress(elapsed);
				toClimb = climbLeft(elapsed);
				if (elapsed >= OPEN_AT_MS) this.askToOpen();
				if (elapsed >= CLIMB_MS) this.phase = 'done';
			}
			this.rise = this.startRise() * toClimb;
			this.drawCoil(this.coil, this.camera, progress, this.phase === 'intro' ? now - this.startedAt : Infinity);
		}
		this.present(now);
	}

	private clear() {
		const stride = this.cols * SAMPLES;
		const [x0, y0, x1, y1] = this.bounds;
		for (let y = y0; y <= y1; y++) {
			this.depth.fill(0, y * stride + x0, y * stride + x1 + 1);
			this.shows.fill(0, y * stride + x0, y * stride + x1 + 1);
		}
		this.bounds = [stride, this.rows * SAMPLES, -1, -1];
	}

	/**
	 * Draws the coil and its marks, faded in as far up as `progress` says. It goes up the ribbon, so what is behind a part
	 * that is still fading in has been drawn by then and is covered only as far as that part has faded in.
	 */
	private drawCoil({ corners, px }: DotsCoil, camera: DotsCamera, progress: number, elapsed: number) {
		const count = px.length;
		if (this.placed.length !== corners.length) this.placed = new Float64Array(corners.length);
		const { placed } = this;

		// Everything from here on is in camera space: x right, y up, z away.
		const { position, right, up, back } = camera;
		const eyeY = position[1] + this.rise;
		const place = (at: number, out: Float64Array, to: number) => {
			const x = corners[at] - position[0];
			const y = corners[at + 1] - eyeY;
			const z = corners[at + 2] - position[2];
			out[to] = right[0] * x + right[1] * y + right[2] * z;
			out[to + 1] = up[0] * x + up[1] * y + up[2] * z;
			out[to + 2] = -(back[0] * x + back[1] * y + back[2] * z);
		};

		for (let at = 0; at < placed.length; at += 3) place(at, placed, at);

		const total = px[count - 1];
		// The corners go outer, outer, inner, inner; which of the outer two is the upper one depends on the way the coil turns.
		const upFirst = corners[4] > corners[1];
		const faces = [
			{ px, total, top: upFirst ? 3 : 0, bottom: upFirst ? 0 : 3 },
			{ px, total, top: upFirst ? 6 : 9, bottom: upFirst ? 9 : 6 },
		];
		let next = 0;
		const ring = (i: number) => placed.subarray(i * 12, i * 12 + 12);
		for (let i = 1; i < count; i++) {
			this.glow = this.glowAt(px[i] / total, progress);
			if (i === 1) this.cap(ring(0));
			this.section(ring(i - 1), ring(i), i === 1, this.wasFront, true);
			if (i === count - 1) this.cap(ring(i));
			for (; next < this.marks.length && (i === count - 1 || total - this.marks[next].top <= px[i]); next++) {
				const { mark, start } = this.marks[next];
				this.drawMark(mark, start, faces, progress, elapsed);
			}
		}
	}

	/** The faces and edges from one cross-section to the next. */
	private section(lower: Float64Array, upper: Float64Array, first: boolean, wasFront: boolean[], ribbon = false) {
		const edge = ribbon ? 'ribbon' : undefined;
		for (let c = 0; c < 4; c++) {
			const a = c * 3;
			const b = ((c + 1) & 3) * 3;
			const front = this.quad(lower, a, lower, b, upper, b, upper, a, ribbon && c === 0 ? 'face' : edge);
			this.line(lower, a, upper, a, edge);
			// The outline of a curved face is where it turns away from the camera.
			if (!first && front !== wasFront[c]) this.line(lower, a, lower, b, edge);
			wasFront[c] = front;
		}
	}

	private drawWord({ letters }: DotsMark & { kind: 'word' }, progress: number, elapsed: number) {
		letters.forEach(({ x, y, bars }, i) => {
			const u = clamp01((elapsed - WORD_FROM_MS - (letters.length - 1 - i) * WORD_STEP_MS) / WORD_LETTER_MS);
			if (u === 0) return;
			const eased = 1 - (1 - u) ** 3;
			const scale = WORD_FROM_SCALE + (1 - WORD_FROM_SCALE) * eased;
			// Never ahead of the banner it is on.
			this.glow = eased * this.glowAt(1 - x / this.face.total, progress);
			if (this.glow === 0) return;
			for (let k = 0; k < bars.length; k += 4) {
				this.markFill(x + (bars[k] - x) * scale, y + (bars[k + 1] - y) * scale, x + (bars[k + 2] - x) * scale, y + (bars[k + 3] - y) * scale);
			}
		});
	}

	private drawStrip({ x0, x1, y, to }: DotsMark & { kind: 'strip' }, faces: Face[], progress: number, elapsed: number) {
		const { lower, upper } = this;
		const [{ total }] = faces;
		// From the bottom up, like the ribbon.
		const steps = Math.ceil((x1 - x0) / MARK_STEP_PX);
		let drawn = 0;
		for (let i = 0; i <= steps; i++) {
			const x = x1 + (x0 - x1) * (i / steps);
			const u = clamp01((elapsed - this.startAhead(x, total, STRIP_MS, startAt(x, total) - STRIP_LEAD_MS)) / STRIP_MS);
			this.glow = this.glowAt(1 - x / total, progress);
			if (u === 0 || this.glow === 0) break;
			const rise = y + (to - y) * (1 - (1 - u) ** 3);
			// The same way round as the ribbon's corners: outer, outer, inner, inner.
			for (let c = 0; c < 4; c++) {
				this.face = faces[c < 2 ? 0 : 1];
				const upperCorner = this.face.top === c * 3;
				this.onFace(x, upperCorner ? Math.min(y, rise) : Math.max(y, rise), 0, upper, c * 3);
			}
			if (drawn === 0) this.cap(upper);
			else this.section(lower, upper, drawn === 1, this.stripWasFront);
			lower.set(upper);
			drawn++;
		}
		if (drawn > 1) this.cap(lower);
	}

	/** When a mark that takes this long starts: `start`, or for the lower ones long enough before the intro shows to be part done. */
	private startAhead(x: number, total: number, ms: number, start: number, easesOut = true) {
		const from = this.coil?.aheadFrom ?? total;
		if (x <= from) return start;
		const there = (AHEAD * (x - from)) / (total - from);
		// Where a cubic ease out has got that much done.
		return AHEAD_AT_MS - ms * (easesOut ? 1 - Math.cbrt(1 - there) : there);
	}

	/** How far in the fade is at a share of the ribbon from its bottom. */
	private glowAt(share: number, progress: number) {
		return smoothstep(0, FADE_LENGTH, progress * (FADE_DOWN + FADE_LENGTH) - Math.max(0, share - 1 + FADE_DOWN));
	}

	/** When a mark starts coming in: one after another up the ribbon, from its bottom end to its top. */
	private markStart(mark: DotsMark, { px }: DotsCoil) {
		return startAt(mark.kind === 'line' ? mark.x1 : markMiddle(mark), px[px.length - 1]);
	}

	/** Draws a mark on whichever of the ribbon's broad faces the camera sees. */
	private drawMark(mark: DotsMark, start: number, faces: Face[], progress: number, elapsed: number) {
		const [{ total }] = faces;
		if (mark.kind === 'strip') {
			this.drawStrip(mark, faces, progress, elapsed);
			return;
		}
		if (mark.kind === 'word') {
			this.face = faces[0];
			this.drawWord(mark, progress, elapsed);
			return;
		}
		const middle = markMiddle(mark);
		const solid = mark.kind === 'solid';
		const flips = mark.kind === 'box' && mark.enter === 'flip';
		const dithers = (mark.kind === 'box' || solid) && mark.enter === 'dither';
		const ms = markMs(mark);
		const wait = mark.kind === 'box' || solid ? (mark.wait ?? 0) : 0;
		const u = clamp01((elapsed - wait - this.startAhead(middle, total, ms, start, mark.kind !== 'dot' && !dithers)) / ms);
		const glow = this.glowAt(1 - middle / total, progress) * (solid ? 1 : MARK_LIGHT);

		let eased = dithers ? Math.ceil(u) : 1 - (1 - u) ** 3;
		if ((mark.kind === 'box' || solid) && mark.enter === 'sweep' && mark.w) {
			const front = total * (FADE_DOWN + MARKS_AT - progress * (FADE_DOWN + FADE_LENGTH));
			eased = clamp01((middle + mark.w / 2 - front) / mark.w);
		}
		if (eased === 0 || glow === 0) return;
		this.coverage = dithers ? u : 1;
		for (this.face of faces) {
			const outer = this.face === faces[0];
			this.glow = glow;
			if (mark.kind === 'dot') {
				this.glow *= u;
				this.markFill(mark.x - mark.r, mark.y - mark.r, mark.x + mark.r, mark.y + mark.r);
			} else if (mark.kind === 'solid') {
				this.markSolid(mark, eased, outer);
			} else if (mark.kind === 'line') {
				this.markLine(mark.x1, mark.y1, mark.x1 + (mark.x0 - mark.x1) * eased, mark.y1 + (mark.y0 - mark.y1) * eased);
			} else if (flips && outer) {
				this.glow *= clamp01((u * ms) / FLIP_FADE_IN_MS);
				this.markFlip(mark, u);
			} else {
				this.markBox(mark, eased);
			}
		}
		this.coverage = 1;
	}

	private markBox({ enter, x, y, w, h }: DotsMark & { kind: 'box' }, eased: number) {
		const sweep = enter === 'sweep';
		const halfW = (w / 2) * eased;
		const halfH = (h / 2) * (sweep ? 1 : eased);
		const cx = sweep ? x + w - halfW : x + w / 2;
		const cy = y + h / 2;
		this.markLine(cx - halfW, cy - halfH, cx + halfW, cy - halfH);
		this.markLine(cx + halfW, cy - halfH, cx + halfW, cy + halfH);
		this.markLine(cx + halfW, cy + halfH, cx - halfW, cy + halfH);
		this.markLine(cx - halfW, cy + halfH, cx - halfW, cy - halfH);
	}

	/**
	 * A panel flipping as DVD1's do in the site: flat and stiff, about its own upright middle line, so one half swings out past the
	 * ribbon and the other back into its opening. Its front is white and its back black.
	 */
	private markFlip({ from = 0, x, y, w, h }: DotsMark & { kind: 'box' }, u: number) {
		const cx = x + w / 2;
		const cy = y + h / 2;
		if (!this.faces(cx)) return;
		const angle = (1 + FLIP_SPRING * u) * Math.exp(-FLIP_SPRING * u) * Math.acos(from);
		const cos = Math.cos(angle);
		const sin = Math.sin(angle);
		const { flipAxes: at } = this;
		this.onFace(cx, cy, 0, at, 0);
		this.onFace(cx, cy, w / 2, at, 3);
		this.onFace(x, cy, 0, at, 6);
		this.onFace(x + w, cy, 0, at, 9);
		this.onFace(cx, y, 0, at, 12);
		const c = this.fillCorners;
		/** The panel from one place across it to another (-1 to 1), turned this far. */
		const part = (left: number, right: number, across: number, out: number) => {
			for (let i = 0; i < 4; i++) {
				// Upper left, upper right, lower right, lower left.
				const side = i === 0 || i === 3 ? left : right;
				const up = i < 2 ? 1 : -1;
				for (let k = 0; k < 3; k++) {
					const middle = at[k];
					c[i * 3 + k] = middle + ((at[9 + k] - at[6 + k]) / 2) * across * side + (at[3 + k] - middle) * out * side + (at[12 + k] - middle) * up;
				}
			}
			return c;
		};
		this.slot = this.slot >= 255 ? OPENING : this.slot + 1;
		// Just behind the face, so a panel that is back in it covers it.
		for (let i = 0, opening = part(-1, 1, 1, 0); i < 12; i++) opening[i] *= 1.004;
		this.fill(c, 0, 'opening');
		part(-1, 1, cos, sin);
		const [ax, ay] = this.project(c, 0);
		const [bx, by] = this.project(c, 3);
		const [dx, dy] = this.project(c, 9);
		const white = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax) > 0;
		this.glow /= MARK_LIGHT;
		if (white) {
			const light = LINE_LIGHT * this.glow;
			this.fill(part(-1, 0, cos, sin), light, 'inside');
			this.fill(part(0, 1, cos, sin), light, 'panel');
			// Just behind it, so it stays apart from the panels it swings in front of.
			for (let i = 0, wide = part(0, 1 + 2 * FLIP_GAP, cos, sin); i < 12; i++) wide[i] *= 1.002;
			this.fill(c, 0, 'gap');
		} else {
			this.fill(part(0, 1, cos, sin), 0, 'panel');
			for (let i = 0; i < 3; i++) this.line(c, i * 3, c, i * 3 + 3, 'outline');
		}
	}

	private markSolid({ enter, w = 0, face, x, y, bars }: DotsMark & { kind: 'solid' }, eased: number, outer: boolean) {
		if (face && (face === 'outer') !== outer) return;
		const count = enter === 'draw' ? Math.ceil((bars.length / 4) * eased) * 4 : bars.length;
		const down = enter === 'open' ? eased : 1;
		const left = enter === 'sweep' ? x + w / 2 - w * eased : -Infinity;
		for (let i = 0; i < count; i += 4) {
			const x0 = Math.max(bars[i], left);
			if (bars[i + 2] > x0) this.markFill(x0, y + (bars[i + 1] - y) * down, bars[i + 2], y + (bars[i + 3] - y) * down);
		}
	}

	/** A line on the ribbon, following its curve. */
	private markLine(x0: number, y0: number, x1: number, y1: number) {
		const steps = Math.max(1, Math.ceil(Math.abs(x1 - x0) / MARK_STEP_PX));
		let seen = this.faces(x0);
		this.onFace(x0, y0, 0, this.from, 0);
		for (let i = 1; i <= steps; i++) {
			const t = i / steps;
			const x = x0 + (x1 - x0) * t;
			const sees = this.faces(x);
			this.onFace(x, y0 + (y1 - y0) * t, 0, this.to, 0);
			if (seen && sees) this.line(this.from, 0, this.to, 0);
			this.from.set(this.to);
			seen = sees;
		}
	}

	/** A solid rectangle on the ribbon. */
	private markFill(x0: number, y0: number, x1: number, y1: number) {
		if (!this.faces((x0 + x1) / 2)) return;
		const c = this.fillCorners;
		this.onFace(x0, y0, 0, c, 0);
		this.onFace(x1, y0, 0, c, 3);
		this.onFace(x1, y1, 0, c, 6);
		this.onFace(x0, y1, 0, c, 9);
		this.fill(c, LINE_LIGHT * this.glow);
	}

	/** Fills the shape between four corners, just in front of where they are. */
	private fill(c: Float64Array, value: number, layer?: Layer) {
		if (c[2] < 0.1 || c[5] < 0.1 || c[8] < 0.1 || c[11] < 0.1) return;
		const [ax, ay, aw] = this.project(c, 0);
		const [bx, by, bw] = this.project(c, 3);
		const [cx, cy, cw] = this.project(c, 6);
		const [dx, dy, dw] = this.project(c, 9);
		// Not as far in front as lines, so a shape's outline stays on top of it.
		const near = 1 + LINE_LIFT * 0.9;
		this.triangle(ax, ay, aw * near, bx, by, bw * near, cx, cy, cw * near, value, layer);
		this.triangle(ax, ay, aw * near, cx, cy, cw * near, dx, dy, dw * near, value, layer);
	}

	/** The cross-section just below a place on the ribbon. */
	private ringAt(x: number) {
		const { px, total } = this.face;
		let low = 0;
		let high = px.length - 2;
		while (low < high) {
			const middle = (low + high + 1) >> 1;
			if (px[middle] <= total - x) low = middle;
			else high = middle - 1;
		}
		return low;
	}

	/** Whether the camera sees this face there. */
	private faces(x: number) {
		const { placed } = this;
		const at = this.ringAt(x) * 12 + this.face.top;
		// The same corner on the ribbon's other broad face.
		const across = 9 - 2 * this.face.top;
		let towards = 0;
		for (let k = 0; k < 3; k++) towards += (placed[at + k] - placed[at + across + k]) * placed[at + k];
		return towards < 0;
	}

	/** Puts a place on the face, or this far off it, in camera space. */
	private onFace(x: number, y: number, lift: number, out: Float64Array, to: number) {
		const { px, total, top, bottom } = this.face;
		const { placed } = this;
		const ring = this.ringAt(x);
		const along = (total - x - px[ring]) / (px[ring + 1] - px[ring]);
		const down = y / RIBBON_PX;
		const off = lift / RIBBON_THICKNESS_PX;
		for (let k = 0; k < 3; k++) {
			const at = ring * 12 + k;
			const upper = placed[at + top] + (placed[at + 12 + top] - placed[at + top]) * along;
			const lower = placed[at + bottom] + (placed[at + 12 + bottom] - placed[at + bottom]) * along;
			out[to + k] = upper + (lower - upper) * down + (placed[at + top] - placed[at + 9 - top]) * off;
		}
	}

	private cap(ring: Float64Array) {
		this.quad(ring, 0, ring, 3, ring, 6, ring, 9);
		for (let c = 0; c < 4; c++) this.line(ring, c * 3, ring, ((c + 1) & 3) * 3);
	}

	/** Blacks out what is behind a face. Returns which side of it the camera is on. */
	private quad(
		a: Float64Array, ai: number, b: Float64Array, bi: number, c: Float64Array, ci: number, d: Float64Array, di: number, layer?: Layer,
	): boolean {
		// Across the diagonals, so it holds where two corners meet.
		const ux = c[ci] - a[ai];
		const uy = c[ci + 1] - a[ai + 1];
		const uz = c[ci + 2] - a[ai + 2];
		const vx = d[di] - b[bi];
		const vy = d[di + 1] - b[bi + 1];
		const vz = d[di + 2] - b[bi + 2];
		const facing = (uy * vz - uz * vy) * a[ai] + (uz * vx - ux * vz) * a[ai + 1] + (ux * vy - uy * vx) * a[ai + 2];
		if (a[ai + 2] > 0.1 && b[bi + 2] > 0.1 && c[ci + 2] > 0.1 && d[di + 2] > 0.1) {
			const p = this.project(a, ai);
			const q = this.project(b, bi);
			const r = this.project(c, ci);
			const s = this.project(d, di);
			this.triangle(...p, ...q, ...r, 0, layer);
			this.triangle(...p, ...r, ...s, 0, layer);
		}
		return facing > 0;
	}

	private line(a: Float64Array, ai: number, b: Float64Array, bi: number, layer?: Layer) {
		if (this.glow === 0 || a[ai + 2] < 0.1 || b[bi + 2] < 0.1) return;
		const value = LINE_LIGHT * this.glow;
		const [x0, y0, z0] = this.project(a, ai);
		const [x1, y1, z1] = this.project(b, bi);
		const length = Math.hypot(x1 - x0, y1 - y0);
		const half = (LINE_DOTS * SAMPLES) / 2;
		// Along the line, half its width long, so its ends are square and meet the next line's.
		const dx = length > 1e-6 ? ((x1 - x0) / length) * half : half;
		const dy = length > 1e-6 ? ((y1 - y0) / length) * half : 0;
		const w0 = z0 * (1 + LINE_LIFT);
		const w1 = z1 * (1 + LINE_LIFT);
		this.triangle(x0 - dx - dy, y0 - dy + dx, w0, x0 - dx + dy, y0 - dy - dx, w0, x1 + dx + dy, y1 + dy - dx, w1, value, layer);
		this.triangle(x0 - dx - dy, y0 - dy + dx, w0, x1 + dx + dy, y1 + dy - dx, w1, x1 + dx - dy, y1 + dy + dx, w1, value, layer);
	}

	/** Where a point falls among the samples, and 1 / its depth. */
	private project(point: Float64Array, at: number): [number, number, number] {
		const perSample = SAMPLES / this.pitch;
		const w = 1 / point[at + 2];
		const zoom = (this.height / 2 / (this.camera?.halfHeight ?? 1)) * perSample * w;
		return [
			(this.width / 2 - this.originX) * perSample + point[at] * zoom,
			(this.height / 2 - this.originY) * perSample - point[at + 1] * zoom,
			w,
		];
	}

	/** Fills a triangle's samples, where nothing nearer is, with a line's light or, at 0, a face's black. */
	private triangle(
		x0: number, y0: number, aw: number, x1: number, y1: number, bw: number, x2: number, y2: number, cw: number, value: number, layer?: Layer,
	) {
		const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
		if (Math.abs(area) < 1e-9) return;

		const stride = this.cols * SAMPLES;
		const top = Math.max(0, Math.ceil(Math.min(y0, y1, y2) - 0.5));
		const bottom = Math.min(this.rows * SAMPLES - 1, Math.floor(Math.max(y0, y1, y2) - 0.5));
		const left = Math.max(0, Math.ceil(Math.min(x0, x1, x2) - 0.5));
		const right = Math.min(stride - 1, Math.floor(Math.max(x0, x1, x2) - 0.5));
		if (top > bottom || left > right) return;
		const { bounds, depth, light, veil, shows, slot, coverage } = this;
		const hides = LINE_LIGHT * this.glow;
		if (left < bounds[0]) bounds[0] = left;
		if (top < bounds[1]) bounds[1] = top;
		if (right > bounds[2]) bounds[2] = right;
		if (bottom > bounds[3]) bounds[3] = bottom;

		// Each corner's weight at the first sample, and how it changes a sample across.
		const bx = (y2 - y0) / area;
		const cx = -(y1 - y0) / area;
		for (let y = top; y <= bottom; y++) {
			const dy = y + 0.5 - y0;
			const dx = left + 0.5 - x0;
			let wb = (dx * (y2 - y0) - dy * (x2 - x0)) / area;
			let wc = (dy * (x1 - x0) - dx * (y1 - y0)) / area;
			const dither = (Math.floor(y / SAMPLES) & 3) * 4;
			for (let at = y * stride + left, end = y * stride + right; at <= end; at++, wb += bx, wc += cx) {
				if (wb < 0 || wc < 0 || wb + wc > 1) continue;
				if (coverage < 1 && BAYER[dither + (Math.floor((at % stride) / SAMPLES) & 3)] > coverage) continue;
				const w = aw + (bw - aw) * wb + (cw - aw) * wc;
				if (layer === 'inside') {
					// Behind the face, so it goes by the opening alone, and leaves the depth at the face's.
					if (shows[at] === slot) {
						light[at] = value;
						veil[at] = 0;
					}
					continue;
				}
				if (w <= depth[at]) continue;
				if (layer === 'panel') {
					// Its black back, or its front as it fades in, must not make a hole in the ribbon's edges.
					if (value < light[at] && shows[at] === RIM) continue;
				} else if (layer === 'gap') {
					if (shows[at] < FACE) continue;
				} else if (layer === 'outline') {
					if (shows[at] !== OTHER) continue;
				} else shows[at] = layer === 'face' ? FACE : layer === 'ribbon' ? RIM : layer === 'opening' ? slot : OTHER;
				if (depth[at] === 0) light[at] = veil[at] = 0;
				depth[at] = w;
				if (value === 0) {
					if (hides > veil[at]) veil[at] = hides;
				} else {
					light[at] = value;
					veil[at] = 0;
				}
			}
		}
	}

	/** Averages the samples into dots and puts them on the canvas. */
	private present(now: number) {
		const { cols, rows, depth, light, veil, image, ctx, pitch } = this;
		if (!image || !this.mask) return;
		const stride = cols * SAMPLES;
		const x0 = Math.floor(this.bounds[0] / SAMPLES);
		const y0 = Math.floor(this.bounds[1] / SAMPLES);
		const x1 = Math.floor(this.bounds[2] / SAMPLES);
		const y1 = Math.floor(this.bounds[3] / SAMPLES);
		const pixels = new Uint32Array(image.data.buffer);
		pixels.fill(0);
		for (let y = y0; y <= y1; y++) {
			for (let x = x0; x <= x1; x++) {
				let sum = 0;
				// A face hides a line by how far it has come in against the line, dithered from dot to dot: not at all while it is
				// still black, and completely where the two fade in together.
				const threshold = BAYER[(y & 3) * 4 + (x & 3)];
				for (let sy = 0; sy < SAMPLES; sy++) {
					let at = (y * SAMPLES + sy) * stride + x * SAMPLES;
					for (let sx = 0; sx < SAMPLES; sx++, at++) {
						if (depth[at] !== 0 && veil[at] <= light[at] * threshold) sum += light[at];
					}
				}
				if (sum === 0) continue;
				// Lifted a little, as a line between two rows of dots shares its light between them.
				const grey = Math.round(Math.min(LINE_LIGHT, (sum / (SAMPLES * SAMPLES)) * 1.4) * 255);
				pixels[y * cols + x] = 0xff000000 | (grey << 16) | (grey << 8) | grey;
			}
		}
		this.gridCtx.putImageData(image, 0, 0);

		// Each grid pixel fills its cell, then the cells are cut down to dots.
		ctx.globalCompositeOperation = 'copy';
		ctx.imageSmoothingEnabled = false;
		ctx.drawImage(this.gridCanvas as HTMLCanvasElement, this.originX, this.originY, cols * pitch, rows * pitch);
		ctx.globalCompositeOperation = 'destination-in';
		this.mask.setTransform({ a: 1, b: 0, c: 0, d: 1, e: this.originX, f: this.originY });
		ctx.fillStyle = this.mask;
		ctx.fillRect(0, 0, this.width, this.height);
		ctx.globalCompositeOperation = 'destination-over';
		ctx.fillStyle = 'black';
		ctx.fillRect(0, 0, this.width, this.height);
		if (this.opening) {
			this.cutOpening(this.opening, now);
			ctx.globalCompositeOperation = 'destination-in';
			ctx.drawImage(this.coverCanvas as HTMLCanvasElement, this.originX, this.originY, cols * pitch, rows * pitch);
		}
	}

	/** Leaves the cover canvas filled wherever the opening has not reached. */
	private cutOpening({ start, ms }: { start: number; ms: number }, now: number) {
		const { cols, rows, cover } = this;
		if (!cover) return;
		const elapsed = now - start;
		const progress = ms > 0 ? openProgress(elapsed / ms) : 1;
		const span = Math.hypot(cols, rows);
		const wobble = rows * EDGE_WOBBLE;
		// Far enough past the bottom in the end for even the edge's highest part to have left the screen.
		const reach = wobble / 2 + EDGE_FEATHER;
		const front = progress * (rows + reach);
		const driftX = (1.7 * elapsed) / 1000;
		const driftY = (-1.1 * elapsed) / 1000;
		const pixels = new Uint32Array(cover.data.buffer);
		for (let y = 0, i = 0; y < rows; y++) {
			const from = y + 0.5 - front;
			for (let x = 0; x < cols; x++, i++) {
				// The noise drifts, but what has opened stays open.
				if (pixels[i] === 0) continue;
				let open: boolean;
				// The noise only matters near the edge.
				if (from > reach) open = false;
				else if (from < -reach) open = true;
				else {
					const nx = x / span;
					const ny = y / span;
					const n1 = valueNoise(nx * 3.2 + 3.7 + driftX, ny * 3.2 + 1.9 + driftY) - 0.5;
					const n2 = valueNoise(nx * 7.5 + 8.1 - driftX * 1.6, ny * 7.5 + 5.3 - driftY * 1.6) - 0.5;
					const edge = from + (n1 * 0.72 + n2 * 0.28) * wobble;
					open = 1 - smoothstep(-EDGE_FEATHER * 0.65, EDGE_FEATHER * 0.55, edge) >= BAYER[(y & 3) * 4 + (x & 3)];
				}
				pixels[i] = open ? 0 : 0xff000000;
			}
		}
		this.coverCtx.putImageData(cover, 0, 0);
	}
}
