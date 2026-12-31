import { SHOW_ALL_PROJECTS } from '../../lib/flags';
import { DVD2_BACKSIDE_SWATCHES, DVD2_GRID, DVD2_SECTION_PX, DVD2_SWATCH_X } from '../sections/dvd2-flipdots';
import { HEADLINE_PANEL_PX } from '../sections/headline-dotmatrix';
import type { DotsMark } from './intro-dots-core';
import { PH3_PAPERS_WIDTH_PX, PH3_SECTION_PX } from '../sections/ph3-cards';
import { COLUMN_GAP, PH4_LEADING_GAP, PH4_SECTION_PX } from '../sections/ph4-bento';
import { PH4_FOOTER_PX } from '../sections/ph4-footer';
import { PH5_INTRO_WIDTH_PX, PH5_PHOTO, PH5_SECTION_PX, PH8_FRAME } from '../sections/ph5';
import { PH6_ALBUM_FOCUS_PX, PH6_LEFT_PX } from '../sections/ph6';
import { PH7_FRAME } from '../sections/ph7';
import { PJ1_LEFT_PX, PJ1_WIDTH_PX } from '../sections/pj1-horizons';
import { PH2_SECTION_PX, RIBBON_HEIGHT_PX } from '../ribbon-content';
import { DVD1_WINDOW_PX } from '../sections/stripe-divider';
import type { WordmarkShape } from '../sections/wordmark-wave';
import { SECTION_HEADER_PX } from '../sections/work-header';

/** The gap the backside's cards keep from the ribbon's edges, and the height that leaves them. */
const INSET = 8;
const CARD_H = RIBBON_HEIGHT_PX - 2 * INSET;

/**
 * The ribbon's sections as simple line art for the intro's wireframe, after the site's backside (backside-overlay.ts) but
 * not mirrored: cards are boxes that scale up, dither in or, for the projects, are drawn out as the fade passes them. DVD1's panels
 * flip in, dot matrices fade in and stripes are drawn out.
 * The first section is the front's own banner and wordmark, as the site opens on them. `endPx` is the ribbon's length;
 * `backInk` gives the backside's artwork in a part of the ribbon, as solid bars.
 */
export function introMarks(
	endPx: number,
	{ card, letters }: WordmarkShape,
	backInk: (x: number, y: number, w: number, h: number) => number[],
): DotsMark[] {
	const marks: DotsMark[] = [];
	const box = (x: number, y: number, w: number, h: number, enter: 'scale' | 'flip' | 'dither' = 'scale', wait = 0, from = 0) =>
		marks.push({ kind: 'box', enter, wait, from, x, y, w, h });
	const dot = (x: number, y: number, r: number) => marks.push({ kind: 'dot', x, y, r });
	const line = (x0: number, y0: number, x1: number, y1: number) => marks.push({ kind: 'line', x0, y0, x1, y1 });
	/** A card with the logo on its back. */
	const backCard = (x: number, w: number, enter: 'sweep' | 'dither') => {
		const border = 8;
		const bars = backInk(x + border, INSET + border, w - 2 * border, CARD_H - 2 * border);
		marks.push({ kind: 'box', enter, x, y: INSET, w, h: CARD_H });
		marks.push({ kind: 'solid', enter, w, face: 'inner', x: x + w / 2, y: INSET + CARD_H / 2, bars });
	};
	const dots = (left: number, width: number, pitch: number, r: number, rows: number) => {
		const cols = Math.floor(width / pitch);
		for (let col = 0; col < cols; col++) {
			for (let row = 0; row < rows; row++) {
				dot(left + (col + 0.5) * (width / cols), RIBBON_HEIGHT_PX / 2 + (row - (rows - 1) / 2) * pitch, r);
			}
		}
	};

	// PH1: the wordmark. Opening, its banner is the whole section, so the ribbon's own edges outline it; once shrunk, it has
	// its card and the headline's LEDs beside it.
	marks.push({ kind: 'word', x: (letters[0].x + letters[letters.length - 1].x) / 2, y: RIBBON_HEIGHT_PX / 2, letters });
	if (card.x + card.w < HEADLINE_PANEL_PX.left) {
		box(card.x, card.y, card.w, card.h);
		dots(HEADLINE_PANEL_PX.left, HEADLINE_PANEL_PX.width, 30, 5, 6);
	}

	// PH2: the chevrons, pointing right.
	const chevrons = 13;
	const chevronPitch = (PH2_SECTION_PX.right - PH2_SECTION_PX.left) / chevrons;
	for (let i = 0; i < chevrons; i++) {
		for (let row = 0; row < 7; row++) {
			dot(PH2_SECTION_PX.left + (i + 0.25) * chevronPitch + (3 - Math.abs(row - 3)) * 21.7, RIBBON_HEIGHT_PX / 2 + (row - 3) * 25, 7);
		}
	}

	// PJ1 to PJ4, with their logos on the back, drawn out one after another as the fade passes them.
	for (let i = 0; i < 4; i++) backCard(PJ1_LEFT_PX + i * PJ1_WIDTH_PX + INSET, PJ1_WIDTH_PX - 2 * INSET, 'sweep');

	// PH4's five columns, one by one up the ribbon, dithering in, the first as soon as the ribbon is there.
	// HIDE-ALL-PROJECTS: to revert, always 5.
	const columns = SHOW_ALL_PROJECTS ? 5 : 0;
	const columnStepMs = 25;
	const columnsLeadMs = 100;
	const columnPitch = (PH4_SECTION_PX.width - 2 * PH4_LEADING_GAP + COLUMN_GAP) / columns;
	for (let i = 0; i < columns; i++) {
		const wait = (columns - 1 - i) * columnStepMs - columnsLeadMs;
		box(PH4_SECTION_PX.left + PH4_LEADING_GAP + i * columnPitch, INSET, columnPitch - COLUMN_GAP, CARD_H, 'dither', wait);
	}

	// DVD1's panels, cascading up the ribbon from a quarter open. The ones before the first in view are done by the time it starts.
	const panelStepMs = 13;
	const panelsLeadMs = 60;
	const firstPanelInView = 12;
	const { count, minX, minY, maxY, pitchPx, widthPx } = DVD1_WINDOW_PX;
	for (let i = 0; i < count; i++) {
		const wait = (firstPanelInView - i) * panelStepMs - panelsLeadMs;
		box(minX + i * pitchPx, minY, widthPx, maxY - minY, 'flip', wait, 0.25);
	}

	// PH3: the two cards, then the back of the papers.
	backCard(PH3_SECTION_PX.left + INSET, 656, 'dither');
	backCard(PH3_SECTION_PX.left + 684, 656, 'dither');
	hazardStripes(PH3_SECTION_PX.right - PH3_PAPERS_WIDTH_PX, marks);

	// DVD2: its swatches and dots.
	for (const { y, h } of DVD2_BACKSIDE_SWATCHES) box(DVD2_SECTION_PX.left + DVD2_SWATCH_X, y, 50, h);
	for (let col = 0; col < DVD2_GRID.cols; col++) {
		for (let row = 0; row < DVD2_GRID.rows; row++) {
			dot(DVD2_SECTION_PX.left + DVD2_GRID.x + col * DVD2_GRID.pitch, DVD2_GRID.y + row * DVD2_GRID.pitch, 6);
		}
	}

	// PH5: the photo and the bio's lines.
	const ph5 = PH5_SECTION_PX.left;
	box(ph5 + PH5_PHOTO.x, PH5_PHOTO.y, PH5_PHOTO.size, PH5_PHOTO.size);
	for (let i = 0; i < 5; i++) line(ph5 + 224, 30 + i * 35, ph5 + (i === 4 ? 560 : 790), 30 + i * 35);

	// PH6: the title's LEDs, the bars they run into, and the album.
	const barsLeft = ph5 + PH6_LEFT_PX + 1095;
	const albumLeft = ph5 + PH6_ALBUM_FOCUS_PX.to - 533;
	dots(ph5 + PH6_LEFT_PX, 1095, 30, 5, 6);
	for (let row = 0; row < 6; row++) line(barsLeft, 25 + row * 30, albumLeft - 20, 25 + row * 30);
	box(albumLeft, INSET, 533, CARD_H);

	// PH7's photo slots and PH8.
	for (let i = 0; i < 6; i++) box(ph5 + PH7_FRAME.x + i * 144, PH7_FRAME.y + 32, 136, 136, 'flip');
	box(ph5 + PH8_FRAME.x + INSET, INSET, PH8_FRAME.width - 2 * INSET, CARD_H);

	// The raised section headers and PH4's footer.
	const header = (label: string, left: number, right: number) => {
		marks.push({ kind: 'strip', x0: left, x1: right, y: 0, to: -SECTION_HEADER_PX.extraTop });
		ledText(`${label} •`, left, right, -SECTION_HEADER_PX.extraTop / 2, 50, marks);
	};
	header('WORK', PH3_SECTION_PX.left, PH3_SECTION_PX.right);
	header('PROJECTS', PJ1_LEFT_PX, PH4_SECTION_PX.left + PH4_SECTION_PX.width);
	header('ABOUT', ph5, ph5 + PH5_INTRO_WIDTH_PX);
	// HIDE-ALL-PROJECTS: to revert, always draw the footer.
	if (SHOW_ALL_PROJECTS) {
		const footerRight = PH4_FOOTER_PX.left + PH4_FOOTER_PX.width;
		marks.push({ kind: 'strip', x0: PH4_FOOTER_PX.left, x1: footerRight, y: RIBBON_HEIGHT_PX, to: RIBBON_HEIGHT_PX + PH4_FOOTER_PX.extraBottom });
		ledText('VIEW ALL PROJECTS ↗', PH4_FOOTER_PX.left, footerRight, RIBBON_HEIGHT_PX + PH4_FOOTER_PX.extraBottom / 2, 40, marks);
	}

	// DVD3's stripes.
	const dvd3 = ph5 + PH5_SECTION_PX.width;
	for (let row = 0; row < 6; row++) line(dvd3 + INSET, 25 + row * 30, endPx - INSET, 25 + row * 30);
	return marks;
}

/**
 * The back of PH3's papers, as backside-overlay.ts paints it but in ribbon px, which run the other way: hazard stripes,
 * coming in one by one, with a tag across them.
 */
function hazardStripes(left: number, marks: DotsMark[]) {
	const panel = { x: PH3_PAPERS_WIDTH_PX - 418, y: 8, w: 410, h: 184 };
	const stripe = { period: 96, width: 34, lean: 0.7, offset: 18 };
	// Larger than the real tag, and with a bar for its "TEMPORARY?", so it reads at the intro's dots.
	const tag = { x: PH3_PAPERS_WIDTH_PX - 325, y: 62, w: 224, h: 76, bar: { inset: 26, y: 88, h: 24 } };
	const slice = 4;
	const middle = panel.y + panel.h / 2;
	const right = panel.x + panel.w;
	/** From one stripe to the next. */
	const stepMs = 40;
	let wait = 0;
	for (let topRight = right - stripe.offset; topRight > panel.x - stripe.lean * panel.h; topRight -= stripe.period) {
		const bars: number[] = [];
		for (let y = panel.y; y < panel.y + panel.h; y += slice) {
			const to = topRight + stripe.lean * (y - panel.y);
			const add = (from: number, until: number) => {
				if (until > from) bars.push(left + from, y, left + until, y + slice);
			};
			const from = Math.max(panel.x, to - stripe.width);
			const until = Math.min(right, to);
			if (y + slice > tag.y && y < tag.y + tag.h) {
				add(from, Math.min(until, tag.x));
				add(Math.max(from, tag.x + tag.w), until);
			} else add(from, until);
		}
		if (!bars.length) continue;
		const x = Math.min(right, Math.max(panel.x, topRight - stripe.width / 2 + (stripe.lean * panel.h) / 2));
		marks.push({ kind: 'solid', enter: 'draw', wait, x: left + x, y: middle, bars });
		wait += stepMs;
	}
	marks.push({
		kind: 'solid', enter: 'open', wait, x: left + tag.x + tag.w / 2, y: middle,
		bars: [left + tag.x + tag.bar.inset, tag.bar.y, left + tag.x + tag.w - tag.bar.inset, tag.bar.y + tag.bar.h],
	});
}

/** A line of the headers' LED text repeated along a strip, centred on `y`, each letter opening out as its part of the strip has risen. */
function ledText(text: string, left: number, right: number, y: number, size: number, marks: DotsMark[]) {
	const step = 3;
	const canvas = document.createElement('canvas');
	const font = `${size / step}px "Luminator 8X16", monospace`;
	const ctx = canvas.getContext('2d', { willReadFrequently: true });
	if (!ctx) return;
	ctx.font = font;
	const gap = size / step / 3;
	const letters = [...text].map((letter) => ({ letter, w: Math.ceil(ctx.measureText(letter).width) }));
	const period = (letters.reduce((sum, { w }) => sum + w, 0) + gap) * step;
	canvas.height = Math.ceil((size * 1.2) / step);
	let offset = 0;
	for (const { letter, w } of letters) {
		canvas.width = w;
		ctx.font = font;
		ctx.textBaseline = 'middle';
		ctx.fillText(letter, 0, canvas.height / 2);
		const { data } = ctx.getImageData(0, 0, w, canvas.height);
		const bars: number[] = [];
		for (let col = 0; col < w; col++) {
			for (let row = 0, from = -1; row <= canvas.height; row++) {
				if (row < canvas.height && data[(row * w + col) * 4 + 3] > 110) {
					if (from < 0) from = row;
				} else if (from >= 0) {
					bars.push(col * step, (from - canvas.height / 2) * step, (col + 1) * step, (row - canvas.height / 2) * step);
					from = -1;
				}
			}
		}
		if (bars.length) {
			for (let x = left + 12 + offset; x + w * step < right; x += period) {
				marks.push({
					kind: 'solid', enter: 'open', face: 'outer', wait: -150, x: x + (w * step) / 2, y,
					bars: bars.map((v, i) => v + (i % 2 ? y : x)),
				});
			}
		}
		offset += w * step;
	}
}
