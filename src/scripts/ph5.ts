import * as THREE from 'three';
import { DVD2_SECTION_PX } from './dvd2-flipdots';
import { PROJECT_MOSAIC_MASKS_GLSL, type ProjectMaskUniforms } from './horizons-mask';
import { bakeLuminatorLine, loadLuminatorFont } from './dot-matrix';
import { buildRibbonStripGeometry, RIBBON_HEIGHT_PX, type OutwardSurfaceSampler } from './ribbon-content';

// Figma PH5 51:8078, one 4068px strip on a black ground. Only its first ~2050px hold anything: a photo, a short bio, and
// "Random Favorite Things" (a dot-matrix of fading rows sliding left to right) under five sticky notes (90:9865 to
// 90:9926). The rest of the strip is black. The notes are real 3D paper stuck to the spiral by their darker top strip.
// Each rests slightly lifted; the one under the pointer tips its free part up off the ribbon a little more, as one flat
// sheet, and scrolling lifts them further.
// Backside 91:9978 is painted by the backside overlay from the constants below.
/** PH5 starts this far past the end of DVD2. */
const GAP_AFTER_DVD2_PX = 8;
export const PH5_SECTION_PX = { left: DVD2_SECTION_PX.left + DVD2_SECTION_PX.width + GAP_AFTER_DVD2_PX, width: 4068 } as const;

const TEXTURE_SCALE = 2;
const BLACK = '#000';

// Intro
const FONT_FAMILY = 'Allo';
export const PH5_PHOTO = { x: 16, y: 8, size: 184, radius: 8 } as const;
const PHOTO_URL = '/images/ph5/me.jpg';
// The photo is cropped to its middle: Figma scales it to the slot's width and lifts it by 39.07% of the slot.
const PHOTO_CROP_TOP = 0.3907;

interface TextRun {
	text: string;
	color?: string;
}
/** A paragraph in one size and font (Allo at 500 unless given); one without runs is an empty line of that size. */
interface TextPara {
	size: number;
	family?: string;
	weight?: number;
	runs?: TextRun[];
}
/**
 * Text laid out in a column `width` wide; `x` is the column's left edge, or its middle when centred. It hangs from `top`,
 * or, given `middle`, is centred on that line however many lines it wraps to.
 */
export interface TextBlock {
	x: number;
	top?: number;
	middle?: number;
	width: number;
	align?: 'left' | 'center';
	color: string;
	paras: TextPara[];
}
const line = (size: number, text: string, color?: string): TextPara => ({ size, runs: [{ text, color }] });
const HELVETICA = '"Helvetica Neue", Helvetica';

export const PH5_BIO: TextBlock = {
	x: 216,
	// Figma pins the bio to the ribbon's middle (top: 50% - 76px), so it stays centred beside the photo when the local
	// Allo, a little wider than Figma's, wraps it onto an extra line.
	middle: RIBBON_HEIGHT_PX / 2,
	width: 621,
	color: '#fff',
	paras: [
		{
			size: 16,
			runs: [
				{ text: 'Hi! I’m Manitej. ' },
				{ text: '(man-nuh-tehj) ', color: '#eb8996' },
				{ text: '(the guy on the right)', color: '#4f7995' },
			],
		},
		{ size: 16 },
		line(16, 'As a kid, I loved messing around with computers. I was always in awe by the fact that anyone had the ability to code anything, and I really wanted to be a part of that.'),
		{ size: 16 },
		line(16, 'I also always felt a need to creatively express myself, but I couldn’t make it happen on paper. Now I use code and design tools to make things I find visually unique.'),
	],
};
// The title ("sliding text", 163:1258): rows of the same line repeated end to end, 8px apart, each row starting at its
// own offset and clipped to the box. The top row alternates peach and 70% white; the rows below are white at falling
// opacity. The notes sit over most of it. Every row slides left to right forever, except the peach heading.
const TITLE_BOX = { x: 822, y: 8, w: 1002, h: 184 } as const;
const TITLE_TEXT = 'RANDOM FAVORITE THINGS';
const TITLE_SCALE = 3;
// It is drawn as a dot matrix at Luminator's own dot pitch (16 dots to the em), stepping right one LED column at a time.
const TITLE_DOT_PX = (34.946 * 3) / 48;
const TITLE_DOT_RADIUS = 0.4;
const TITLE_DOT_COLS = Math.floor(TITLE_BOX.w / TITLE_DOT_PX);
const TITLE_DOT_ROWS = Math.floor(TITLE_BOX.h / TITLE_DOT_PX);
/** One line plus the gap after it (473.022 + 8px), in LED columns: each row repeats on this period. */
const TITLE_PERIOD_DOTS = Math.round(481.022 / TITLE_DOT_PX);
// Luminator's cap tops sit this far below the top of its line box.
const TITLE_CAP_DROP_PX = 4.92;
const TITLE_GLYPH_ROWS = 16;
const TITLE_DOT_COLS_PER_SEC = 12;
const TITLE_UNLIT: [number, number, number] = [28, 28, 28];
// Figma lays a black gradient over the box's outer 10% at both ends (164:1286); the LEDs dim to black under it, in
// this many steps, so the box has no hard edge.
const TITLE_FADE_COLS = (TITLE_BOX.w * 0.1) / TITLE_DOT_PX;
const TITLE_FADE_STEPS = 16;
const PEACH: [number, number, number] = [248, 189, 175];
const WHITE: [number, number, number] = [255, 255, 255];
/** Mixed over black, so every LED is opaque and the unlit grid never shows through a lit one. */
const ledColor = ([r, g, b]: [number, number, number], alpha: number): [number, number, number] => [r * alpha, g * alpha, b * alpha];
const rgb = ([r, g, b]: [number, number, number]) => `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
/** How lit an LED column may be, 0 at the box's ends to 1 inside the fades, in whole steps. */
const TITLE_FADE = Array.from({ length: TITLE_DOT_COLS }, (_, col) => {
	const edge = Math.min(col + 0.5, TITLE_DOT_COLS - col - 0.5);
	return Math.round(Math.min(edge / TITLE_FADE_COLS, 1) * TITLE_FADE_STEPS) / TITLE_FADE_STEPS;
});
/** Each row: its line box's top and starting offset in the box (px), and the colours its copies cycle through. */
// The peach copy in the top row stays put, 111px in; the row's white copies slide behind it, hidden over its span.
const TITLE_FIXED_X = 111.022;
const TITLE_FIXED = {
	color: ledColor(PEACH, 1),
	from: Math.round(TITLE_FIXED_X / TITLE_DOT_PX),
	to: Math.round(TITLE_FIXED_X / TITLE_DOT_PX) + TITLE_PERIOD_DOTS,
} as const;
// Offsets are where each row's copies start, taken modulo the period (Figma starts them left of the box).
const TITLE_ROWS = [
	{ top: 3, x: TITLE_FIXED_X, colors: [ledColor(WHITE, 0.7)] },
	{ top: 51.01, x: 162.032, colors: [ledColor(WHITE, 0.6)] },
	{ top: 100.01, x: 129.032, colors: [ledColor(WHITE, 0.5)] },
	{ top: 149.01, x: 200.032, colors: [ledColor(WHITE, 0.4)] },
].map(({ top, x, colors }) => ({
	dotRow: Math.round((top + TITLE_CAP_DROP_PX) / TITLE_DOT_PX),
	dotCol: Math.round(x / TITLE_DOT_PX),
	colors,
}));
/** Backside only: the title's first line (the backside inks it black). */
export const PH5_FAVORITES_TITLE: TextBlock = {
	x: TITLE_BOX.x + TITLE_FIXED_X,
	top: TITLE_BOX.y + 3,
	width: 600,
	color: '#f8bdaf',
	paras: [{ size: 34.946, family: '"Luminator 8X16", monospace', weight: 400, runs: [{ text: TITLE_TEXT }] }],
};
/** Backside only: a row of hearts behind the sticky notes. */
export const PH5_HEARTS: TextBlock = { x: 912, top: 69, width: 1000, color: '#000', paras: [line(68.806, '♡ ♡ ♡ ♡ ♡ ♡ ♡ ♡ ♡')] };

// Sticky notes
export const PH5_NOTE_SIZE = 144.989;
interface NoteImage {
	url: string;
	/** The image's centre on the note, its size, and its clockwise tilt in degrees. */
	cx: number;
	cy: number;
	w: number;
	h: number;
	angle: number;
	blend: GlobalCompositeOperation;
	radius?: number;
	border?: number;
}
interface NoteSpec {
	/** The note's centre in the section and its clockwise tilt in degrees, as in Figma. */
	x: number;
	y: number;
	angle: number;
	color: string;
	/**
	 * The darker strip along the top where the note is stuck down: its SVG and box on the note, and how far down its bottom
	 * edge runs at the note's left and right sides. The paper is flat on the ribbon above that edge and free below it.
	 */
	stick: { url: string; x: number; w: number; h: number; left: number; right: number };
	images?: NoteImage[];
	texts?: TextBlock[];
}
export const PH5_NOTES: readonly NoteSpec[] = [
	{
		x: 997.122,
		y: 141.58,
		angle: -2.94,
		color: '#eb8996',
		stick: { url: '/images/ph5/stick-0.svg', x: 0, w: 144.989, h: 23.198, left: 23.198, right: 19.573 },
		texts: [
			{ x: 6.69, top: 11.874, width: 243, color: BLACK, paras: [line(27.463, 'Cold Brew')] },
			{ x: 72.66, top: 48.115, width: 129.04, align: 'center', color: BLACK, paras: [line(11.599, '(i still need to learn how to make it)')] },
			{ x: 70.52, top: 119.965, width: 129.04, align: 'center', color: BLACK, paras: [line(7.292, 'lowk coffee in general is really good')] },
		],
	},
	{
		x: 1177.365,
		y: 144.389,
		angle: 3.16,
		color: '#4f7995',
		stick: { url: '/images/ph5/stick-3.svg', x: 0, w: 145.276, h: 26.383, left: 23.198, right: 26.378 },
		images: [
			{ url: '/images/ph5/sticky-photo.png', cx: 72.446, cy: 72.672, w: 91.678, h: 120.747, angle: 3.28, blend: 'multiply', radius: 5.8, border: 1.45 },
		],
	},
	{
		x: 1340.122,
		y: 145.579,
		angle: -2.94,
		color: '#f8bdaf',
		stick: { url: '/images/ph5/stick-2.svg', x: 0, w: 145.296, h: 26.181, left: 23.198, right: 26.175 },
		texts: [
			{
				x: 6.74,
				top: 10.72,
				width: 133.977,
				color: BLACK,
				paras: [
					{ ...line(29.168, 'Signage'), family: HELVETICA, weight: 700 },
					{ size: 12.153 },
					{ ...line(12.153, 'including '), family: HELVETICA },
					{ ...line(12.153, 'but not limited to'), family: HELVETICA },
					{ ...line(9.723, 'highway signage, subway signage, types of signage, including flipdots and dotmatrix, etc.'), family: HELVETICA },
				],
			},
		],
	},
	{
		x: 1502.872,
		y: 95.802,
		angle: -2.74,
		color: '#eb8996',
		stick: { url: '/images/ph5/stick-4.svg', x: -1.12, w: 146.109, h: 30.349, left: 23.493, right: 30.383 },
		images: [{ url: '/images/ph5/sticky-t.png', cx: 75.065, cy: 71.491, w: 112.642, h: 112.642, angle: 0, blend: 'darken' }],
	},
	{
		x: 1670.177,
		y: 145.007,
		angle: 2.84,
		color: '#f8bdaf',
		stick: { url: '/images/ph5/stick-1.svg', x: -0.84, w: 145.831, h: 29.854, left: 29.854, right: 19.573 },
		images: [{ url: '/images/ph5/emoji.png', cx: 74.055, cy: 49.565, w: 77.024, h: 77.024, angle: -0.89, blend: 'darken' }],
		texts: [
			{ x: 70.52, top: 92.33, width: 134.984, align: 'center', color: BLACK, paras: [line(11.367, 'this emoji, which is a powerful tool to express both empathy and pain')] },
		],
	},
];
const NOTE_SCALE = 4;
const NOTE_BORDER = 1;
const NOTE_GRID = { u: 8, v: 24 } as const;
// The paper never bends: below the stuck strip it turns about the strip's bottom edge as one flat sheet, `curl` being the
// angle it makes with the ribbon. At rest each sits slightly lifted, each by its own amount (in PH5_NOTES order);
// hovering lifts it a little more and scrolling lifts it further, on a lightly damped spring.
const NOTE_REST_CURLS = [4, 2, 6, 3, 5].map((deg) => THREE.MathUtils.degToRad(deg));
const NOTE_HOVER_CURL = THREE.MathUtils.degToRad(8);
const NOTE_WIND_CURL = THREE.MathUtils.degToRad(10);
const NOTE_WIND_SPEED = 1.2;
// Each note catches the scroll by its own amount (in PH5_NOTES order), so they don't lift in lockstep.
const NOTE_WIND_WEIGHTS = [1, 0.75, 1.2, 0.9, 1.1] as const;
const LIFT_OMEGA = 14;
const LIFT_ZETA = 0.65;
const LIFT_REST_RAD = 1e-3;
const HINGE_DEPTH = 0.006; // world units the notes float above the ribbon face
const PHOTO_URLS = [
	PHOTO_URL,
	...new Set([
		...PH5_NOTES.flatMap((note) => [note.stick.url, ...(note.images ?? []).map((image) => image.url)]),
	]),
];

export function loadImage(src: string): Promise<HTMLImageElement | null> {
	return new Promise((resolve) => {
		const img = new Image();
		img.onload = () => resolve(img);
		img.onerror = () => resolve(null);
		img.src = src;
	});
}

/**
 * Lays out and paints a block of text, wrapping each paragraph at word boundaries. Lines are as tall as the font's own
 * ascent and descent, which is what Figma's "normal" line height means. `ink` paints every run in one colour.
 */
export function drawTextBlock(ctx: CanvasRenderingContext2D, block: TextBlock, ink?: string) {
	ctx.save();
	ctx.textAlign = 'left';
	ctx.textBaseline = 'alphabetic';
	const lines: { font: string; ascent: number; height: number; words: { word: string; color: string; width: number }[] }[] = [];
	for (const { size, family = `"${FONT_FAMILY}"`, weight = 500, runs } of block.paras) {
		const font = `${weight} ${size}px ${family}, -apple-system, BlinkMacSystemFont, sans-serif`;
		ctx.font = font;
		const metrics = ctx.measureText('Hg');
		const ascent = metrics.fontBoundingBoxAscent;
		const height = ascent + metrics.fontBoundingBoxDescent;
		if (!runs) {
			lines.push({ font, ascent, height, words: [] });
			continue;
		}
		// Words (and the spaces between them) keep their run's colour, so a line can change colour mid-way.
		const words = runs.flatMap(({ text, color }) =>
			text.split(/(\s+)/).filter(Boolean).map((word) => ({ word, color: ink ?? color ?? block.color, width: ctx.measureText(word).width })),
		);
		let line = { font, ascent, height, words: [] as typeof words };
		lines.push(line);
		let lineWidth = 0;
		for (const word of words) {
			const blank = !word.word.trim();
			if (!blank && line.words.length && lineWidth + word.width > block.width) {
				while (line.words.length && !line.words[line.words.length - 1].word.trim()) line.words.pop();
				line = { font, ascent, height, words: [] };
				lines.push(line);
				lineWidth = 0;
			}
			if (blank && !line.words.length) continue;
			line.words.push(word);
			lineWidth += word.width;
		}
	}
	const total = lines.reduce((sum, { height }) => sum + height, 0);
	let top = block.middle === undefined ? (block.top ?? 0) : block.middle - total / 2;
	for (const { font, ascent, height, words } of lines) {
		ctx.font = font;
		const width = words.reduce((sum, { word, width }) => sum + (word.trim() || words.at(-1)?.word !== word ? width : 0), 0);
		let x = block.align === 'center' ? block.x - width / 2 : block.x;
		for (const { word, color, width } of words) {
			ctx.fillStyle = color;
			ctx.fillText(word, x, top + ascent);
			x += width;
		}
		top += height;
	}
	ctx.restore();
}

/** Draws an image filling a box, cropped to the box's proportions about its middle (CSS `object-fit: cover`). */
function drawCover(ctx: CanvasRenderingContext2D, image: HTMLImageElement, x: number, y: number, w: number, h: number) {
	const scale = Math.max(w / image.naturalWidth, h / image.naturalHeight);
	const sw = w / scale;
	const sh = h / scale;
	ctx.drawImage(image, (image.naturalWidth - sw) / 2, (image.naturalHeight - sh) / 2, sw, sh, x, y, w, h);
}

/** The intro photo, cropped as in Figma. */
function drawPhoto(ctx: CanvasRenderingContext2D, photo: HTMLImageElement) {
	const { x, y, size, radius } = PH5_PHOTO;
	ctx.save();
	ctx.beginPath();
	ctx.roundRect(x, y, size, size, radius);
	ctx.clip();
	ctx.drawImage(photo, x, y - PHOTO_CROP_TOP * size, size, (size * photo.naturalHeight) / photo.naturalWidth);
	ctx.restore();
}

interface StuckNote {
	spec: NoteSpec;
	canvas: HTMLCanvasElement;
	texture: THREE.CanvasTexture;
	geometry: THREE.BufferGeometry;
	outward: 1 | -1;
	weight: number;
	/** The angle the bottom edge leaves the ribbon at, in radians: at rest, now, and how fast it is changing. */
	rest: number;
	curl: number;
	curlVel: number;
}

export class Ph5Overlay {
	readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
	/** The sticky notes, 3D paper stuck to the ribbon face. */
	readonly group = new THREE.Group();
	private readonly canvas = document.createElement('canvas');
	private readonly ctx: CanvasRenderingContext2D;
	private readonly texture: THREE.CanvasTexture;
	private disposed = false;
	private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	private onScreen = false;
	/** The title column, on its own strip so its motion repaints only its own small texture. */
	private readonly title: { mesh: THREE.Mesh; canvas: HTMLCanvasElement; texture: THREE.CanvasTexture };
	/** The title's glyphs as baked LED cells (alpha > 0 is lit), once the font has loaded. */
	private titleGlyphs: Uint8Array | null = null;
	/** The baked line's lit columns, [from, to): the fixed copy clears the sliding ones over these plus a gap each side. */
	private titleLit = { from: 0, to: TITLE_PERIOD_DOTS };
	/** How far the title rows have slid right, in LED columns, within one period: whole columns, and the time toward the next. */
	private titleShift = 0;
	private titleClock = 0;
	private readonly raycaster = new THREE.Raycaster();
	private readonly pointer = new THREE.Vector2();

	private readonly images = new Map<string, HTMLImageElement | null>();
	private readonly notes: StuckNote[] = [];
	private hoveredNote = -1;
	private wind = 0;

	// 3D placement
	private readonly geometries: THREE.BufferGeometry[] = [];
	private readonly materials: THREE.Material[] = [];
	private readonly textures: THREE.Texture[] = [];
	private readonly worldPerPx: number;
	private readonly halfA: number;
	private readonly halfB: number;
	private readonly forwardIsRight: boolean;

	constructor(
		private readonly sampler: OutwardSurfaceSampler,
		radialThickness: number,
		private readonly faceHeight: number,
		maskUniforms: ProjectMaskUniforms,
		private readonly requestRender: () => void,
	) {
		const { width } = PH5_SECTION_PX;
		this.worldPerPx = faceHeight / RIBBON_HEIGHT_PX;
		this.halfA = radialThickness * 0.5;
		this.halfB = faceHeight * 0.5;
		this.forwardIsRight = sampler.sampleAtOutwardArc(PH5_SECTION_PX.left * this.worldPerPx).forwardIsRight;
		this.canvas.width = width * TEXTURE_SCALE;
		this.canvas.height = RIBBON_HEIGHT_PX * TEXTURE_SCALE;
		this.ctx = this.canvas.getContext('2d')!;
		this.texture = new THREE.CanvasTexture(this.canvas);
		this.texture.minFilter = THREE.LinearFilter;
		this.texture.generateMipmaps = false;

		const geometry = buildRibbonStripGeometry(sampler, PH5_SECTION_PX.left, width, radialThickness, faceHeight);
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
		this.title = this.buildTitle(radialThickness, maskUniforms);

		this.buildNotes();
		this.paintStrip();
		this.paintTitle();
		void Promise.all([
			Promise.all(PHOTO_URLS.map((url) => loadImage(url).then((image) => this.images.set(url, image)))),
			loadLuminatorFont(),
			document.fonts.load(`500 14px "${FONT_FAMILY}"`).catch(() => []),
		]).then(() => {
			if (this.disposed) return;
			this.paintStrip();
			this.titleGlyphs = new Uint8Array(TITLE_PERIOD_DOTS * TITLE_GLYPH_ROWS * 4);
			bakeLuminatorLine({ text: TITLE_TEXT, rgb: [255, 255, 255], startRow: 0 }, this.titleGlyphs, {
				cols: TITLE_PERIOD_DOTS,
				rows: TITLE_GLYPH_ROWS,
			});
			const litCol = (col: number) =>
				Array.from({ length: TITLE_GLYPH_ROWS }, (_, row) => this.titleGlyphs![(row * TITLE_PERIOD_DOTS + col) * 4 + 3]).some((a) => a > 0);
			const cols = Array.from({ length: TITLE_PERIOD_DOTS }, (_, col) => col).filter(litCol);
			this.titleLit = { from: cols[0], to: cols[cols.length - 1] + 1 };
			this.paintTitle();
			this.notes.forEach((note) => this.paintNote(note));
			this.requestRender();
		});
	}

	/** Whether a sticky note is still curling toward where the hover and scroll want it. */
	private get curlSettling() {
		return this.notes.some((note, i) => note.curl !== this.curlTarget(i) || note.curlVel !== 0);
	}

	private curlTarget(index: number) {
		const wind = NOTE_WIND_CURL * this.notes[index].weight * Math.tanh(Math.abs(this.wind) / NOTE_WIND_SPEED);
		return this.notes[index].rest + (index === this.hoveredNote ? NOTE_HOVER_CURL : 0) + wind;
	}

	/** The helix's rotation speed in rad/s, signed: scrolling forward is positive. */
	setWind(radPerSec: number) {
		this.wind = this.reducedMotion ? 0 : radPerSec;
	}

	/** Whether anything is still moving: the title column while the strip is on screen, or a note rising or settling. */
	get isAnimating() {
		return (this.onScreen && !this.reducedMotion) || this.curlSettling;
	}

	/** Tell the overlay whether the strip is on screen; the notes only lift while it is. */
	setOnScreen(onScreen: boolean) {
		this.onScreen = onScreen;
	}

	/** Advances the title and the notes by one frame (`dt` seconds); true when anything moved. */
	update(dt: number): boolean {
		let changed = this.onScreen ? this.curlNotes(dt) : this.settleNotes();
		if (this.onScreen && !this.reducedMotion) {
			this.titleClock += dt * TITLE_DOT_COLS_PER_SEC;
			if (this.titleClock >= 1) {
				this.titleShift = (this.titleShift + Math.floor(this.titleClock)) % TITLE_PERIOD_DOTS;
				this.titleClock %= 1;
				this.paintTitle();
				changed = true;
			}
		}
		return changed;
	}

	/** One frame of the hover and scroll lift on the sticky notes; true when any note moved. */
	private curlNotes(dt: number) {
		let changed = false;
		this.notes.forEach((note, i) => {
			const curl = this.curlTarget(i);
			if (note.curl === curl && note.curlVel === 0) return;
			if (this.reducedMotion) {
				note.curl = curl;
				note.curlVel = 0;
			} else {
				note.curlVel += (-LIFT_OMEGA * LIFT_OMEGA * (note.curl - curl) - 2 * LIFT_ZETA * LIFT_OMEGA * note.curlVel) * dt;
				note.curl = Math.max(0, note.curl + note.curlVel * dt);
				if (Math.abs(note.curl - curl) < LIFT_REST_RAD && Math.abs(note.curlVel) < LIFT_REST_RAD * 10) {
					note.curl = curl;
					note.curlVel = 0;
				}
			}
			this.poseNote(note);
			changed = true;
		});
		return changed;
	}

	/** Off screen the notes settle back to their resting lift. */
	private settleNotes() {
		this.hoveredNote = -1;
		this.wind = 0;
		let changed = false;
		for (const note of this.notes) {
			if (note.curl === note.rest && note.curlVel === 0) continue;
			note.curl = note.rest;
			note.curlVel = 0;
			this.poseNote(note);
			changed = true;
		}
		return changed;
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
		return { x: hit.uv.x * PH5_SECTION_PX.width, y: (1 - hit.uv.y) * RIBBON_HEIGHT_PX };
	}

	/** Lifts the sticky note under the pointer, if any. */
	hover(clientX: number, clientY: number, canvas: HTMLCanvasElement, camera: THREE.Camera, occluders: THREE.Object3D[]) {
		const point = this.pick(clientX, clientY, canvas, camera, occluders);
		this.hoveredNote = point ? this.noteAt(point.x, point.y) : -1;
	}

	clearHover() {
		this.hoveredNote = -1;
	}

	/** Which sticky note a point of the section lies on, or -1. */
	private noteAt(x: number, y: number) {
		return PH5_NOTES.findIndex((note) => {
			const theta = THREE.MathUtils.degToRad(note.angle);
			const dx = x - note.x;
			const dy = y - note.y;
			const u = dx * Math.cos(theta) + dy * Math.sin(theta);
			const v = -dx * Math.sin(theta) + dy * Math.cos(theta);
			return Math.abs(u) <= PH5_NOTE_SIZE / 2 && Math.abs(v) <= PH5_NOTE_SIZE / 2;
		});
	}

	/** The photo, the bio and the notes' title on black; the notes themselves are 3D and painted on their own. */
	private paintStrip() {
		const { ctx } = this;
		ctx.setTransform(TEXTURE_SCALE, 0, 0, TEXTURE_SCALE, 0, 0);
		ctx.fillStyle = BLACK;
		ctx.fillRect(0, 0, PH5_SECTION_PX.width, RIBBON_HEIGHT_PX);
		const photo = this.images.get(PHOTO_URL);
		if (photo) drawPhoto(ctx, photo);
		drawTextBlock(ctx, PH5_BIO);
		this.texture.needsUpdate = true;
	}

	/** A strip of the ribbon face over the title's box, in front of the main strip, with its own texture. */
	private buildTitle(radialThickness: number, maskUniforms: ProjectMaskUniforms) {
		const { left, width } = PH5_SECTION_PX;
		// The strip runs along the arc, so with the section mirrored its arc start is the box's right edge.
		const arcLeft = left + (this.forwardIsRight ? TITLE_BOX.x : width - TITLE_BOX.x - TITLE_BOX.w);
		const geometry = buildRibbonStripGeometry(this.sampler, arcLeft, TITLE_BOX.w, radialThickness, this.faceHeight);
		const canvas = document.createElement('canvas');
		canvas.width = Math.round(TITLE_BOX.w * TITLE_SCALE);
		canvas.height = RIBBON_HEIGHT_PX * TITLE_SCALE;
		const texture = new THREE.CanvasTexture(canvas);
		texture.minFilter = THREE.LinearFilter;
		texture.generateMipmaps = false;
		const material = this.mesh.material.clone();
		material.uniforms = { ...material.uniforms, ...maskUniforms, uMap: { value: texture } };
		// The main strip is pushed back, so this one, on the same surface, draws over it.
		material.polygonOffset = false;
		this.materials.push(material);
		this.geometries.push(geometry);
		this.textures.push(texture);
		const mesh = new THREE.Mesh(geometry, material);
		this.group.add(mesh);
		return { mesh, canvas, texture };
	}

	/**
	 * The title rows at their current offset, as a dot matrix: every cell of the box is a round LED, lit in its copy's
	 * colour where the baked glyphs cover it and dim elsewhere.
	 */
	private paintTitle() {
		const { canvas, texture } = this.title;
		const ctx = canvas.getContext('2d')!;
		ctx.setTransform(TITLE_SCALE, 0, 0, TITLE_SCALE, -TITLE_BOX.x * TITLE_SCALE, 0);
		ctx.fillStyle = BLACK;
		ctx.fillRect(TITLE_BOX.x, 0, TITLE_BOX.w, RIBBON_HEIGHT_PX);
		const radius = TITLE_DOT_PX * TITLE_DOT_RADIUS;
		const dot = (col: number, row: number, path: Path2D) => {
			const cx = TITLE_BOX.x + (col + 0.5) * TITLE_DOT_PX;
			const cy = TITLE_BOX.y + (row + 0.5) * TITLE_DOT_PX;
			path.moveTo(cx + radius, cy);
			path.arc(cx, cy, radius, 0, Math.PI * 2);
		};
		const lit = new Map<string, Path2D>();
		const glyphs = this.titleGlyphs;
		for (let row = 0; row < TITLE_DOT_ROWS; row++) {
			// The line covering this row of LEDs, if any, and which of its glyph rows.
			const line = TITLE_ROWS.find(({ dotRow }) => row >= dotRow && row < dotRow + TITLE_GLYPH_ROWS);
			for (let col = 0; col < TITLE_DOT_COLS; col++) {
				let color: [number, number, number] | null = null;
				const fixed = line === TITLE_ROWS[0] && col >= TITLE_FIXED.from && col < TITLE_FIXED.to;
				// The sliding copies clear out of the fixed one's way, leaving the same gap either side as between copies.
				const gap = TITLE_PERIOD_DOTS - (this.titleLit.to - this.titleLit.from);
				const cleared =
					line === TITLE_ROWS[0] &&
					col >= TITLE_FIXED.from + this.titleLit.from - gap &&
					col < TITLE_FIXED.from + this.titleLit.to + gap;
				if (fixed && glyphs) {
					// The fixed title is never faded: it is the heading the rest scrolls out from.
					if (glyphs[((row - line.dotRow) * TITLE_PERIOD_DOTS + col - TITLE_FIXED.from) * 4 + 3] > 0) {
						let path = lit.get(rgb(TITLE_FIXED.color));
						if (!path) lit.set(rgb(TITLE_FIXED.color), (path = new Path2D()));
						dot(col, row, path);
						continue;
					}
				}
				if (line && glyphs && !cleared) {
					const along = col - line.dotCol - this.titleShift;
					const copy = Math.floor(along / TITLE_PERIOD_DOTS);
					const glyphCol = along - copy * TITLE_PERIOD_DOTS;
					if (glyphs[((row - line.dotRow) * TITLE_PERIOD_DOTS + glyphCol) * 4 + 3] > 0) {
						color = line.colors[THREE.MathUtils.euclideanModulo(copy, line.colors.length)];
					}
				}
				const fade = TITLE_FADE[col];
				if (fade === 0) continue;
				const key = rgb((color ?? TITLE_UNLIT).map((c) => c * fade) as [number, number, number]);
				let path = lit.get(key);
				if (!path) lit.set(key, (path = new Path2D()));
				dot(col, row, path);
			}
		}
		for (const [color, path] of lit) {
			ctx.fillStyle = color;
			ctx.fill(path);
		}
		// The bio's longest lines run a little under the box's faded left edge; carry them on over it.
		drawTextBlock(ctx, PH5_BIO);
		texture.needsUpdate = true;
	}

	/** Where a point of the section lands on the ribbon face, `depth` world units off it. */
	private point(xPx: number, yPx: number, depth: number, out = new THREE.Vector3()) {
		const arcPx = PH5_SECTION_PX.left + (this.forwardIsRight ? xPx : PH5_SECTION_PX.width - xPx);
		const sample = this.sampler.sampleAtOutwardArc(arcPx * this.worldPerPx);
		return out
			.copy(sample.center)
			.addScaledVector(sample.U, this.halfA + depth)
			.addScaledVector(sample.upDir, this.halfB - yPx * this.worldPerPx);
	}

	/**
	 * A frame sitting on the ribbon face at a point of the section: x along the strip (screen right), y up the strip, z
	 * out of the ribbon. `outward` is 1 when z points away from the spiral, so rotations can be signed to match.
	 */
	private anchorAt(xPx: number, yPx: number, depth: number) {
		const origin = this.point(xPx, yPx, depth);
		const right = this.point(xPx + 1, yPx, depth).sub(this.point(xPx - 1, yPx, depth)).normalize();
		const up = this.point(xPx, yPx - 1, depth).sub(this.point(xPx, yPx + 1, depth)).normalize();
		up.addScaledVector(right, -up.dot(right)).normalize();
		const out = new THREE.Vector3().crossVectors(right, up).normalize();
		const frame = this.sampler.sampleAtOutwardArc(
			(PH5_SECTION_PX.left + (this.forwardIsRight ? xPx : PH5_SECTION_PX.width - xPx)) * this.worldPerPx,
		);
		const anchor = new THREE.Group();
		anchor.matrix.makeBasis(right, up, out).setPosition(origin);
		anchor.matrix.decompose(anchor.position, anchor.quaternion, anchor.scale);
		this.group.add(anchor);
		return { anchor, outward: (out.dot(frame.U) >= 0 ? 1 : -1) as 1 | -1 };
	}

	/**
	 * Each note is a grid of paper on the ribbon face, centred where Figma puts it and tilted in the ribbon's plane by its
	 * angle. `poseNote` folds it about the stuck strip's bottom edge.
	 */
	private buildNotes() {
		const size = PH5_NOTE_SIZE;
		const wpp = this.worldPerPx;

		const row = NOTE_GRID.u + 1;
		const count = row * (NOTE_GRID.v + 1);
		const uvs: number[] = [];
		const index: number[] = [];
		for (let j = 0; j <= NOTE_GRID.v; j++) {
			for (let i = 0; i <= NOTE_GRID.u; i++) uvs.push(i / NOTE_GRID.u, 1 - j / NOTE_GRID.v);
		}
		for (let j = 0; j < NOTE_GRID.v; j++) {
			for (let i = 0; i < NOTE_GRID.u; i++) {
				const p = j * row + i;
				index.push(p, p + row, p + 1, p + 1, p + row, p + row + 1);
			}
		}

		for (const [i, spec] of PH5_NOTES.entries()) {
			const { anchor, outward } = this.anchorAt(spec.x, spec.y, HINGE_DEPTH);
			const plane = new THREE.Group();
			plane.rotation.z = -THREE.MathUtils.degToRad(spec.angle) * outward;
			anchor.add(plane);

			const canvas = document.createElement('canvas');
			canvas.width = canvas.height = Math.round(size * NOTE_SCALE);
			const texture = this.texture3d(canvas);

			// The paper as a grid, (u across, v down) from the note's top left, so it can bend row by row.
			const geometry = new THREE.BufferGeometry();
			geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3));
			geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
			geometry.setIndex(index);
			this.geometries.push(geometry);
			// Flat colour, front and back.
			const front = this.material(new THREE.MeshBasicMaterial({ map: texture, side: THREE.FrontSide, toneMapped: false }));
			const back = this.material(new THREE.MeshBasicMaterial({ color: spec.color, side: THREE.BackSide, toneMapped: false }));
			const paper = [new THREE.Mesh(geometry, front), new THREE.Mesh(geometry, back)];
			// The lift reaches outside the flat note's bounds, which the bounding sphere is taken from.
			for (const mesh of paper) mesh.frustumCulled = false;
			plane.add(...paper);

			const note: StuckNote = {
				spec,
				canvas,
				texture,
				geometry,
				outward,
				weight: NOTE_WIND_WEIGHTS[i % NOTE_WIND_WEIGHTS.length],
				rest: NOTE_REST_CURLS[i % NOTE_REST_CURLS.length],
				curl: NOTE_REST_CURLS[i % NOTE_REST_CURLS.length],
				curlVel: 0,
			};
			this.paintNote(note);
			this.poseNote(note);
			this.notes.push(note);
		}
	}

	private paintNote({ spec, canvas, texture }: StuckNote) {
		const size = PH5_NOTE_SIZE;
		const ctx = canvas.getContext('2d')!;
		ctx.setTransform(NOTE_SCALE, 0, 0, NOTE_SCALE, 0, 0);
		ctx.fillStyle = spec.color;
		ctx.fillRect(0, 0, size, size);
		const stick = this.images.get(spec.stick.url);
		if (stick) ctx.drawImage(stick, spec.stick.x, 0, spec.stick.w, spec.stick.h);
		for (const { url, cx, cy, w, h, angle, blend, radius, border } of spec.images ?? []) {
			const image = this.images.get(url);
			if (!image) continue;
			ctx.save();
			ctx.globalCompositeOperation = blend;
			ctx.translate(cx, cy);
			ctx.rotate(THREE.MathUtils.degToRad(angle));
			ctx.beginPath();
			ctx.roundRect(-w / 2, -h / 2, w, h, radius ?? 0);
			ctx.clip();
			drawCover(ctx, image, -w / 2, -h / 2, w, h);
			if (border) {
				// An inside border: twice as wide, half of it clipped away.
				ctx.lineWidth = border * 2;
				ctx.strokeStyle = BLACK;
				ctx.stroke();
			}
			ctx.restore();
		}
		for (const text of spec.texts ?? []) drawTextBlock(ctx, text);
		ctx.lineWidth = NOTE_BORDER;
		ctx.strokeStyle = BLACK;
		ctx.strokeRect(NOTE_BORDER / 2, NOTE_BORDER / 2, size - NOTE_BORDER, size - NOTE_BORDER);
		texture.needsUpdate = true;
	}

	/**
	 * Poses a note: above the stuck strip's bottom edge the paper lies on the ribbon; below it, it is tipped `curl` off the
	 * ribbon about that edge, staying flat.
	 */
	private poseNote(note: StuckNote) {
		const size = PH5_NOTE_SIZE;
		const wpp = this.worldPerPx;
		const { left, right } = note.spec.stick;
		const position = note.geometry.getAttribute('position') as THREE.BufferAttribute;
		for (let j = 0, n = 0; j <= NOTE_GRID.v; j++) {
			for (let i = 0; i <= NOTE_GRID.u; i++, n++) {
				const u = (i / NOTE_GRID.u) * size;
				const v = (j / NOTE_GRID.v) * size;
				const fold = left + ((right - left) * u) / size;
				const s = Math.max(0, v - fold);
				const down = v - s + s * Math.cos(note.curl);
				const out = s * Math.sin(note.curl);
				position.setXYZ(n, (u - size / 2) * wpp, (size / 2 - down) * wpp, note.outward * out * wpp);
			}
		}
		position.needsUpdate = true;
	}

	private texture3d(canvas: HTMLCanvasElement) {
		const texture = new THREE.CanvasTexture(canvas);
		texture.colorSpace = THREE.SRGBColorSpace;
		texture.anisotropy = 4;
		this.textures.push(texture);
		return texture;
	}

	private material<T extends THREE.Material>(material: T) {
		this.materials.push(material);
		return material;
	}

	dispose() {
		this.disposed = true;
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
		this.texture.dispose();
		for (const geometry of this.geometries) geometry.dispose();
		for (const material of this.materials) material.dispose();
		for (const texture of this.textures) texture.dispose();
	}
}
