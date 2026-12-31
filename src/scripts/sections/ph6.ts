import * as THREE from 'three';
import { type Dvd3ColorSource } from './dvd3';
import { PROJECT_MOSAIC_MASKS_GLSL, type ProjectMaskUniforms } from '../horizons-mask';
import { bakeLuminatorLine, LED_GRID, loadLuminatorFont, TRICOLOR_CHEVRON } from '../dot-matrix';
import {
	buildRibbonCanvasStrip,
	drawCover,
	drawTextBlock,
	FONT_FAMILY,
	line,
	loadImage,
	PH5_SECTION_PX,
	PH8_FRAME,
	type TextBlock,
} from './ph5';
import { buildRibbonStripGeometry, RIBBON_HEIGHT_PX, type OutwardSurfaceSampler } from '../ribbon-content';

// PH6 (Figma 165:1311): "Random Favorite Things" — a dot-matrix of rows sliding left to right into liquid bars (which
// turn into the favourite album cover when focused), under five 3D sticky notes, then the favourite album panel and an
// interactive striped LED block at the far end. Sits on PH5's black strip from PH6_LEFT_PX to PH6_LEFT_PX + PH6_WIDTH_PX.
const BLACK = '#000';
const HELVETICA = '"Helvetica Neue", Helvetica';

export const PH6_LEFT_PX = 822;
export const PH6_WIDTH_PX = 2867;

// The title ("sliding text", 163:1258): rows of the same line repeated end to end, 8px apart, each row starting at its
// own offset and clipped to the box, in white at falling opacity. The notes sit over most of it. Every row slides left
// to right forever, and at the box's right end turns into a bar of colour (164:1293). The LED box runs on past the text, under the bars.
// It runs on to the end of PH6, where a block of the same LEDs (168:2732) closes it after the album panel.
const TITLE_BOX = { x: PH6_LEFT_PX, y: 8, w: PH6_WIDTH_PX, h: 184 } as const;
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
const TITLE_BARS_END = PH6_LEFT_PX + 2155;
/** The block at PH6's far end (section px): LEDs over the rows' full height, in a flat colour (blue with the album
 * cover) crossed by moving stripes of unlit LEDs. */
const TITLE_BLOCK = { x: PH6_LEFT_PX + 2766, w: 101 } as const;
// PH7's 101 × 184 stripe block (Figma 234:1312) uses the same LEDs with 8px vertical margins.
const PH7_BLOCK_X = PH8_FRAME.x - 16 - TITLE_BLOCK.w;
const PH7_BLOCK_SCALE_Y = TITLE_BOX.h / (RIBBON_HEIGHT_PX - 2 * TITLE_GRID_TOP);
// The block's stripes are the main site's sidebar stripes (Sidebar.astro): 45° bands on a 43.5px tile, lit where
// (x + y - phase) mod TILE falls under LIT, drifting a tile every 2.5s. They can be grabbed and flung with the same heavy
// physics as there and DVD1's: pulled after the pointer by a spring (PULL, DAMP), never faster than TOP, coasting back
// to the drift over COAST_MS once let go. A drag of (dx, dy) shifts them by dx + dy.
const BLOCK_STRIPES = { tile: 43.5, lit: 22.63, driftPxPerMs: 43.5 / 2500, pull: 0.00012, damp: 0.018, coastMs: 900, top: 0.8 } as const;
/** The block's first LED column. */
const TITLE_BLOCK_COL = Math.floor((TITLE_BLOCK.x - TITLE_BOX.x) / TITLE_PITCH_X);
function stripeLit(x: number, y: number, phase: number) {
	return THREE.MathUtils.euclideanModulo(x + y - phase, BLOCK_STRIPES.tile) < BLOCK_STRIPES.lit;
}

// Its colour holds on each of the tricolour for HOLD_S, then wipes to the next over WIPE_S: a 45° edge, along the
// stripes, sweeping up from the bottom.
const BLOCK_CYCLE = {
	colors: [[0xf8, 0xbd, 0xaf], [0xeb, 0x89, 0x96], [0x4f, 0x79, 0x95]] as const,
	holdS: 6,
	wipeS: 0.3,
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
// The album cover the bars turn into (see PH6_ALBUM_FOCUS_PX). It is drawn, cover-fit, over the LEDs from the start of
// the recolouring to the box's end, so the letters pick it up on their way into the bars too. A video can stand in for
// the image later: it is re-sampled on every LED step while it shows.
const TITLE_MEDIA_URL = '/images/ph5/album.png';
const ALBUM_URL = 'https://open.spotify.com/album/3J8mi01ldw6yQef6XnNVEb';
const TITLE_MEDIA_COL = Math.max(0, Math.floor((Math.min(...TITLE_BARS.map((bar) => bar.x)) - TITLE_RECOLOR_LEAD - TITLE_BOX.x) / TITLE_PITCH_X));
const TITLE_MEDIA_COLS = Math.ceil((TITLE_BARS_END - TITLE_BOX.x) / TITLE_PITCH_X) - TITLE_MEDIA_COL;
const TITLE_MEDIA_ROWS = TITLE_LINES * TITLE_ROW_PITCH;
// A slight parallax: the cover is drawn ZOOM times the size it needs and slides across that spare, against the scroll,
// as the strip scrolls PARALLAX_PX either side of the album's stretch.
const TITLE_MEDIA_ZOOM = 1.3;
const TITLE_MEDIA_PARALLAX_PX = 900;
/** How long the bars take to swap between the liquid and the cover (s); each LED swaps at its own moment in it. */
const TITLE_MEDIA_SWAP_S = 0.4;
const TITLE_MEDIA_MIN_REVEAL_S = 0.2;
const TITLE_MEDIA_REVEAL_SPEED = 0.8;
const TITLE_MEDIA_FLICK_RAD_S = 2.4;
const TITLE_BLOBS: { x: number; y: number; r: number; ax: number; ay: number; wx: number; wy: number; p: number }[] = [
	{ x: 1943, y: 50, r: 70, ax: 60, ay: 40, wx: 0.21, wy: 0.33, p: 0 },
	{ x: 2133, y: 150, r: 85, ax: 110, ay: 45, wx: 0.17, wy: 0.27, p: 2.1 },
	{ x: 2323, y: 70, r: 65, ax: 60, ay: 50, wx: 0.29, wy: 0.19, p: 4.0 },
	{ x: 2053, y: 110, r: 60, ax: 90, ay: 55, wx: 0.24, wy: 0.31, p: 1.2 },
	{ x: 2500, y: 130, r: 75, ax: 70, ay: 50, wx: 0.19, wy: 0.26, p: 2.7 },
	{ x: 2800, y: 60, r: 70, ax: 80, ay: 45, wx: 0.23, wy: 0.17, p: 4.6 },
];
// The liquid is worked out for thousands of LEDs a repaint, so whatever depends only on a column or a row is kept in tables.
const LED_X = Float64Array.from({ length: TITLE_DOT_COLS }, (_, col) => TITLE_BOX.x + (col + 0.5) * TITLE_PITCH_X);
const LED_Y = Float64Array.from({ length: TITLE_DOT_ROWS }, (_, row) => TITLE_GRID_TOP + (row + 0.5) * TITLE_PITCH_Y);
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
// Like PH1's headline, scrolling also slides the rows right (LED columns per section px scrolled), each at its own rate
// so they drift apart a little, on top of their steady slide right.
const TITLE_ROW_SCROLL = [0.1, 0.14, 0.08, 0.12];
/** LED columns painted past the ones facing the camera, so scrolling a little needs no repaint. */
const TITLE_SPARE_COLS = 60;

// Sticky notes. Their contents are laid out for a 144.989px note; Figma now draws them 1.1× that.
const NOTE_SPEC_SCALE = 1.1;
export const PH6_NOTE_SIZE = 144.989 * NOTE_SPEC_SCALE;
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
export const PH6_NOTES: readonly NoteSpec[] = NOTES_AT_BASE_SIZE.map((note) => {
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
// angle it makes with the ribbon. At rest each sits slightly lifted, each by its own amount (in PH6_NOTES order);
// hovering lifts it a little more and scrolling lifts it further, on a lightly damped spring.
const NOTE_REST_CURLS = [4, 2, 6, 3, 5].map((deg) => THREE.MathUtils.degToRad(deg));
const NOTE_HOVER_CURL = THREE.MathUtils.degToRad(8);
const NOTE_WIND_CURL = THREE.MathUtils.degToRad(10);
const NOTE_WIND_SPEED = 1.2;
// Each note catches the scroll by its own amount (in PH6_NOTES order), so they don't lift in lockstep.
const NOTE_WIND_WEIGHTS = [1, 0.75, 1.2, 0.9, 1.1] as const;
const LIFT_OMEGA = 14;
const LIFT_ZETA = 0.65;
const LIFT_REST_RAD = 1e-3;
const HINGE_DEPTH = 0.006; // world units the notes float above the ribbon face
const NOTE_ASSET_URLS = [
	...new Set(PH6_NOTES.flatMap((note) => [note.stick.url, ...(note.images ?? []).map((image) => image.url)])),
];

// PH6's album panel (Figma 165:1436), after the bars: the favourite album this year, its artist, and its Spotify code.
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
export const PH6_ALBUM_FOCUS_PX = { from: 2450, to: ALBUM.x + 533 } as const;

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
 * Calls `visit` for every lit LED of the title, its rows slid `shift` and `scrollCols[n]` columns right: `bar` once
 * the row has become its bar, otherwise the copy of the line and the glyph column it shows, and how lit the left fade
 * leaves it. Approaching its bar, each character widens about its middle and its strokes get bolder until the letters
 * run together.
 */
function visitTitleLeds(
	bake: TitleBake,
	shift: number,
	scrollCols: readonly number[],
	visit: (col: number, row: number, n: number, bar: boolean, copy: number, glyphCol: number, fade: number) => void,
	/** Only these columns, from the first up to the last, and the block. */
	[colFrom, colTo]: readonly [number, number] = [0, TITLE_DOT_COLS],
) {
	const { glyphs, band, strokeDist, boldMax, fromMiddle } = bake;
	for (let row = 0; row < TITLE_DOT_ROWS; row++) {
		// The line whose capitals cover this row of LEDs, if any, and which of its glyph rows; other rows stay dark.
		const n = TITLE_ROW_DOT.findIndex((dotRow) => row - dotRow >= band.top && row - dotRow <= band.bottom);
		if (n < 0) continue;
		const line = TITLE_ROWS[n];
		const glyphRow = row - TITLE_ROW_DOT[n];
		const bar = TITLE_BARS[n];
		for (let col = Math.min(colFrom, TITLE_BLOCK_COL); col < TITLE_DOT_COLS; col++) {
			// The block is also drawn elsewhere on the ribbon, as PH7's.
			if (col >= colTo && col < TITLE_BLOCK_COL) col = TITLE_BLOCK_COL;
			const morph = TITLE_ROW_MORPH[n][col];
			if (morph >= 1) {
				const x = TITLE_BOX.x + (col + 0.5) * TITLE_PITCH_X;
				if (x < bar.x + bar.w || (x >= TITLE_BLOCK.x && x < TITLE_BLOCK.x + TITLE_BLOCK.w)) visit(col, row, n, true, 0, 0, 1);
				continue;
			}
			const fade = TITLE_FADE[col];
			if (fade === 0) continue;
			const along = col - line.dotCol - shift - scrollCols[n];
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
		// Both backside panels use the front's stripe pattern frozen at its starting phase.
		if (cx >= TITLE_BLOCK.x && !stripeLit(cx - TITLE_BLOCK.x, cy, 0)) return;
		path.moveTo(cx + r, cy);
		path.arc(cx, cy, r, 0, Math.PI * 2);
		if (cx >= TITLE_BLOCK.x) {
			const x = PH7_BLOCK_X + (cx - TITLE_BLOCK.x);
			const y = TITLE_BOX.y + (cy - TITLE_GRID_TOP) * PH7_BLOCK_SCALE_Y;
			path.moveTo(x + r, y);
			path.ellipse(x, y, r, r * PH7_BLOCK_SCALE_Y, 0, 0, Math.PI * 2);
		}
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

export class Ph6Overlay {
	/** The LED title/bars/block, album strip, and 3D sticky notes. */
	readonly group = new THREE.Group();
	private disposed = false;
	private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	private onScreen = false;
	/** The title column, on its own strip so its motion repaints only its own small texture. */
	private readonly title: { mesh: THREE.Mesh; leds: Uint8Array; texture: THREE.DataTexture };
	/** The album heading, names and Spotify code, on their own strip, and the cover mix they were last painted at. */
	private readonly albumTitle: { mesh: THREE.Mesh; canvas: HTMLCanvasElement; texture: THREE.CanvasTexture; dispose: () => void };
	private albumTitleMix = -1;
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
	private fastRevealUntil = 0;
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
	/** Seconds the bars' blobs have drifted for. */
	private titleTime = 0;
	/** How far (section px) either side of the front of the coil the ribbon faces outward toward the camera. */
	private facingReachPx = Infinity;
	/** One turn of the coil, in section px. */
	private turnPx = Infinity;
	/** The LED columns last painted; those round the back of the coil are left out. */
	private titlePaintedCols: readonly [number, number] = [0, TITLE_DOT_COLS];
	private blobs: { x: number; y: number; rr: number }[] = [];
	/** The liquid's per-column and per-row parts (see `stepLiquid`), and the drift time they are for. */
	private liquidAt = NaN;
	private readonly liquid = {
		rowWave: new Float64Array(TITLE_DOT_ROWS),
		colLift: new Float64Array(TITLE_DOT_COLS),
		colSin: new Float64Array(TITLE_DOT_COLS),
		colCos: new Float64Array(TITLE_DOT_COLS),
		rowSin: LED_Y.map((y) => Math.sin(y * 0.021)),
		rowCos: LED_Y.map((y) => Math.cos(y * 0.021)),
		dither: Float64Array.from(
			{ length: TITLE_DOT_COLS * TITLE_DOT_ROWS },
			(_, i) => (cellHash(i % TITLE_DOT_COLS, Math.floor(i / TITLE_DOT_COLS), 1) - 0.5) * TITLE_BLOB_DITHER,
		),
	};
	/** How far the title rows have slid right, in LED columns, within one period: whole columns, and the time toward the next. */
	private titleShift = 0;
	private titleClock = 0;
	private ph7BlockMaterial: THREE.ShaderMaterial | null = null;
	private readonly raycaster = new THREE.Raycaster();
	private readonly pointer = new THREE.Vector2();

	private readonly images = new Map<string, HTMLImageElement | null>();
	private readonly notes: StuckNote[] = [];
	private hoveredNote = -1;
	private wind = 0;
	private readonly mediaFill = [0, 0, 0];
	private mediaCanvas: HTMLCanvasElement | null = null;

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
		private readonly pickTarget: THREE.Object3D,
		private readonly requestRender: () => void,
	) {
		this.worldPerPx = faceHeight / RIBBON_HEIGHT_PX;
		this.halfA = radialThickness * 0.5;
		this.halfB = faceHeight * 0.5;
		this.forwardIsRight = sampler.sampleAtOutwardArc(PH5_SECTION_PX.left * this.worldPerPx).forwardIsRight;

		this.title = this.buildTitle(radialThickness, maskUniforms);
		this.albumTitle = buildRibbonCanvasStrip(
			sampler,
			PH5_SECTION_PX,
			this.forwardIsRight,
			ALBUM_TITLE_BOX,
			ALBUM_TITLE_SCALE,
			radialThickness,
			faceHeight,
			maskUniforms,
		);
		this.group.add(this.albumTitle.mesh);

		this.buildNotes();
		this.paintTitle();
		this.paintAlbumTitle();
		void Promise.all([
			Promise.all(NOTE_ASSET_URLS.map((url) => loadImage(url).then((image) => this.images.set(url, image)))),
			loadImage(TITLE_MEDIA_URL).then((image) => {
				this.titleMedia = image;
				this.sampleTitleMedia();
			}),
			loadLuminatorFont(),
			document.fonts.load(`500 14px "${FONT_FAMILY}"`).catch(() => []),
			document.fonts.load(`16px ${LUMINATOR('4X7')}`).catch(() => []),
			loadImage(ALBUM_CODE.url).then((image) => this.images.set(ALBUM_CODE.url, image)),
		]).then(() => {
			if (this.disposed) return;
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

	/**
	 * Tell the overlay how much of the strip faces the camera, in section px either side of the front of the coil, and
	 * how long one turn is: the turns above and below face the camera too.
	 */
	setFacingReach(px: number, turnPx: number) {
		this.facingReachPx = this.reducedMotion ? Infinity : px;
		this.turnPx = turnPx;
	}

	/** The LED columns that may face the camera now. Off screen the title rests, so all of it is painted once. */
	private facingCols(): [number, number] {
		if (this.facingReachPx === Infinity || !this.onScreen) return [0, TITLE_DOT_COLS];
		const scrolledTo = PH5_SECTION_PX.width / 2 + (this.forwardIsRight ? this.titleScrollPx : -this.titleScrollPx) - TITLE_BOX.x;
		// The front of whichever turn is nearest the title. It is too short to face the camera on two turns at once.
		const front = scrolledTo + Math.round((TITLE_BOX.w / 2 - scrolledTo) / this.turnPx) * this.turnPx;
		const col = (px: number) => THREE.MathUtils.clamp(Math.round(px / TITLE_PITCH_X), 0, TITLE_DOT_COLS);
		return [col(front - this.facingReachPx), col(front + this.facingReachPx)];
	}

	/** Tell the overlay how far the scroll is past the middle of the album's stretch (section px), for the parallax. */
	setAlbumScroll(px: number) {
		this.titleMediaScrollPx = px;
	}

	/** Links PH7's trailing diagonal-striped block to DVD3's live color uniforms. */
	setDvd3Source(source: Dvd3ColorSource) {
		const mat = this.ph7BlockMaterial;
		if (!mat) return;
		mat.uniforms.uDrift = source.uDrift;
		mat.uniforms.uPalette = source.uPalette;
	}

	/** Blends PH7's trailing diagonal stripes toward DVD3's live colors (0 = normal block, 1 = DVD3 colors). */
	setDvd3Mix(mix: number) {
		const mat = this.ph7BlockMaterial;
		if (mat) mat.uniforms.uDvd3Mix.value = THREE.MathUtils.clamp(mix, 0, 1);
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
			const blockMoved = this.advanceBlock(dt);
			// A flick can slow down well before the album reaches the camera.
			const now = performance.now();
			if (Math.abs(this.wind) >= TITLE_MEDIA_FLICK_RAD_S) this.fastRevealUntil = now + 500;
			const speed = Math.max(1, Math.abs(this.wind) / TITLE_MEDIA_REVEAL_SPEED);
			const revealSeconds = now < this.fastRevealUntil
				? TITLE_MEDIA_MIN_REVEAL_S
				: Math.max(TITLE_MEDIA_MIN_REVEAL_S, TITLE_MEDIA_SWAP_S / speed);
			const swap = this.titleMediaOn ? dt / revealSeconds : -dt / TITLE_MEDIA_SWAP_S;
			this.titleMediaMix = THREE.MathUtils.clamp(this.titleMediaMix + swap, 0, 1);
			const mixChanged = this.titleMediaMix !== this.albumTitleMix;
			if (mixChanged) {
				this.paintAlbumTitle();
				changed = true;
			}
			this.titleClock += dt * TITLE_DOT_COLS_PER_SEC;
			const scrolled = TITLE_ROW_SCROLL.some((rate, n) => Math.round(this.titleScrollPx * rate) !== this.titleScrollCols[n]);
			const [from, to] = this.facingCols();
			const uncovered = from < this.titlePaintedCols[0] || to > this.titlePaintedCols[1];
			if (this.titleClock >= 1 || scrolled || mixChanged || uncovered) {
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
		} else {
			// Out of sight, a cover still fading out goes at once, so none of it is left when the title next shows.
			const coverLeft = !this.titleMediaOn && this.titleMediaMix > 0;
			if (coverLeft) {
				this.titleMediaMix = 0;
				this.paintAlbumTitle();
			}
			if (coverLeft || this.titlePaintedCols[0] > 0 || this.titlePaintedCols[1] < TITLE_DOT_COLS) {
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
		const [hit] = this.raycaster.intersectObject(this.pickTarget);
		if (!hit?.uv) return null;
		const [occluder] = this.raycaster.intersectObjects(occluders, false);
		if (occluder && occluder.distance < hit.distance - 1e-4) return null;
		return { x: hit.uv.x * PH5_SECTION_PX.width, y: (1 - hit.uv.y) * RIBBON_HEIGHT_PX };
	}

	/** Whether the pointer is on the album cover: the bars, while they show it. */
	albumHovered(clientX: number, clientY: number, canvas: HTMLCanvasElement, camera: THREE.Camera, occluders: THREE.Object3D[]) {
		if (!this.titleMediaOn || !this.titleMediaPixels) return false;
		const point = this.pick(clientX, clientY, canvas, camera, occluders);
		if (!point || point.x >= TITLE_BARS_END || this.noteAt(point.x, point.y) !== -1) return false;
		const row = Math.floor((point.y - TITLE_GRID_TOP) / (TITLE_ROW_PITCH * TITLE_PITCH_Y));
		return row >= 0 && row < TITLE_BARS.length && point.x >= TITLE_BARS[row].x;
	}

	/** Opens the album on Spotify if its cover was clicked. */
	handleClick(...args: Parameters<Ph6Overlay['albumHovered']>) {
		if (!this.albumHovered(...args)) return false;
		window.open(ALBUM_URL, '_blank', 'noopener,noreferrer');
		return true;
	}

	/** Lifts the sticky note under the pointer, if any. */
	hover(clientX: number, clientY: number, canvas: HTMLCanvasElement, camera: THREE.Camera, occluders: THREE.Object3D[]) {
		const point = this.pick(clientX, clientY, canvas, camera, occluders);
		this.hoveredNote = point ? this.noteAt(point.x, point.y) : -1;
	}

	/** Keep the grab cursor without changing the colour cycle on hover. */
	blockHovered(clientX: number, clientY: number, canvas: HTMLCanvasElement, camera: THREE.Camera, occluders: THREE.Object3D[]) {
		return !this.reducedMotion && this.onBlock(clientX, clientY, canvas, camera, occluders);
	}

	clearHover() {
		this.hoveredNote = -1;
	}

	/** Which sticky note a point of the section lies on, or -1. */
	private noteAt(x: number, y: number) {
		return PH6_NOTES.findIndex((note) => {
			const theta = THREE.MathUtils.degToRad(note.angle);
			const dx = x - note.x;
			const dy = y - note.y;
			const u = dx * Math.cos(theta) + dy * Math.sin(theta);
			const v = -dx * Math.sin(theta) + dy * Math.cos(theta);
			return Math.abs(u) <= PH6_NOTE_SIZE / 2 && Math.abs(v) <= PH6_NOTE_SIZE / 2;
		});
	}

	/**
	 * The album heading, plus the album and artist names as dots, each blended from its own colour toward the cover's
	 * blue as far as the swap has got, and the Spotify code likewise from slate, as dots on the same grid.
	 */
	private paintAlbumTitle() {
		const { canvas, texture } = this.albumTitle;
		const ctx = canvas.getContext('2d')!;
		const mix = this.titleMediaMix;
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.clearRect(0, 0, canvas.width, canvas.height);
		ctx.setTransform(ALBUM_TITLE_SCALE, 0, 0, ALBUM_TITLE_SCALE, -ALBUM_TITLE_BOX.x * ALBUM_TITLE_SCALE, 0);
		drawTextBlock(ctx, ALBUM_HEADING);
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
		const makeFragmentShader = (recolorForDvd3: boolean) => /* glsl */ `
				uniform sampler2D uLeds;${
					recolorForDvd3
						? `
				uniform float uDvd3Mix;
				uniform float uDrift;
				uniform vec3 uPalette[3];`
						: ''
				}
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
					vec3 rgb = led.rgb;${
						recolorForDvd3
							? `
					if (uDvd3Mix > 0.001) {
						// Smooth continuous flat color gliding through DVD3's palette with uDrift (no burst/chevron jumps).
						float u = fract(-4.0 * uDrift / 6.0) * 0.8;
						float pink = smoothstep(0.0, 0.25, u) * (1.0 - smoothstep(0.25, 0.55, u));
						float peach = smoothstep(0.25, 0.55, u) * (1.0 - smoothstep(0.55, 0.8, u));
						vec3 weights = vec3(pink, peach, 1.0 - pink - peach);
						vec3 flatCol = mat3(uPalette[0], uPalette[1], uPalette[2]) * weights;
						flatCol = clamp(flatCol * 1.25 + 0.08, 0.0, 1.0);
						rgb = mix(rgb, flatCol, uDvd3Mix);
					}`
							: ''
					}
					gl_FragColor = vec4(rgb, dot * led.a);
				}
			`;
		const material = new THREE.ShaderMaterial({
			vertexShader: /* glsl */ `
				varying vec2 vUv;
				void main() {
					vUv = uv;
					gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
				}
			`,
			fragmentShader: makeFragmentShader(false),
			uniforms: { uLeds: { value: texture }, ...maskUniforms },
			transparent: true,
			depthWrite: false,
		});
		this.materials.push(material);
		this.geometries.push(geometry);
		this.textures.push(texture);
		const mesh = new THREE.Mesh(geometry, material);
		this.group.add(mesh);

		// Sample the title texture's last 101px so both blocks share one animation and drag state,
		// with a dedicated shader that can blend PH7's trailing stripes into DVD3's live colors.
		const blockLeft = left + (this.forwardIsRight ? PH7_BLOCK_X : width - PH7_BLOCK_X - TITLE_BLOCK.w);
		const block = buildRibbonStripGeometry(this.sampler, blockLeft, TITLE_BLOCK.w, radialThickness, this.faceHeight);
		const uv = block.getAttribute('uv');
		for (let i = 0; i < uv.count; i++) {
			uv.setX(i, (TITLE_BLOCK.x - TITLE_BOX.x + uv.getX(i) * TITLE_BLOCK.w) / TITLE_BOX.w);
			uv.setY(i, 0.5 + (uv.getY(i) - 0.5) / PH7_BLOCK_SCALE_Y);
		}
		const ph7BlockMaterial = new THREE.ShaderMaterial({
			vertexShader: material.vertexShader,
			fragmentShader: makeFragmentShader(true),
			uniforms: {
				uLeds: { value: texture },
				uDvd3Mix: { value: 0 },
				uDrift: { value: 0 },
				uPalette: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] },
				...maskUniforms,
			},
			transparent: true,
			depthWrite: false,
		});
		this.ph7BlockMaterial = ph7BlockMaterial;
		this.materials.push(ph7BlockMaterial);
		this.geometries.push(block);
		this.group.add(new THREE.Mesh(block, ph7BlockMaterial));
		return { mesh, leds, texture };
	}

	/**
	 * The title rows at their current offset, as a dot matrix: each LED lit in its copy's colour wherever the baked
	 * glyphs cover its cell, and dark elsewhere. Writes `leds` for the title's shader to draw.
	 */
	private paintTitle() {
		const { leds, texture } = this.title;
		leds.fill(0);
		const [from, to] = this.facingCols();
		this.titlePaintedCols = [Math.max(0, from - TITLE_SPARE_COLS), Math.min(TITLE_DOT_COLS, to + TITLE_SPARE_COLS)];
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
			}, this.titlePaintedCols);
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

	/**
	 * The block's colour at an LED, or null where a stripe leaves it off: its tricolour (mid-wipe, the next one below
	 * the wipe's edge), or, as far as the swap to the cover has reached this LED, the album names' blue.
	 */
	private blockFill(col: number, row: number): readonly number[] | null {
		const x = TITLE_BOX.x + (col + 0.5) * TITLE_PITCH_X - TITLE_BLOCK.x;
		const y = TITLE_GRID_TOP + (row + 0.5) * TITLE_PITCH_Y;
		if (!stripeLit(x, y, this.blockPhase)) return null;
		if (this.titleMediaMix > cellHash(col, row, 5)) return ALBUM_BLUE;
		const { colors } = BLOCK_CYCLE;
		const { holdS, wipeS } = BLOCK_CYCLE;
		const wipe = (this.blockClock - holdS) / wipeS;
		const height = TITLE_LINES * TITLE_ROW_PITCH * TITLE_PITCH_Y;
		const next = wipe > 0 && x + (y - TITLE_GRID_TOP) > (1 - wipe) * (TITLE_BLOCK.w + height);
		return colors[(this.blockColor + (next ? 1 : 0)) % colors.length];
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
		const { holdS, wipeS } = BLOCK_CYCLE;
		if (this.blockClock >= holdS + wipeS) {
			this.blockClock = 0;
			this.blockColor = (this.blockColor + 1) % BLOCK_CYCLE.colors.length;
		}
		// Repaint once the stripes have moved a fair part of an LED, or while wiping.
		const wiping = this.blockClock > holdS;
		if (!wiping && Math.abs(this.blockPhase - this.blockPaintedPhase) < TITLE_PITCH_X / 3) return false;
		this.blockPaintedPhase = this.blockPhase;
		return true;
	}

	/** Whether a point of the screen is on the block (and not behind anything). */
	private onBlock(clientX: number, clientY: number, canvas: HTMLCanvasElement, camera: THREE.Camera, occluders: THREE.Object3D[]) {
		const point = this.pick(clientX, clientY, canvas, camera, occluders);
		if (!point) return false;
		const isPh7 = point.x >= PH7_BLOCK_X;
		const left = isPh7 ? PH7_BLOCK_X : TITLE_BLOCK.x;
		const top = isPh7 ? TITLE_BOX.y : TITLE_GRID_TOP;
		return point.x >= left && point.x < left + TITLE_BLOCK.w && point.y >= top && point.y < RIBBON_HEIGHT_PX - top;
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

	/** Everything about the liquid that is shared between LEDs, worked out once per repaint. */
	private stepLiquid() {
		const t = this.titleTime;
		this.liquidAt = t;
		this.blobs = TITLE_BLOBS.map((blob) => ({
			x: blob.x + blob.ax * Math.sin(t * blob.wx + blob.p),
			y: blob.y + blob.ay * Math.sin(t * blob.wy + blob.p * 1.7),
			rr: blob.r * blob.r,
		}));
		const { rowWave, colLift, colSin, colCos } = this.liquid;
		for (let row = 0; row < TITLE_DOT_ROWS; row++) rowWave[row] = 14 * Math.sin(LED_Y[row] * 0.07 + t * 1.3);
		for (let col = 0; col < TITLE_DOT_COLS; col++) {
			colLift[col] = 10 * Math.sin(LED_X[col] * 0.035 - t * 1.1);
			colSin[col] = 9 * Math.sin(LED_X[col] * 0.021 - t * 0.8);
			colCos[col] = 9 * Math.cos(LED_X[col] * 0.021 - t * 0.8);
		}
	}

	/** Which of peach (0), pink (1) or blue (2) the bars' liquid shows at an LED right now. */
	private blobColor(col: number, row: number): 0 | 1 | 2 {
		const t = this.titleTime;
		if (this.liquidAt !== t) this.stepLiquid();
		const { rowWave, colLift, colSin, colCos, rowSin, rowCos, dither } = this.liquid;
		// Ripple the plane so the bands wobble like liquid rather than holding round: 9 sin((x + y) 0.021 - 0.8t), split
		// into its column and row parts, plus the row's own wave.
		const x = LED_X[col] + rowWave[row] + colSin[col] * rowCos[row] + colCos[col] * rowSin[row];
		const y = LED_Y[row] + colLift[col];
		let field = 0.25 * Math.sin(x * 0.025 - t * 0.9);
		for (const { x: blobX, y: blobY, rr } of this.blobs) {
			const dx = x - blobX;
			const dy = y - blobY;
			field += rr / (dx * dx + dy * dy + rr);
		}
		const level = Math.floor(field * TITLE_BLOB_BANDS - t * TITLE_BLOB_FLOW + dither[row * TITLE_DOT_COLS + col]);
		return (((level % 3) + 3) % 3) as 0 | 1 | 2;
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
		const size = PH6_NOTE_SIZE;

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

		for (const [i, spec] of PH6_NOTES.entries()) {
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
		const size = PH6_NOTE_SIZE;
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
		const size = PH6_NOTE_SIZE;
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
		this.albumTitle.dispose();
		for (const geometry of this.geometries) geometry.dispose();
		for (const material of this.materials) material.dispose();
		for (const texture of this.textures) texture.dispose();
	}
}
