import * as THREE from 'three';
import { DVD2_SECTION_PX } from './dvd2-flipdots';
import { PROJECT_MOSAIC_MASKS_GLSL, type ProjectMaskUniforms } from './horizons-mask';
import { bakeLuminatorLine, LED_GRID, loadLuminatorFont, TRICOLOR_CHEVRON } from './dot-matrix';
import { buildRibbonStripGeometry, RIBBON_HEIGHT_PX, type OutwardSurfaceSampler } from './ribbon-content';

// One 4449px strip on a black ground holding Figma's PH5 (51:8078: a photo and a short bio), PH6 (165:1311: "Random
// Favorite Things", a dot-matrix of rows sliding left to right into bars, under five sticky notes, then the favourite
// album) and PH7 (165:1368: photos from the album), end to end. The notes are real 3D paper stuck to the spiral by their darker top strip.
// Each rests slightly lifted; the one under the pointer tips its free part up off the ribbon a little more, as one flat
// sheet, and scrolling lifts them further.
// Backside 91:9978 is painted by the backside overlay from the constants below.
/** PH5 starts this far past the end of DVD2. */
const GAP_AFTER_DVD2_PX = 8;
export const PH5_SECTION_PX = { left: DVD2_SECTION_PX.left + DVD2_SECTION_PX.width + GAP_AFTER_DVD2_PX, width: 4449 } as const;
/** Figma's PH5 frame (51:8078): the photo and bio. The favourite things after it are Figma's PH6 (165:1311). */
export const PH5_INTRO_WIDTH_PX = 853;

const TEXTURE_SCALE = 2;
const BLACK = '#000';

// Intro
// Figma's Allo Variable at opsz 32, wght 500, ROND 14, as a static cut (canvas text can't set variation axes).
const FONT_FAMILY = 'Allo About';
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
// own offset and clipped to the box, in white at falling opacity. The notes sit over most of it. Every row slides left
// to right forever, and at the box's right end turns into a bar of colour (164:1293). The LED box runs on past the text, under the bars.
// It runs on to the end of PH6, where a block of the same LEDs (168:2732) closes it after the album panel.
const TITLE_BOX = { x: 822, y: 8, w: 2867, h: 184 } as const;
/** Where the text ends, in box px (Figma's box is 1095 wide); Figma's black gradient covers its outer 10% at both ends. */
const TITLE_TEXT_W = 1095;
const TITLE_EDGE_PX = TITLE_TEXT_W * 0.1;
const TITLE_TEXT = 'RANDOM FAVORITE THINGS';
// It is drawn as a dot matrix on PH2's LED grid (its pitch and marquee speed; lit dots only, no unlit grid),
// stepping right one LED column at a time. Figma sets it at 43.084px, Luminator's 16 dots to the em.
const TITLE_FONT_PX = 43.084;
const TITLE_FIGMA_PITCH = (TITLE_FONT_PX * 3) / 48;
const TITLE_PITCH_X = LED_GRID.pitchX;
const TITLE_PITCH_Y = LED_GRID.pitchY;
// Dots as big as the section headers' marquees (work-header.ts), so the same colours read the same.
const TITLE_DOT_RADIUS_PX = 0.45 * Math.min(TITLE_PITCH_X, TITLE_PITCH_Y);
const TITLE_DOT_COLS = Math.floor(TITLE_BOX.w / TITLE_PITCH_X);
const TITLE_DOT_ROWS = Math.floor(RIBBON_HEIGHT_PX / TITLE_PITCH_Y);
// The font's own dots can be scaled, nearest-neighbour, so its capitals (14 LEDs tall natively) stand CAP_ROWS tall:
// the lines, CAP_ROWS tall and ROW_GAP apart, are centred on the strip (12px top and bottom as set).
const TITLE_NATIVE_CAP_ROWS = 14;
const TITLE_CAP_ROWS = 14;
const TITLE_ROW_GAP = 0;
const TITLE_LINES = 4;
const TITLE_TEXT_SCALE = TITLE_CAP_ROWS / TITLE_NATIVE_CAP_ROWS;
/** One line plus the gap after it (583.177 + 9.863px in Figma), in native LED columns, and scaled up: each row repeats
 * on this period. */
const TITLE_NATIVE_PERIOD = Math.round(593.04 / TITLE_FIGMA_PITCH);
const TITLE_PERIOD_DOTS = Math.round(TITLE_NATIVE_PERIOD * TITLE_TEXT_SCALE);
const TITLE_GLYPH_ROWS = TITLE_CAP_ROWS;
const TITLE_ROW_PITCH = TITLE_CAP_ROWS + TITLE_ROW_GAP;
/** Top of the LED grid (section px), centring the lines on the strip. */
const TITLE_GRID_TOP = (RIBBON_HEIGHT_PX - (TITLE_LINES * TITLE_ROW_PITCH - TITLE_ROW_GAP) * TITLE_PITCH_Y) / 2;
const TITLE_DOT_COLS_PER_SEC = TRICOLOR_CHEVRON.marqueeColsPerSec;
// Under Figma's gradient at the left end (164:1286) the LEDs dim to black in this many steps, so the box has no hard edge.
const TITLE_FADE_STEPS = 16;
const PEACH: [number, number, number] = [248, 189, 175];
const WHITE: [number, number, number] = [255, 255, 255];
/** Mixed over black, so every LED is opaque and the unlit grid never shows through a lit one. */
const ledColor = ([r, g, b]: [number, number, number], alpha: number): [number, number, number] => [r * alpha, g * alpha, b * alpha];
/** How lit an LED column may be, 0 at the box's left end to 1 past the fade, in whole steps. */
const TITLE_FADE = Array.from({ length: TITLE_DOT_COLS }, (_, col) => {
	const lit = Math.min(((col + 0.5) * TITLE_PITCH_X) / TITLE_EDGE_PX, 1);
	return Math.round(lit * TITLE_FADE_STEPS) / TITLE_FADE_STEPS;
});
/** A fixed random value per LED (one per salt), for the blob fill's dither. */
const cellHash = (col: number, row: number, salt = 0) => {
	let h = Math.imul(col, 374761393) + Math.imul(row, 668265263) + Math.imul(salt, 2246822519);
	h = Math.imul(h ^ (h >>> 13), 1274126177);
	return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
// The bars (Figma PH6 165:1318-1321, at section x = PH6 x + 822), one beside each row, in section px. Vertically each
// covers its row's lit text, cap top to baseline, so the letters run straight into it and the bars stack edge to edge.
// They all run to the end of Figma's bar group (2155 in PH6), where they stop. Their left ends sit BARS_SHIFT px right of Figma's, so the whole
// change from text to bar, recolouring included, starts just about at the last sticky note's right edge (~1983).
const TITLE_BARS_SHIFT = 225;
const TITLE_BARS_END = 822 + 2155;
/** The block at PH6's far end (section px): LEDs over the rows' full height, in a flat colour (blue with the album
 * cover) crossed by moving stripes of unlit LEDs. */
const TITLE_BLOCK = { x: 822 + 2766, w: 101 } as const;
// The block's stripes are the main site's sidebar stripes (Sidebar.astro): 45° bands on a 43.5px tile, lit where
// (x + y - phase) mod TILE falls under LIT, drifting a tile every 2.5s. They can be grabbed and flung with the same heavy
// physics as there and DVD1's: pulled after the pointer by a spring (PULL, DAMP), never faster than TOP, coasting back
// to the drift over COAST_MS once let go. A drag of (dx, dy) shifts them by dx + dy.
const BLOCK_STRIPES = { tile: 43.5, lit: 22.63, driftPxPerMs: 43.5 / 2500, pull: 0.00012, damp: 0.018, coastMs: 900, top: 0.8 } as const;
// Its colour holds on each of the tricolour for HOLD_S, then wipes to the next over WIPE_S: a 45° edge, along the
// stripes, sweeping up from the bottom.
// Pointing at it sets off HOVER_WIPES wipes back to back, each HOVER_WIPE_S, running through all three.
const BLOCK_CYCLE = {
	colors: [[0xf8, 0xbd, 0xaf], [0xeb, 0x89, 0x96], [0x4f, 0x79, 0x95]] as const,
	holdS: 6,
	wipeS: 0.3,
	hoverWipes: 3,
	hoverWipeS: 0.15,
} as const;
const TITLE_BARS = [1874.195, 1851, 1874.195, 1935.345].map((x) => ({ x: x + TITLE_BARS_SHIFT, w: TITLE_BARS_END - x - TITLE_BARS_SHIFT }));
// Over this many px, from MORPH_LEAD px before its bar, each of a row's characters widens about its middle and its
// strokes get bolder, until the letters run together and become the bar. Well before that (from RECOLOR_LEAD px before
// the bar, over RECOLOR_PX) the text takes on the blob colours under it, so the liquid reaches back into the letters.
const TITLE_MORPH_LEAD = 60;
const TITLE_MORPH_PX = 200;
const TITLE_RECOLOR_LEAD = 120;
const TITLE_RECOLOR_PX = 220;
/** Where in the morph (0-1) the widening and bolding start, and how much wider the letters get by its end. */
const TITLE_GROW_START = 0.3;
const TITLE_WIDEN = 0.6;
const TITLE_RECOLOR_STEPS = 8;
const rampAt = (col: number, start: number, length: number) =>
	THREE.MathUtils.clamp((TITLE_BOX.x + (col + 0.5) * TITLE_PITCH_X - start) / length, 0, 1);
const morphAt = (col: number, barX: number) => rampAt(col, barX - TITLE_MORPH_LEAD, TITLE_MORPH_PX);
/** Each row's morph per LED column: 0 before its zone, 1 once it is all bar. */
const TITLE_ROW_MORPH = TITLE_BARS.map((bar) => Array.from({ length: TITLE_DOT_COLS }, (_, col) => morphAt(col, bar.x)));
/** Each row's recolouring per LED column, 0 (its own colour) to 1 (the blob fill), in whole steps. */
const TITLE_ROW_RECOLOR = TITLE_BARS.map((bar) =>
	Array.from({ length: TITLE_DOT_COLS }, (_, col) =>
		Math.round(rampAt(col, bar.x - TITLE_RECOLOR_LEAD, TITLE_RECOLOR_PX) * TITLE_RECOLOR_STEPS) / TITLE_RECOLOR_STEPS,
	),
);
// The bars' fill, a liquid of the tricolour: a few blobs drift on slow Lissajous paths (section px, radians a second)
// and their soft metaball field, rippled by travelling waves, is cut into contour bands that cycle peach, pink, blue.
// The bands sit inside one another around each blob and keep flowing outward from it.
const PINK: [number, number, number] = [235, 137, 150];
const BLUE: [number, number, number] = [79, 121, 149];
const TITLE_BAR_FILLS = [PEACH, PINK, BLUE];
// The album cover the bars turn into (see PH5_ALBUM_FOCUS_PX). It is drawn, cover-fit, over the LEDs from the start of
// the recolouring to the box's end, so the letters pick it up on their way into the bars too. A video can stand in for
// the image later: it is re-sampled on every LED step while it shows.
const TITLE_MEDIA_URL = '/images/ph5/album.png';
const TITLE_MEDIA_COL = Math.max(0, Math.floor((Math.min(...TITLE_BARS.map((bar) => bar.x)) - TITLE_RECOLOR_LEAD - TITLE_BOX.x) / TITLE_PITCH_X));
const TITLE_MEDIA_COLS = Math.ceil((TITLE_BARS_END - TITLE_BOX.x) / TITLE_PITCH_X) - TITLE_MEDIA_COL;
const TITLE_MEDIA_ROWS = TITLE_LINES * TITLE_ROW_PITCH;
// A slight parallax: the cover is drawn ZOOM times the size it needs and slides across that spare, against the scroll,
// as the strip scrolls PARALLAX_PX either side of the album's stretch.
const TITLE_MEDIA_ZOOM = 1.3;
const TITLE_MEDIA_PARALLAX_PX = 900;
/** How long the bars take to swap between the liquid and the cover (s); each LED swaps at its own moment in it. */
const TITLE_MEDIA_SWAP_S = 0.4;
const TITLE_BLOBS: { x: number; y: number; r: number; ax: number; ay: number; wx: number; wy: number; p: number }[] = [
	{ x: 1943, y: 50, r: 70, ax: 60, ay: 40, wx: 0.21, wy: 0.33, p: 0 },
	{ x: 2133, y: 150, r: 85, ax: 110, ay: 45, wx: 0.17, wy: 0.27, p: 2.1 },
	{ x: 2323, y: 70, r: 65, ax: 60, ay: 50, wx: 0.29, wy: 0.19, p: 4.0 },
	{ x: 2053, y: 110, r: 60, ax: 90, ay: 55, wx: 0.24, wy: 0.31, p: 1.2 },
	{ x: 2500, y: 130, r: 75, ax: 70, ay: 50, wx: 0.19, wy: 0.26, p: 2.7 },
	{ x: 2800, y: 60, r: 70, ax: 80, ay: 45, wx: 0.23, wy: 0.17, p: 4.6 },
];
/** Contour bands per unit of field, and how fast they flow outward (bands a second). */
const TITLE_BLOB_BANDS = 3.2;
const TITLE_BLOB_FLOW = 0.35;
/** How far band edges are dithered, in bands, so they break into a few loose dots rather than a hard line. */
const TITLE_BLOB_DITHER = 0.3;
/** Each row: its line box's top and starting offset in the box (px), and the colours its copies cycle through. */
const TITLE_FIRST_X = 80.04;
// In the top row, Figma's peach copy sits over this span of the box (px); any word sliding through it turns peach
// while its middle is inside, fading in and out over FADE px at the span's ends, in STEPS steps.
const TITLE_PEACH_SPAN = { from: TITLE_FIRST_X, to: TITLE_FIRST_X + (583.177 * TITLE_PITCH_X * TITLE_TEXT_SCALE) / TITLE_FIGMA_PITCH } as const;
const TITLE_PEACH_FADE_PX = 80;
const TITLE_PEACH_STEPS = 8;
// Offsets are where each row's copies start, taken modulo the period (Figma starts them left of the box). The white
// is dimmed to WHITE_DIM of Figma's opacities, so the peach words stand out.
const TITLE_WHITE_DIM = 0.6;
const TITLE_ROWS = [
	{ x: TITLE_FIRST_X, colors: [ledColor(WHITE, 0.7 * TITLE_WHITE_DIM)] },
	{ x: 52.46, colors: [ledColor(WHITE, 0.6 * TITLE_WHITE_DIM)] },
	{ x: 11.775, colors: [ledColor(WHITE, 0.5 * TITLE_WHITE_DIM)] },
	{ x: 146.309, colors: [ledColor(WHITE, 0.4 * TITLE_WHITE_DIM)] },
].map(({ x, colors }) => ({ dotCol: Math.round(x / TITLE_PITCH_X), colors }));
/** Each row's glyph row 0, in LED rows of the grid. */
const TITLE_ROW_DOT = TITLE_ROWS.map((_, n) => n * TITLE_ROW_PITCH);
// Like PH1's headline, scrolling also slides the rows left (LED columns per section px scrolled), each at its own rate
// so they drift apart a little, on top of their steady slide right.
const TITLE_ROW_SCROLL = [0.1, 0.14, 0.08, 0.12];
// Sticky notes. Their contents are laid out for a 144.989px note; Figma now draws them 1.1× that.
const NOTE_SPEC_SCALE = 1.1;
export const PH5_NOTE_SIZE = 144.989 * NOTE_SPEC_SCALE;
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
// Figma's heights and tilts; spread evenly along the favourite things, 230px apart.
const NOTES_AT_BASE_SIZE: readonly NoteSpec[] = [
	{
		x: 980,
		y: 154.463,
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
		x: 1210,
		y: 124.554,
		angle: 3.16,
		color: '#4f7995',
		stick: { url: '/images/ph5/stick-3.svg', x: 0, w: 145.276, h: 26.383, left: 23.198, right: 26.378 },
		images: [
			{ url: '/images/ph5/sticky-photo.png', cx: 72.446, cy: 72.672, w: 91.678, h: 120.747, angle: 3.28, blend: 'multiply', radius: 5.8, border: 1.45 },
		],
	},
	{
		x: 1440,
		y: 164.364,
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
		x: 1670,
		y: 96.407,
		angle: -2.74,
		color: '#eb8996',
		stick: { url: '/images/ph5/stick-4.svg', x: -1.12, w: 146.109, h: 30.349, left: 23.493, right: 30.383 },
		images: [{ url: '/images/ph5/sticky-t.png', cx: 75.065, cy: 71.491, w: 112.642, h: 112.642, angle: 0, blend: 'darken' }],
	},
	{
		x: 1900,
		y: 154.934,
		angle: 2.84,
		color: '#f8bdaf',
		stick: { url: '/images/ph5/stick-1.svg', x: -0.84, w: 145.831, h: 29.854, left: 29.854, right: 19.573 },
		images: [{ url: '/images/ph5/emoji.png', cx: 74.055, cy: 49.565, w: 77.024, h: 77.024, angle: -0.89, blend: 'darken' }],
		texts: [
			{ x: 70.52, top: 92.33, width: 134.984, align: 'center', color: BLACK, paras: [line(11.367, 'this emoji, which is a powerful tool to express both empathy and pain')] },
		],
	},
];
export const PH5_NOTES: readonly NoteSpec[] = NOTES_AT_BASE_SIZE.map((note) => {
	const k = NOTE_SPEC_SCALE;
	const { stick } = note;
	return {
		...note,
		stick: { ...stick, x: stick.x * k, w: stick.w * k, h: stick.h * k, left: stick.left * k, right: stick.right * k },
		images: note.images?.map((image) => ({
			...image,
			cx: image.cx * k,
			cy: image.cy * k,
			w: image.w * k,
			h: image.h * k,
			radius: image.radius && image.radius * k,
			border: image.border && image.border * k,
		})),
		texts: note.texts?.map((text) => ({
			...text,
			x: text.x * k,
			top: text.top && text.top * k,
			width: text.width * k,
			paras: text.paras.map((para) => ({ ...para, size: para.size * k })),
		})),
	};
});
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
// PH6's album panel (Figma 165:1436), after the bars: the favourite album this year, its artist, and its Spotify code.
const PH6_LEFT_PX = 822;
const ALBUM = { x: PH6_LEFT_PX + 2179, y: 16 } as const;
const LUMINATOR = (font: string) => `"Luminator ${font}", monospace`;
const ALBUM_HEADING: TextBlock = { x: ALBUM.x, top: ALBUM.y, width: 500, color: '#fff', paras: [line(20, 'Favorite Album This Year')] };
// The album and artist, in peach and pink, turn the cover's blue while the bars show the cover. They sit on their own
// small strip (ALBUM_TITLE_BOX, section px) so that fade repaints only it.
const ALBUM_BLUE: [number, number, number] = [0x77, 0xb3, 0xf7];
/** The Spotify code's slate, which turns the same blue. */
const ALBUM_CODE_SLATE = [0x4f, 0x79, 0x95] as const;
const ALBUM_TITLE: readonly { x: number; top: number; size: number; text: string; font: string; color: readonly number[] }[] = [
	{ x: ALBUM.x, top: ALBUM.y + 41, size: 35.419, text: 'portals/polarities', font: '8X16', color: PEACH },
	{ x: ALBUM.x + 2, top: ALBUM.y + 82, size: 15.496, text: 'NIGHT TAPES', font: '4X7', color: [0xeb, 0x89, 0x96] },
];
const ALBUM_TITLE_BOX = { x: ALBUM.x - 4, w: 420 } as const;
const ALBUM_TITLE_SCALE = 3;
// The names and the Spotify code are drawn as one dot matrix: both fonts' dots fall on this pitch at Figma's sizes
// (35.419/16 and 15.496/7), so each line's dots are found and snapped onto one shared grid, and the code is sampled
// onto it too, all as the same round dots.
const ALBUM_PITCH = 35.419 / 16;
const ALBUM_GRID = { x: ALBUM.x, y: ALBUM.y + 41 } as const;
const ALBUM_DOT_RADIUS = 0.4 * ALBUM_PITCH;
/** Px per section px when finding the dots offscreen. */
const ALBUM_SAMPLE_SCALE = 4;
const ALBUM_CODE = { url: '/images/ph5/spotify-front.svg', x: ALBUM.x, y: ALBUM.y + 128, w: 240.714, h: 40 } as const;
/**
 * While the strip faces the camera anywhere over this span (section px: the bars' second half through the album panel),
 * the bars' LEDs mask the album cover (165:1441) instead of the blob liquid.
 */
export const PH5_ALBUM_FOCUS_PX = { from: 2450, to: ALBUM.x + 533 } as const;

function drawAlbum(ctx: CanvasRenderingContext2D) {
	drawTextBlock(ctx, ALBUM_HEADING);
}

/** The shared-grid cells (col, row from ALBUM_GRID) a dot-font line lights. */
function albumTextDots(item: (typeof ALBUM_TITLE)[number]): [number, number][] {
	return dotFontCells(item.text, LUMINATOR(item.font), item.size, item.x, item.top, ALBUM_PITCH, ALBUM_GRID);
}

/**
 * The cells (col, row from `grid`, on `pitch`) a line in a dot font lights when set at (x, top): the font's own dots,
 * found at their own phase.
 */
function dotFontCells(text: string, family: string, size: number, x0: number, top: number, pitch: number, grid: { x: number; y: number }): [number, number][] {
	const pad = 2 * pitch;
	const k = ALBUM_SAMPLE_SCALE;
	const w = text.length * size;
	const canvas = document.createElement('canvas');
	canvas.width = Math.ceil((w + 2 * pad) * k);
	canvas.height = Math.ceil((size * 1.6 + 2 * pad) * k);
	const ctx = canvas.getContext('2d', { willReadFrequently: true });
	if (!ctx) return [];
	ctx.setTransform(k, 0, 0, k, 0, 0);
	drawTextBlock(ctx, { x: pad, top: pad, width: w, color: '#fff', paras: [{ ...line(size, text), family, weight: 400 }] });
	const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
	const alpha = (x: number, y: number) => {
		const px = Math.round(x * k);
		const py = Math.round(y * k);
		return px >= 0 && py >= 0 && px < width && py < height ? data[(py * width + px) * 4 + 3] : 0;
	};
	// The font's dots sit on its own pitch from wherever the line starts: try each phase and keep the one that lands
	// on the most ink.
	const steps = 8;
	let best = { x: 0, y: 0, ink: -1 };
	for (let i = 0; i < steps; i++) {
		for (let j = 0; j < steps; j++) {
			const [ox, oy] = [(i / steps) * pitch, (j / steps) * pitch];
			let ink = 0;
			for (let y = oy; y < height / k; y += pitch) for (let x = ox; x < width / k; x += pitch) ink += alpha(x, y);
			if (ink > best.ink) best = { x: ox, y: oy, ink };
		}
	}
	const cells: [number, number][] = [];
	for (let y = best.y; y < height / k; y += pitch) {
		for (let x = best.x; x < width / k; x += pitch) {
			if (alpha(x, y) < 110) continue;
			cells.push([Math.round((x0 - pad + x - grid.x) / pitch - 0.5), Math.round((top - pad + y - grid.y) / pitch - 0.5)]);
		}
	}
	return cells;
}

/** The shared-grid cells the Spotify code covers at their centres. */
function albumCodeDots(code: HTMLImageElement): [number, number][] {
	const k = ALBUM_SAMPLE_SCALE;
	const canvas = document.createElement('canvas');
	canvas.width = Math.ceil(ALBUM_CODE.w * k);
	canvas.height = Math.ceil(ALBUM_CODE.h * k);
	const ctx = canvas.getContext('2d', { willReadFrequently: true });
	if (!ctx) return [];
	ctx.drawImage(code, 0, 0, canvas.width, canvas.height);
	const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
	const cells: [number, number][] = [];
	const [col0, row0] = [ALBUM_CODE.x, ALBUM_CODE.y].map((v, i) => Math.floor((v - [ALBUM_GRID.x, ALBUM_GRID.y][i]) / ALBUM_PITCH));
	const [cols, rows] = [ALBUM_CODE.w, ALBUM_CODE.h].map((v) => Math.ceil(v / ALBUM_PITCH) + 1);
	for (let row = row0; row < row0 + rows; row++) {
		for (let col = col0; col < col0 + cols; col++) {
			const px = Math.round((ALBUM_GRID.x + (col + 0.5) * ALBUM_PITCH - ALBUM_CODE.x) * k);
			const py = Math.round((ALBUM_GRID.y + (row + 0.5) * ALBUM_PITCH - ALBUM_CODE.y) * k);
			if (px >= 0 && py >= 0 && px < width && py < height && data[(py * width + px) * 4 + 3] > 110) cells.push([col, row]);
		}
	}
	return cells;
}

// PH7 (Figma 165:1368, 760px wide): "Random Photos of Friends" over a row of five photo slots, right after PH6 (the
// favourite things and the album) on the same strip. It's a carousel of three sets of five photos, one set per word.
// Every PERIOD_S the tiles move up one by one, left to right: each tile rises out of the top of the frame, over the
// heading, as the next set's tile rises into its slot from below the frame. The heading fades to black before the first
// tile reaches it and fades back in with the next word ("Friends" -> "Food" -> "Cities") once the tiles over it have
// passed. It all sits on its own strip, repainted only while it moves.
const PH7_LEFT_PX = PH6_LEFT_PX + 2867;
/** Figma's content frame (166:1469), which clips the tiles: 24px in from the sides, 16px from the top and bottom. */
const PH7_FRAME = { x: PH7_LEFT_PX + 24, y: 16, w: 712, h: 168 } as const;
const PH7_HEADING_TEXT = 'Random Photos of';
const PH7_WORDS = ['Friends', 'Food', 'Cities'] as const;
/** The heading, with the word one space after "of". */
const ph7Heading = (word: string): TextBlock => ({ x: PH7_FRAME.x, top: PH7_FRAME.y, width: 400, color: '#fff', paras: [line(20, `${PH7_HEADING_TEXT} ${word}`)] });
// The slots hang 32px under the heading's top and fill the frame's width, 8px apart.
const PH7_SLOTS = { x: PH7_FRAME.x, y: PH7_FRAME.y + 32, size: 136, pitch: 144, count: 5, radius: 9.739 } as const;
/** Each word's five photos (null until it's in: the slot shows that set's placeholder grey instead). */
const PH7_PHOTOS: readonly (readonly (string | null)[])[] = PH7_WORDS.map(() => Array<string | null>(PH7_SLOTS.count).fill(null));
const PH7_PLACEHOLDERS = ['#d9d9d9', '#b8b8b8', '#979797'] as const;
const PH7_PHOTO_URLS = PH7_PHOTOS.flat().filter((url): url is string => url !== null);
const PH7_CAROUSEL = {
	periodS: 5,
	/** One tile's rise (eased in and out), and the delay from one tile's start to the next's: each tile is well under
	 * way before the next sets off. */
	moveS: 0.8,
	staggerS: 0.3,
	/** How far a tile rises: the frame's height, so the leaving tile clears the top and the arriving one starts below. */
	travelPx: PH7_FRAME.h,
	/** The heading fades to black before the first tile rises over it, and back in (with the next word) once the last
	 * tile to pass over it has settled. */
	fadeOutS: 0.3,
	fadeInS: 0.4,
} as const;
/** From the start of the heading's fade-out to the last tile settling. */
const PH7_MOVE_TOTAL_S = PH7_CAROUSEL.fadeOutS + PH7_CAROUSEL.moveS + (PH7_SLOTS.count - 1) * PH7_CAROUSEL.staggerS;
const PH7_FONT = `500 20px "${FONT_FAMILY}", -apple-system, BlinkMacSystemFont, sans-serif`;
const PH7_STRIP_SCALE = 2;
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** One tile: the set's photo for this slot, cropped to a square, or the set's placeholder grey. */
function drawPh7Tile(ctx: CanvasRenderingContext2D, x: number, y: number, set: number, slot: number, images: Map<string, HTMLImageElement | null>) {
	const { size, radius } = PH7_SLOTS;
	const url = PH7_PHOTOS[set][slot];
	const photo = url ? images.get(url) : undefined;
	ctx.save();
	ctx.beginPath();
	ctx.roundRect(x, y, size, size, radius);
	if (!photo) {
		ctx.fillStyle = PH7_PLACEHOLDERS[set];
		ctx.fill();
	} else {
		ctx.clip();
		const k = size / Math.min(photo.naturalWidth, photo.naturalHeight);
		const [w, h] = [photo.naturalWidth * k, photo.naturalHeight * k];
		ctx.drawImage(photo, x + (size - w) / 2, y + (size - h) / 2, w, h);
	}
	ctx.restore();
}

/** The title's glyphs (alpha > 0 is lit) at their LED size, and what's derived from them. */
interface TitleBake {
	glyphs: Uint8Array;
	/** The glyph rows the line's lit dots span (cap top to baseline), which the bars cover. */
	band: { top: number; bottom: number };
	/** Each glyph column's word in the line, as [from, to) glyph columns, or null in the gaps between words. */
	wordOf: ({ from: number; to: number } | null)[];
	/** Per glyph cell in the band, its distance in LEDs to the nearest lit one (wrapping round the period): the strokes
	 * bolden by lighting cells within a growing distance, up to `boldMax`, when the band is full. */
	strokeDist: Float32Array;
	boldMax: number;
	/** Per glyph column, how far (in LEDs, signed) it sits from the nearest character's middle: letters widen about it. */
	fromMiddle: Float32Array;
}

let cachedTitleBake: TitleBake | null = null;
/** Bakes the title's glyphs from Luminator (which must have loaded), once; the strip and its backside share them. */
function titleBake(): TitleBake {
	if (cachedTitleBake) return cachedTitleBake;
	const native = new Uint8Array(TITLE_NATIVE_PERIOD * TITLE_NATIVE_CAP_ROWS * 4);
	bakeLuminatorLine({ text: TITLE_TEXT, rgb: [255, 255, 255], startRow: 0 }, native, { cols: TITLE_NATIVE_PERIOD, rows: TITLE_NATIVE_CAP_ROWS });
	const period = TITLE_PERIOD_DOTS;
	const glyphs = new Uint8Array(period * TITLE_GLYPH_ROWS * 4);
	for (let row = 0; row < TITLE_GLYPH_ROWS; row++) {
		const from = Math.floor((row + 0.5) / TITLE_TEXT_SCALE) * TITLE_NATIVE_PERIOD;
		for (let col = 0; col < period; col++) {
			const src = (from + Math.min(Math.floor((col + 0.5) / TITLE_TEXT_SCALE), TITLE_NATIVE_PERIOD - 1)) * 4;
			glyphs.set(native.subarray(src, src + 4), (row * period + col) * 4);
		}
	}
	const lit = (row: number, col: number) => glyphs[(row * period + THREE.MathUtils.euclideanModulo(col, period)) * 4 + 3] > 0;
	const litRows = Array.from({ length: TITLE_GLYPH_ROWS }, (_, row) => row).filter((row) =>
		Array.from({ length: period }, (_, col) => lit(row, col)).some(Boolean),
	);
	const band = { top: litRows[0], bottom: litRows[litRows.length - 1] };
	const { top, bottom } = band;
	// Words are runs of lit columns broken by gaps wider than the space between letters; characters are the runs of
	// lit columns themselves, each with its middle halfway along it.
	const litCol = (col: number) => Array.from({ length: bottom - top + 1 }, (_, i) => lit(top + i, col)).some(Boolean);
	const litCols = Array.from({ length: period }, (_, col) => col).filter(litCol);
	const wordOf: TitleBake['wordOf'] = Array.from({ length: period }, () => null);
	let word = { from: litCols[0], to: litCols[0] + 1 };
	for (const col of litCols) {
		if (col - word.to > 4) word = { from: col, to: col + 1 };
		word.to = col + 1;
		for (let c = word.from; c < word.to; c++) wordOf[c] = word;
	}
	const middles: number[] = [];
	for (let col = 0; col < period; col++) {
		if (!litCol(col) || (col > 0 && litCol(col - 1))) continue;
		let end = col;
		while (end + 1 < period && litCol(end + 1)) end++;
		middles.push((col + end) / 2);
	}
	const fromMiddle = new Float32Array(period);
	for (let col = 0; col < period; col++) {
		let best = Infinity;
		for (const middle of middles) {
			const offset = THREE.MathUtils.euclideanModulo(col - middle + period / 2, period) - period / 2;
			if (Math.abs(offset) < Math.abs(best)) best = offset;
		}
		fromMiddle[col] = best;
	}
	const reach = 12;
	const strokeDist = new Float32Array(TITLE_GLYPH_ROWS * period).fill(Infinity);
	let boldMax = 1;
	for (let row = top; row <= bottom; row++) {
		for (let col = 0; col < period; col++) {
			let best = reach;
			for (let r = top; r <= bottom; r++) {
				for (let dc = -reach; dc <= reach; dc++) if (lit(r, col + dc)) best = Math.min(best, Math.hypot(dc, r - row));
			}
			strokeDist[row * period + col] = best;
			boldMax = Math.max(boldMax, best);
		}
	}
	cachedTitleBake = { glyphs, band, wordOf, strokeDist, boldMax, fromMiddle };
	return cachedTitleBake;
}

/**
 * Calls `visit` for every lit LED of the title, its rows slid `shift` columns right and `scrollCols[n]` left: `bar` once
 * the row has become its bar, otherwise the copy of the line and the glyph column it shows, and how lit the left fade
 * leaves it. Approaching its bar, each character widens about its middle and its strokes get bolder until the letters
 * run together.
 */
function visitTitleLeds(
	bake: TitleBake,
	shift: number,
	scrollCols: readonly number[],
	visit: (col: number, row: number, n: number, bar: boolean, copy: number, glyphCol: number, fade: number) => void,
) {
	const { glyphs, band, strokeDist, boldMax, fromMiddle } = bake;
	for (let row = 0; row < TITLE_DOT_ROWS; row++) {
		// The line whose capitals cover this row of LEDs, if any, and which of its glyph rows; other rows stay dark.
		const n = TITLE_ROW_DOT.findIndex((dotRow) => row - dotRow >= band.top && row - dotRow <= band.bottom);
		if (n < 0) continue;
		const line = TITLE_ROWS[n];
		const glyphRow = row - TITLE_ROW_DOT[n];
		const bar = TITLE_BARS[n];
		for (let col = 0; col < TITLE_DOT_COLS; col++) {
			const morph = TITLE_ROW_MORPH[n][col];
			if (morph >= 1) {
				const x = TITLE_BOX.x + (col + 0.5) * TITLE_PITCH_X;
				if (x < bar.x + bar.w || (x >= TITLE_BLOCK.x && x < TITLE_BLOCK.x + TITLE_BLOCK.w)) visit(col, row, n, true, 0, 0, 1);
				continue;
			}
			const fade = TITLE_FADE[col];
			if (fade === 0) continue;
			const along = col - line.dotCol - shift + scrollCols[n];
			const copy = Math.floor(along / TITLE_PERIOD_DOTS);
			const glyphCol = along - copy * TITLE_PERIOD_DOTS;
			const grow = THREE.MathUtils.clamp((morph - TITLE_GROW_START) / (1 - TITLE_GROW_START), 0, 1);
			// Read the glyph squeezed toward its character's middle, so the letter shows stretched; then light anything
			// near enough to a stroke there, so it shows bolder. Bolding builds slower, letting the widening read first,
			// and fills the whole band by the end.
			let src = glyphCol;
			if (grow > 0) {
				src = THREE.MathUtils.euclideanModulo(Math.round(glyphCol - fromMiddle[glyphCol] * (1 - 1 / (1 + grow * TITLE_WIDEN))), TITLE_PERIOD_DOTS);
			}
			const cell = glyphRow * TITLE_PERIOD_DOTS + src;
			if ((grow > 0 && strokeDist[cell] <= grow * grow * boldMax) || glyphs[cell * 4 + 3] > 0) visit(col, row, n, false, copy, glyphCol, fade);
		}
	}
}

// PH6's backside (Figma 166:1544): the same title, frozen, in black on white: the rows at Figma's opacities darkening
// to black through the recolouring, and the bars solid black; and the album panel in black. The backside overlay
// mirrors it.
const PH6_BACK_ROW_ALPHA = [0.7, 0.6, 0.5, 0.4];

/** Paints PH6's backside, in section px and unmirrored, over a white ground; `code` is the Spotify code. */
export function paintPh6Backside(ctx: CanvasRenderingContext2D, code: HTMLImageElement | null) {
	const r = TITLE_DOT_RADIUS_PX;
	const byAlpha = new Map<number, Path2D>();
	visitTitleLeds(titleBake(), 0, TITLE_ROWS.map(() => 0), (col, row, n, bar, _copy, _glyphCol, fade) => {
		const k = bar ? 1 : TITLE_ROW_RECOLOR[n][col];
		const alpha = Math.round((PH6_BACK_ROW_ALPHA[n] + (1 - PH6_BACK_ROW_ALPHA[n]) * k) * fade * 20) / 20;
		let path = byAlpha.get(alpha);
		if (!path) byAlpha.set(alpha, (path = new Path2D()));
		const cx = TITLE_BOX.x + (col + 0.5) * TITLE_PITCH_X;
		const cy = TITLE_GRID_TOP + (row + 0.5) * TITLE_PITCH_Y;
		path.moveTo(cx + r, cy);
		path.arc(cx, cy, r, 0, Math.PI * 2);
	});
	for (const [alpha, path] of byAlpha) {
		ctx.fillStyle = `rgba(0, 0, 0, ${alpha})`;
		ctx.fill(path);
	}
	drawTextBlock(ctx, ALBUM_HEADING, '#000000');
	const flush = (cells: [number, number][]) => {
		const left = Math.min(...cells.map(([col]) => col));
		return cells.map(([col, row]): [number, number] => [col - left, row]);
	};
	ctx.fillStyle = '#000000';
	ctx.beginPath();
	for (const [col, row] of [...ALBUM_TITLE.flatMap((item) => flush(albumTextDots(item))), ...(code ? flush(albumCodeDots(code)) : [])]) {
		const cx = ALBUM_GRID.x + (col + 0.5) * ALBUM_PITCH;
		const cy = ALBUM_GRID.y + (row + 0.5) * ALBUM_PITCH;
		ctx.moveTo(cx + ALBUM_DOT_RADIUS, cy);
		ctx.arc(cx, cy, ALBUM_DOT_RADIUS, 0, Math.PI * 2);
	}
	ctx.fill();
}
export const PH6_BACKSIDE_CODE_URL = ALBUM_CODE.url;

// PH7's backside (Figma 205:153): all three headings stacked in black, 42px apart, and the five slots outlined in 4px
// black, on white.
const PH7_BACK_LINE_PITCH = 42;
const PH7_BACK_BORDER = 4;
/** Paints PH7's backside, in section px and unmirrored, over a white ground. */
export function paintPh7Backside(ctx: CanvasRenderingContext2D) {
	PH7_WORDS.forEach((word, i) => drawTextBlock(ctx, { ...ph7Heading(word), top: PH7_FRAME.y + i * PH7_BACK_LINE_PITCH }, '#000000'));
	const { x, y, size, pitch, count, radius } = PH7_SLOTS;
	const inset = PH7_BACK_BORDER / 2;
	ctx.strokeStyle = '#000000';
	ctx.lineWidth = PH7_BACK_BORDER;
	ctx.beginPath();
	for (let i = 0; i < count; i++) ctx.roundRect(x + i * pitch + inset, y + inset, size - PH7_BACK_BORDER, size - PH7_BACK_BORDER, radius - inset);
	ctx.stroke();
}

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
	private readonly title: { mesh: THREE.Mesh; leds: Uint8Array; texture: THREE.DataTexture };
	/** The album and artist names, on their own strip, and the cover mix they were last painted at. */
	private readonly albumTitle: { canvas: HTMLCanvasElement; texture: THREE.CanvasTexture };
	private albumTitleMix = -1;
	/** PH7's carousel: its strip, whether its font is in, the set showing, and the clock through the period. */
	private readonly ph7: { canvas: HTMLCanvasElement; texture: THREE.CanvasTexture };
	private ph7Ready = false;
	private ph7Set = 0;
	private ph7Clock = 0;
	/** The lit cells of each name, and of the Spotify code, on the album's shared dot grid, once found. */
	private albumDots: { title: [number, number][][]; code: [number, number][] } | null = null;
	/** The title's glyphs and what's derived from them, once the font has loaded. */
	private titleBake: TitleBake | null = null;
	/** The album cover (or video) at one pixel per LED over the columns from TITLE_MEDIA_COL on, and how far the bars
	 * have swapped to it (0 liquid, 1 cover) and which way they're heading. */
	private titleMedia: CanvasImageSource | null = null;
	private titleMediaPixels: Uint8ClampedArray | null = null;
	private titleMediaMix = 0;
	private titleMediaOn = false;
	/** How far the strip has scrolled (section px, from its middle), and each row's scroll offset as last painted. */
	private titleScrollPx = 0;
	private titleScrollCols = TITLE_ROWS.map(() => 0);
	/** How far (section px) the scroll is past the middle of the album's stretch, and what the cover was sampled at. */
	private titleMediaScrollPx = 0;
	private titleMediaSampledPx = NaN;
	/** The block's stripes (phase along x in px, where the pointer has dragged it, speed in px/ms), whether they're
	 * held, the phase last painted, and its colour cycle (which colour, and the clock toward the next wipe). */
	private blockPhase = 0;
	private blockTarget = 0;
	private blockVelocity: number = BLOCK_STRIPES.driftPxPerMs;
	private blockHeld = false;
	private blockPointerId: number | null = null;
	private blockLast = { x: 0, y: 0 };
	private blockPaintedPhase = 0;
	private blockColor = 0;
	private blockClock = 0;
	/** Wipes left in a hover's quick run through the colours, and whether the pointer is over the block. */
	private blockBurst = 0;
	private blockPointed = false;
	/** Seconds the bars' blobs have drifted for. */
	private titleTime = 0;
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
		this.albumTitle = this.buildAlbumTitle(radialThickness, maskUniforms);
		this.ph7 = this.buildCanvasStrip(PH7_FRAME, PH7_STRIP_SCALE, radialThickness, maskUniforms);

		this.buildNotes();
		this.paintStrip();
		this.paintTitle();
		void Promise.all([
			Promise.all(PHOTO_URLS.map((url) => loadImage(url).then((image) => this.images.set(url, image)))),
			loadImage(TITLE_MEDIA_URL).then((image) => {
				this.titleMedia = image;
				this.sampleTitleMedia();
			}),
			loadLuminatorFont(),
			document.fonts.load(`500 14px "${FONT_FAMILY}"`).catch(() => []),
			document.fonts.load(`16px ${LUMINATOR('4X7')}`).catch(() => []),
			...PH7_PHOTO_URLS.map((url) => loadImage(url).then((image) => this.images.set(url, image))),
			loadImage(ALBUM_CODE.url).then((image) => this.images.set(ALBUM_CODE.url, image)),
		]).then(() => {
			if (this.disposed) return;
			this.paintStrip();
			this.titleBake = titleBake();
			this.paintTitle();
			const code = this.images.get(ALBUM_CODE.url);
			// Snapping each line to the grid on its own can leave their left edges a dot apart, so start them all on the
			// grid's first column, under the heading.
			const flush = (cells: [number, number][]) => {
				const left = Math.min(...cells.map(([col]) => col));
				return cells.map(([col, row]): [number, number] => [col - left, row]);
			};
			this.albumDots = {
				title: ALBUM_TITLE.map((item) => flush(albumTextDots(item))),
				code: code ? flush(albumCodeDots(code)) : [],
			};
			this.paintAlbumTitle();
			this.ph7Ready = true;
			this.paintPh7();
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

	/** Tell the overlay how far the scroll is past the strip's middle (section px), for the rows' scroll slide. */
	setScroll(px: number) {
		this.titleScrollPx = px;
	}

	/** Tell the overlay how far the scroll is past the middle of the album's stretch (section px), for the parallax. */
	setAlbumScroll(px: number) {
		this.titleMediaScrollPx = px;
	}

	/** Tell the overlay whether the album panel's stretch faces the camera: the bars then show the album cover. */
	setAlbumFocus(focused: boolean) {
		if (focused === this.titleMediaOn) return;
		this.titleMediaOn = focused;
		if (this.reducedMotion) {
			this.titleMediaMix = focused ? 1 : 0;
			this.paintTitle();
			this.paintAlbumTitle();
			this.requestRender();
		}
	}

	/** Tell the overlay whether the strip is on screen; the notes only lift while it is. */
	setOnScreen(onScreen: boolean) {
		this.onScreen = onScreen;
	}

	/** Advances the title and the notes by one frame (`dt` seconds); true when anything moved. */
	update(dt: number): boolean {
		let changed = this.onScreen ? this.curlNotes(dt) : this.settleNotes();
		if (this.onScreen && !this.reducedMotion) {
			this.titleTime += dt;
			if (this.advancePh7(dt)) changed = true;
			const blockMoved = this.advanceBlock(dt);
			const swap = dt / TITLE_MEDIA_SWAP_S;
			this.titleMediaMix = THREE.MathUtils.clamp(this.titleMediaMix + (this.titleMediaOn ? swap : -swap), 0, 1);
			if (this.titleMediaMix !== this.albumTitleMix) {
				this.paintAlbumTitle();
				changed = true;
			}
			this.titleClock += dt * TITLE_DOT_COLS_PER_SEC;
			const scrolled = TITLE_ROW_SCROLL.some((rate, n) => Math.round(this.titleScrollPx * rate) !== this.titleScrollCols[n]);
			if (this.titleClock >= 1 || scrolled) {
				this.titleShift = (this.titleShift + Math.floor(this.titleClock)) % TITLE_PERIOD_DOTS;
				this.titleClock %= 1;
				this.titleScrollCols = TITLE_ROW_SCROLL.map((rate) => Math.round(this.titleScrollPx * rate));
				const moved = Math.abs(this.titleMediaScrollPx - this.titleMediaSampledPx) >= 1 || Number.isNaN(this.titleMediaSampledPx);
				if (this.titleMediaMix > 0 && (this.titleMedia instanceof HTMLVideoElement || moved)) this.sampleTitleMedia();
				this.paintTitle();
				changed = true;
			} else if (blockMoved) {
				this.paintBlock();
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

	/** Whether the pointer is over the block's stripes, which can be grabbed. */
	blockHovered(clientX: number, clientY: number, canvas: HTMLCanvasElement, camera: THREE.Camera, occluders: THREE.Object3D[]) {
		const pointed = !this.reducedMotion && this.onBlock(clientX, clientY, canvas, camera, occluders);
		// Arriving on it sets off a quick run through all the colours, from wherever the cycle is.
		if (pointed && !this.blockPointed && this.blockBurst === 0) {
			this.blockBurst = BLOCK_CYCLE.hoverWipes;
			this.blockClock = 0;
			this.requestRender();
		}
		this.blockPointed = pointed;
		return pointed;
	}

	clearHover() {
		this.hoveredNote = -1;
		this.blockPointed = false;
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
		drawAlbum(ctx);
		this.texture.needsUpdate = true;
	}

	/** One frame of the carousel: hold, then move the tiles up; true when it needs repainting. */
	private advancePh7(dt: number) {
		if (!this.ph7Ready) return false;
		this.ph7Clock += dt;
		const hold = PH7_CAROUSEL.periodS - PH7_MOVE_TOTAL_S;
		if (this.ph7Clock < hold) return false;
		if (this.ph7Clock >= PH7_CAROUSEL.periodS) {
			this.ph7Set = (this.ph7Set + 1) % PH7_WORDS.length;
			this.ph7Clock = 0;
		}
		this.paintPh7();
		return true;
	}

	/**
	 * PH7's frame: the heading, then the tiles over it, clipped to the frame. The heading fades to black; then each slot's
	 * tile from the current set rises out of the top as the next set's rises in from below, slot by slot; once the last
	 * tile to cross the heading has settled, it fades back in with the next word.
	 */
	private paintPh7() {
		const { canvas, texture } = this.ph7;
		const ctx = canvas.getContext('2d')!;
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.clearRect(0, 0, canvas.width, canvas.height);
		if (!this.ph7Ready) return;
		ctx.setTransform(PH7_STRIP_SCALE, 0, 0, PH7_STRIP_SCALE, -PH7_FRAME.x * PH7_STRIP_SCALE, 0);
		const cur = this.ph7Set;
		const next = (cur + 1) % PH7_WORDS.length;
		const { fadeOutS, fadeInS, moveS, staggerS } = PH7_CAROUSEL;
		// Time since the heading started fading out (negative while holding).
		const t = this.ph7Clock - (PH7_CAROUSEL.periodS - PH7_MOVE_TOTAL_S);
		const rise = (slot: number) => easeInOutCubic(THREE.MathUtils.clamp((t - fadeOutS - slot * staggerS) / moveS, 0, 1));
		// The last slot whose tile crosses the heading (at its widest word), and when that tile settles.
		ctx.font = PH7_FONT;
		const headingW = Math.max(...PH7_WORDS.map((word) => ctx.measureText(`${PH7_HEADING_TEXT} ${word}`).width));
		const lastCover = Math.min(Math.floor(headingW / PH7_SLOTS.pitch), PH7_SLOTS.count - 1);
		const fadeInAt = fadeOutS + lastCover * staggerS + moveS;
		const shown = t < fadeInAt
			? 1 - easeInOutCubic(THREE.MathUtils.clamp(t / fadeOutS, 0, 1))
			: easeInOutCubic(THREE.MathUtils.clamp((t - fadeInAt) / fadeInS, 0, 1));
		if (shown > 0) {
			ctx.globalAlpha = shown;
			drawTextBlock(ctx, ph7Heading(PH7_WORDS[t < fadeOutS ? cur : next]));
			ctx.globalAlpha = 1;
		}
		ctx.save();
		ctx.beginPath();
		ctx.rect(PH7_FRAME.x, PH7_FRAME.y, PH7_FRAME.w, PH7_FRAME.h);
		ctx.clip();
		const { x, y, pitch, count } = PH7_SLOTS;
		for (let slot = 0; slot < count; slot++) {
			const lift = rise(slot) * PH7_CAROUSEL.travelPx;
			const tileX = x + slot * pitch;
			if (lift < PH7_CAROUSEL.travelPx) drawPh7Tile(ctx, tileX, y - lift, cur, slot, this.images);
			if (lift > 0) drawPh7Tile(ctx, tileX, y + PH7_CAROUSEL.travelPx - lift, next, slot, this.images);
		}
		ctx.restore();
		texture.needsUpdate = true;
	}

	/** A strip of the ribbon face over the album and artist names, in front of the main strip, with its own texture. */
	private buildAlbumTitle(radialThickness: number, maskUniforms: ProjectMaskUniforms) {
		return this.buildCanvasStrip(ALBUM_TITLE_BOX, ALBUM_TITLE_SCALE, radialThickness, maskUniforms);
	}

	/** A strip of the ribbon face over a box of the section, in front of the main strip, with its own clear canvas. */
	private buildCanvasStrip(box: { x: number; w: number }, scale: number, radialThickness: number, maskUniforms: ProjectMaskUniforms) {
		const { left, width } = PH5_SECTION_PX;
		const { x, w } = box;
		const arcLeft = left + (this.forwardIsRight ? x : width - x - w);
		const geometry = buildRibbonStripGeometry(this.sampler, arcLeft, w, radialThickness, this.faceHeight);
		const canvas = document.createElement('canvas');
		canvas.width = w * scale;
		canvas.height = RIBBON_HEIGHT_PX * scale;
		const texture = new THREE.CanvasTexture(canvas);
		texture.minFilter = THREE.LinearFilter;
		texture.generateMipmaps = false;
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
					vec4 color = texture2D(uMap, vUv);
					if (color.a < 0.01) discard;
					gl_FragColor = color;
				}
			`,
			uniforms: { uMap: { value: texture }, ...maskUniforms },
			transparent: true,
			depthWrite: false,
		});
		this.materials.push(material);
		this.geometries.push(geometry);
		this.textures.push(texture);
		this.group.add(new THREE.Mesh(geometry, material));
		return { canvas, texture };
	}

	/**
	 * The album and artist names, as dots, each blended from its own colour toward the cover's blue as far as the swap
	 * has got, and the Spotify code likewise from slate, as dots on the same grid.
	 */
	private paintAlbumTitle() {
		const { canvas, texture } = this.albumTitle;
		const ctx = canvas.getContext('2d')!;
		const mix = this.titleMediaMix;
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.clearRect(0, 0, canvas.width, canvas.height);
		ctx.setTransform(ALBUM_TITLE_SCALE, 0, 0, ALBUM_TITLE_SCALE, -ALBUM_TITLE_BOX.x * ALBUM_TITLE_SCALE, 0);
		const dots = (cells: [number, number][], color: string) => {
			ctx.fillStyle = color;
			ctx.beginPath();
			for (const [col, row] of cells) {
				const cx = ALBUM_GRID.x + (col + 0.5) * ALBUM_PITCH;
				const cy = ALBUM_GRID.y + (row + 0.5) * ALBUM_PITCH;
				ctx.moveTo(cx + ALBUM_DOT_RADIUS, cy);
				ctx.arc(cx, cy, ALBUM_DOT_RADIUS, 0, Math.PI * 2);
			}
			ctx.fill();
		};
		const toBlue = (color: readonly number[]) => {
			const [r, g, b] = color.map((c, j) => Math.round(c + (ALBUM_BLUE[j] - c) * mix));
			return `rgb(${r}, ${g}, ${b})`;
		};
		if (this.albumDots) {
			ALBUM_TITLE.forEach(({ color }, i) => dots(this.albumDots!.title[i], toBlue(color)));
			dots(this.albumDots.code, toBlue(ALBUM_CODE_SLATE));
		}
		this.albumTitleMix = mix;
		texture.needsUpdate = true;
	}

	/** A strip of the ribbon face over the title's box, in front of the main strip, with its own texture. */
	private buildTitle(radialThickness: number, maskUniforms: ProjectMaskUniforms) {
		const { left, width } = PH5_SECTION_PX;
		// The strip runs along the arc, so with the section mirrored its arc start is the box's right edge.
		const arcLeft = left + (this.forwardIsRight ? TITLE_BOX.x : width - TITLE_BOX.x - TITLE_BOX.w);
		const geometry = buildRibbonStripGeometry(this.sampler, arcLeft, TITLE_BOX.w, radialThickness, this.faceHeight);
		// One texel per LED: its colour, and how lit it is (0 is off) as alpha. The shader draws each as a round dot blended
		// over the strip, so it shows between them and through the fades (the bio runs under the box's left end).
		const leds = new Uint8Array(TITLE_DOT_COLS * TITLE_DOT_ROWS * 4);
		const texture = new THREE.DataTexture(leds, TITLE_DOT_COLS, TITLE_DOT_ROWS, THREE.RGBAFormat);
		texture.magFilter = THREE.NearestFilter;
		texture.minFilter = THREE.NearestFilter;
		texture.needsUpdate = true;
		const f = (n: number) => n.toFixed(4);
		const material = new THREE.ShaderMaterial({
			vertexShader: /* glsl */ `
				varying vec2 vUv;
				void main() {
					vUv = uv;
					gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
				}
			`,
			fragmentShader: /* glsl */ `
				uniform sampler2D uLeds;
				varying vec2 vUv;
				${PROJECT_MOSAIC_MASKS_GLSL}
				const vec2 GRID = vec2(${f(TITLE_DOT_COLS)}, ${f(TITLE_DOT_ROWS)});
				const vec2 PITCH = vec2(${f(TITLE_PITCH_X)}, ${f(TITLE_PITCH_Y)});
				// How much of a lit cell its round dot covers: what the grid averages to once a screen pixel spans the cell.
				const float COVERAGE = ${f((Math.PI * TITLE_DOT_RADIUS_PX ** 2) / (TITLE_PITCH_X * TITLE_PITCH_Y))};
				void main() {
					vec2 cell = vec2(vUv.x * ${f(TITLE_BOX.w)}, (1.0 - vUv.y) * ${f(RIBBON_HEIGHT_PX)} - ${f(TITLE_GRID_TOP)}) / PITCH;
					// Ribbon px per screen px, from the continuous cell coordinate (fract would jump at every cell edge), and
					// taken before any discard so the derivatives stay defined.
					vec2 footprint = fwidth(cell) * PITCH;
					float pxRibbon = max(footprint.x, footprint.y);
					if (projectMosaicCoverage(gl_FragCoord.xy) > 0.5) discard;
					if (any(lessThan(cell, vec2(0.0))) || any(greaterThanEqual(cell, GRID))) discard;
					vec4 led = texture2D(uLeds, (floor(cell) + 0.5) / GRID);
					if (led.a < 0.01) discard;
					float dist = length((fract(cell) - 0.5) * PITCH);
					float aa = max(pxRibbon * 0.6, 0.05);
					float dot = 1.0 - smoothstep(${f(TITLE_DOT_RADIUS_PX)} - aa, ${f(TITLE_DOT_RADIUS_PX)} + aa, dist);
					// Dots under ~4 screen px apart beat against the pixel grid (moire bands), so they fade to their average
					// coverage, reaching it at 2 px apart, where a dot can no longer be told from the gap beside it.
					float cellsPerPx = pxRibbon / ${f(Math.min(TITLE_PITCH_X, TITLE_PITCH_Y))};
					dot = mix(dot, COVERAGE, smoothstep(0.25, 0.5, cellsPerPx));
					if (dot * led.a < 0.01) discard;
					gl_FragColor = vec4(led.rgb, dot * led.a);
				}
			`,
			uniforms: { uLeds: { value: texture }, ...maskUniforms },
			transparent: true,
			depthWrite: false,
		});
		this.materials.push(material);
		this.geometries.push(geometry);
		this.textures.push(texture);
		const mesh = new THREE.Mesh(geometry, material);
		this.group.add(mesh);
		return { mesh, leds, texture };
	}

	/**
	 * The title rows at their current offset, as a dot matrix: each LED lit in its copy's colour wherever the baked
	 * glyphs cover its cell, and dark elsewhere. Writes `leds` for the title's shader to draw.
	 */
	private paintTitle() {
		const { leds, texture } = this.title;
		leds.fill(0);
		const bake = this.titleBake;
		if (bake) {
			visitTitleLeds(bake, this.titleShift, this.titleScrollCols, (col, row, n, bar, copy, glyphCol, fade) => {
				const i = (row * TITLE_DOT_COLS + col) * 4;
				// The bars show the blob liquid (or the cover).
				if (bar) {
					const fill = this.barFill(col, row);
					if (!fill) return;
					leds[i] = fill[0];
					leds[i + 1] = fill[1];
					leds[i + 2] = fill[2];
					leds[i + 3] = 255;
					return;
				}
				const line = TITLE_ROWS[n];
				let [r, g, b] = line.colors[THREE.MathUtils.euclideanModulo(copy, line.colors.length)];
				// Top-row words take on peach while their middle is in the peach span.
				const word = n === 0 ? bake.wordOf[glyphCol] : null;
				if (word) {
					const middle = (col - glyphCol + (word.from + word.to) / 2) * TITLE_PITCH_X;
					const inside = Math.min(middle - TITLE_PEACH_SPAN.from, TITLE_PEACH_SPAN.to - middle) / TITLE_PEACH_FADE_PX;
					const k = Math.round(THREE.MathUtils.clamp(inside, 0, 1) * TITLE_PEACH_STEPS) / TITLE_PEACH_STEPS;
					r += (PEACH[0] - r) * k;
					g += (PEACH[1] - g) * k;
					b += (PEACH[2] - b) * k;
				}
				const k = TITLE_ROW_RECOLOR[n][col];
				const fill = k > 0 ? this.barFill(col, row) : null;
				if (fill) {
					r += (fill[0] - r) * k;
					g += (fill[1] - g) * k;
					b += (fill[2] - b) * k;
				}
				leds[i] = r;
				leds[i + 1] = g;
				leds[i + 2] = b;
				leds[i + 3] = 255 * fade;
			});
		}
		texture.needsUpdate = true;
	}

	/** The colour the bars show at an LED: the liquid, or, as far as the swap has reached this LED, the album cover. */
	private barFill(col: number, row: number): readonly number[] | null {
		if (TITLE_BOX.x + (col + 0.5) * TITLE_PITCH_X >= TITLE_BLOCK.x) return this.blockFill(col, row);
		const pixels = this.titleMediaPixels;
		const mediaCol = col - TITLE_MEDIA_COL;
		if (pixels && mediaCol >= 0 && mediaCol < TITLE_MEDIA_COLS && row < TITLE_MEDIA_ROWS && this.titleMediaMix > cellHash(col, row, 5)) {
			const i = (row * TITLE_MEDIA_COLS + mediaCol) * 4;
			this.mediaFill[0] = pixels[i];
			this.mediaFill[1] = pixels[i + 1];
			this.mediaFill[2] = pixels[i + 2];
			return this.mediaFill;
		}
		return TITLE_BAR_FILLS[this.blobColor(col, row)];
	}
	private readonly mediaFill = [0, 0, 0];

	/**
	 * The block's colour at an LED, or null where a stripe leaves it off: its tricolour (mid-wipe, the next one below
	 * the wipe's edge), or, as far as the swap to the cover has reached this LED, the album names' blue.
	 */
	private blockFill(col: number, row: number): readonly number[] | null {
		const x = TITLE_BOX.x + (col + 0.5) * TITLE_PITCH_X - TITLE_BLOCK.x;
		const y = TITLE_GRID_TOP + (row + 0.5) * TITLE_PITCH_Y;
		if (THREE.MathUtils.euclideanModulo(x + y - this.blockPhase, BLOCK_STRIPES.tile) >= BLOCK_STRIPES.lit) return null;
		if (this.titleMediaMix > cellHash(col, row, 5)) return ALBUM_BLUE;
		const { colors } = BLOCK_CYCLE;
		const { holdS, wipeS } = this.blockTiming;
		const wipe = (this.blockClock - holdS) / wipeS;
		const height = TITLE_LINES * TITLE_ROW_PITCH * TITLE_PITCH_Y;
		const next = wipe > 0 && x + (y - TITLE_GRID_TOP) > (1 - wipe) * (TITLE_BLOCK.w + height);
		return colors[(this.blockColor + (next ? 1 : 0)) % colors.length];
	}

	/** The current hold and wipe: the slow cycle's, or none and a quick one while a hover's run lasts. */
	private get blockTiming() {
		return this.blockBurst > 0 ? { holdS: 0, wipeS: BLOCK_CYCLE.hoverWipeS } : { holdS: BLOCK_CYCLE.holdS, wipeS: BLOCK_CYCLE.wipeS };
	}

	/** Rewrites only the block's LEDs, for when only its stripes or colour have moved. */
	private paintBlock() {
		const bake = this.titleBake;
		if (!bake) return;
		const { leds, texture } = this.title;
		const col0 = Math.floor((TITLE_BLOCK.x - TITLE_BOX.x) / TITLE_PITCH_X);
		for (let row = 0; row < TITLE_DOT_ROWS; row++) {
			const n = TITLE_ROW_DOT.findIndex((dotRow) => row - dotRow >= bake.band.top && row - dotRow <= bake.band.bottom);
			if (n < 0) continue;
			for (let col = col0; col < TITLE_DOT_COLS; col++) {
				const x = TITLE_BOX.x + (col + 0.5) * TITLE_PITCH_X;
				if (x < TITLE_BLOCK.x || x >= TITLE_BLOCK.x + TITLE_BLOCK.w) continue;
				const i = (row * TITLE_DOT_COLS + col) * 4;
				const fill = this.blockFill(col, row);
				leds[i] = fill ? fill[0] : 0;
				leds[i + 1] = fill ? fill[1] : 0;
				leds[i + 2] = fill ? fill[2] : 0;
				leds[i + 3] = fill ? 255 : 0;
			}
		}
		texture.needsUpdate = true;
	}

	/** One frame of the block: its stripes' drift or fling, and its colour cycle; true when its LEDs moved. */
	private advanceBlock(dt: number) {
		const ms = Math.min(dt * 1000, 32);
		const base = BLOCK_STRIPES.driftPxPerMs;
		if (this.blockHeld) {
			this.blockVelocity += (BLOCK_STRIPES.pull * (this.blockTarget - this.blockPhase) - BLOCK_STRIPES.damp * this.blockVelocity) * ms;
			this.blockVelocity = THREE.MathUtils.clamp(this.blockVelocity, -BLOCK_STRIPES.top, BLOCK_STRIPES.top);
		} else {
			this.blockVelocity = base + (this.blockVelocity - base) * Math.exp(-ms / BLOCK_STRIPES.coastMs);
		}
		this.blockPhase += this.blockVelocity * ms;
		if (!this.blockHeld && Math.abs(this.blockPhase) > BLOCK_STRIPES.tile * 100) {
			this.blockPhase = THREE.MathUtils.euclideanModulo(this.blockPhase, BLOCK_STRIPES.tile);
		}
		this.blockClock += dt;
		const { holdS, wipeS } = this.blockTiming;
		if (this.blockClock >= holdS + wipeS) {
			this.blockClock = 0;
			this.blockColor = (this.blockColor + 1) % BLOCK_CYCLE.colors.length;
			if (this.blockBurst > 0) this.blockBurst--;
		}
		// Repaint once the stripes have moved a fair part of an LED, or while wiping.
		const wiping = this.blockClock > this.blockTiming.holdS;
		if (!wiping && Math.abs(this.blockPhase - this.blockPaintedPhase) < TITLE_PITCH_X / 3) return false;
		this.blockPaintedPhase = this.blockPhase;
		return true;
	}

	/** Whether a point of the screen is on the block (and not behind anything). */
	private onBlock(clientX: number, clientY: number, canvas: HTMLCanvasElement, camera: THREE.Camera, occluders: THREE.Object3D[]) {
		const point = this.pick(clientX, clientY, canvas, camera, occluders);
		return (
			point !== null &&
			point.x >= TITLE_BLOCK.x &&
			point.x < TITLE_BLOCK.x + TITLE_BLOCK.w &&
			point.y >= TITLE_GRID_TOP &&
			point.y < TITLE_GRID_TOP + TITLE_LINES * TITLE_ROW_PITCH * TITLE_PITCH_Y
		);
	}

	get isBlockHeld() {
		return this.blockHeld;
	}

	/** Grabs the block's stripes if the pointer went down on it. */
	handlePointerDown(e: PointerEvent, canvas: HTMLCanvasElement, camera: THREE.Camera, occluders: THREE.Object3D[]) {
		if (e.button !== 0 || this.reducedMotion || !this.onBlock(e.clientX, e.clientY, canvas, camera, occluders)) return false;
		e.preventDefault();
		try {
			canvas.setPointerCapture(e.pointerId);
		} catch {
			// Synthetic pointer events can't be captured.
		}
		this.blockHeld = true;
		this.blockPointerId = e.pointerId;
		this.blockTarget = this.blockPhase;
		this.blockLast = { x: e.clientX, y: e.clientY };
		this.requestRender();
		return true;
	}

	handlePointerDrag(e: PointerEvent) {
		if (!this.blockHeld) return false;
		this.blockTarget += e.clientX - this.blockLast.x + (e.clientY - this.blockLast.y);
		this.blockLast = { x: e.clientX, y: e.clientY };
		this.requestRender();
		return true;
	}

	handlePointerRelease(pointerId: number, canvas: HTMLCanvasElement) {
		if (!this.blockHeld || (this.blockPointerId !== null && pointerId !== this.blockPointerId)) return false;
		try {
			if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
		} catch {
			// Already released.
		}
		this.blockHeld = false;
		this.blockPointerId = null;
		this.requestRender();
		return true;
	}

	/** Draws the album cover (or the video's current frame), cover-fit, at one pixel per LED into `titleMediaPixels`. */
	private sampleTitleMedia() {
		const media = this.titleMedia;
		if (!media) return;
		const [w, h] =
			media instanceof HTMLVideoElement ? [media.videoWidth, media.videoHeight] : [(media as HTMLImageElement).naturalWidth, (media as HTMLImageElement).naturalHeight];
		if (!w || !h) return;
		this.mediaCanvas ??= Object.assign(document.createElement('canvas'), { width: TITLE_MEDIA_COLS, height: TITLE_MEDIA_ROWS });
		const ctx = this.mediaCanvas.getContext('2d', { willReadFrequently: true });
		if (!ctx) return;
		// Cover-fit in real px: an LED is wider than it is tall, so the grid's px aspect decides the crop.
		const boxW = TITLE_MEDIA_COLS * TITLE_PITCH_X;
		const boxH = TITLE_MEDIA_ROWS * TITLE_PITCH_Y;
		const scale = Math.max(boxW / w, boxH / h) * TITLE_MEDIA_ZOOM;
		const [srcW, srcH] = [boxW / scale, boxH / scale];
		// Slide the crop across the spare the zoom leaves, against the scroll, so the cover lags the strip.
		const slide = THREE.MathUtils.clamp(this.titleMediaScrollPx / TITLE_MEDIA_PARALLAX_PX, -1, 1);
		const srcX = ((w - srcW) / 2) * (1 - slide);
		ctx.drawImage(media, srcX, (h - srcH) / 2, srcW, srcH, 0, 0, TITLE_MEDIA_COLS, TITLE_MEDIA_ROWS);
		this.titleMediaSampledPx = this.titleMediaScrollPx;
		this.titleMediaPixels = ctx.getImageData(0, 0, TITLE_MEDIA_COLS, TITLE_MEDIA_ROWS).data;
	}
	private mediaCanvas: HTMLCanvasElement | null = null;

	/** Which of peach (0), pink (1) or blue (2) the bars' liquid shows at an LED right now. */
	private blobColor(col: number, row: number): 0 | 1 | 2 {
		const t = this.titleTime;
		let x = TITLE_BOX.x + (col + 0.5) * TITLE_PITCH_X;
		let y = TITLE_GRID_TOP + (row + 0.5) * TITLE_PITCH_Y;
		// Ripple the plane so the bands wobble like liquid rather than holding round.
		const wx = 14 * Math.sin(y * 0.07 + t * 1.3) + 9 * Math.sin((x + y) * 0.021 - t * 0.8);
		y += 10 * Math.sin(x * 0.035 - t * 1.1);
		x += wx;
		let field = 0.25 * Math.sin(x * 0.025 - t * 0.9);
		for (const blob of TITLE_BLOBS) {
			const dx = x - (blob.x + blob.ax * Math.sin(t * blob.wx + blob.p));
			const dy = y - (blob.y + blob.ay * Math.sin(t * blob.wy + blob.p * 1.7));
			field += (blob.r * blob.r) / (dx * dx + dy * dy + blob.r * blob.r);
		}
		const level = field * TITLE_BLOB_BANDS - t * TITLE_BLOB_FLOW + (cellHash(col, row, 1) - 0.5) * TITLE_BLOB_DITHER;
		return THREE.MathUtils.euclideanModulo(Math.floor(level), 3) as 0 | 1 | 2;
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
