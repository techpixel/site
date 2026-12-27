import * as THREE from 'three';
import { type ProjectMaskUniforms } from './horizons-mask';
import {
	buildRibbonCanvasStrip,
	drawTextBlock,
	FONT_FAMILY,
	line,
	loadImage,
	PH5_SECTION_PX,
	type TextBlock,
} from './ph5';
import { PH6_LEFT_PX, PH6_WIDTH_PX } from './ph6';
import { RIBBON_HEIGHT_PX, type OutwardSurfaceSampler } from './ribbon-content';

// PH7 (Figma 165:1368, 1021px wide, including the trailing stripes drawn by ph6.ts): "Random Photos of Friends" over a row of six photo slots, right after PH6 (the
// favourite things and the album) on the same strip. It's a carousel of three sets of six photos, one set per word.
// Every PERIOD_S the row sweeps up in a continuous left-to-right wave: each tile rises out of the top of the frame,
// over the heading, as the next set's tile rises into its slot from below the frame. The heading fades to black as the
// wave starts and fades back in with the next word ("Friends" -> "Food" -> "Cities") as the tiles over it clear.
// When PH7 first scrolls into view, the initial six tiles slide up from below the frame in the same left-to-right wave
// before the PERIOD_S carousel begins. Seen on another coil turn, the first set just rests in place (no entrance, no
// carousel). It all sits on its own strip, repainted only while it moves.
export const PH7_LEFT_PX = PH6_LEFT_PX + PH6_WIDTH_PX;
/** Figma's content frame (166:1469), which clips the tiles: 24px in from the sides, 16px from the top and bottom. */
export const PH7_FRAME = { x: PH7_LEFT_PX + 24, y: 16, w: 856, h: 168 } as const;
const PH7_HEADING_TEXT = 'Random Photos of';
const PH7_WORDS = ['Friends', 'Food', 'Cities'] as const;
/** The heading, with an optional word one space after "of". */
const ph7Heading = (word?: string): TextBlock => ({
	x: PH7_FRAME.x,
	top: PH7_FRAME.y,
	width: 400,
	color: '#fff',
	paras: [line(20, word ? `${PH7_HEADING_TEXT} ${word}` : PH7_HEADING_TEXT)],
});
// The slots hang 32px under the heading's top and fill the frame's width, 8px apart.
const PH7_SLOTS = { x: PH7_FRAME.x, y: PH7_FRAME.y + 32, size: 136, pitch: 144, count: 6, radius: 9.739 } as const;
/** Each word's six photos (null until it's in: the slot shows that set's placeholder grey instead). */
const PH7_PHOTOS: readonly (readonly (string | null)[])[] = PH7_WORDS.map(() => Array<string | null>(PH7_SLOTS.count).fill(null));
const PH7_PLACEHOLDERS = ['#d9d9d9', '#b8b8b8', '#979797'] as const;
const PH7_PHOTO_URLS = PH7_PHOTOS.flat().filter((url): url is string => url !== null);
const PH7_CAROUSEL = {
	periodS: 5,
	/** One tile's rise (eased in and out), and the tight delay from one tile to the next so all six move together as
	 * one continuous left-to-right wave rather than one by one. */
	moveS: 0.85,
	staggerS: 0.065,
	/** How far a tile rises: the frame's height, so the leaving tile clears the top and the arriving one starts below. */
	travelPx: PH7_FRAME.h,
	/** The heading fades to black as the wave begins (finishing before the first tile reaches it), and fades back in
	 * with the next word only once the leaving tiles have cleared it, so the two never overlap. */
	fadeOutS: 0.18,
	fadeInS: 0.28,
	/** Fraction of a tile's rise time after which its bottom edge is above the heading's letters (eased, it has then
	 * risen ~165 of the 168px, leaving only a ~3px sliver at the top of the frame). */
	fadeInClearFrac: 0.75,
} as const;
/** From the start of the wave to the last tile settling. */
const PH7_MOVE_TOTAL_S = PH7_CAROUSEL.moveS + (PH7_SLOTS.count - 1) * PH7_CAROUSEL.staggerS;
const PH7_ENTRANCE = {
	moveS: 0.75,
	staggerS: PH7_CAROUSEL.staggerS,
	/** Resting slot top to the frame's bottom edge (`PH7_FRAME.y + PH7_FRAME.h`), so tiles start flush below the clip. */
	travelPx: PH7_SLOTS.size,
} as const;
const PH7_ENTRANCE_TOTAL_S = PH7_ENTRANCE.moveS + (PH7_SLOTS.count - 1) * PH7_ENTRANCE.staggerS;
const PH7_FONT = `500 20px "${FONT_FAMILY}", -apple-system, BlinkMacSystemFont, sans-serif`;
const PH7_STRIP_SCALE = 2;
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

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

// PH7's backside (Figma 205:153): "Random Photos of" in black followed by a #999 block where the cycling word sits,
// and the six slots outlined in 4px black, on white.
const PH7_BACK_WORD_BAR = { gap: 6, width: 100, height: 24, color: '#999999' } as const;
const PH7_BACK_BORDER = 4;
/** Paints PH7's backside, in section px and unmirrored, over a white ground. */
export function paintPh7Backside(ctx: CanvasRenderingContext2D) {
	drawTextBlock(ctx, ph7Heading(), '#000000');
	ctx.font = PH7_FONT;
	const barX = PH7_FRAME.x + ctx.measureText(PH7_HEADING_TEXT).width + PH7_BACK_WORD_BAR.gap;
	ctx.fillStyle = PH7_BACK_WORD_BAR.color;
	ctx.fillRect(barX, PH7_FRAME.y, PH7_BACK_WORD_BAR.width, PH7_BACK_WORD_BAR.height);
	const { x, y, size, pitch, count, radius } = PH7_SLOTS;
	const inset = PH7_BACK_BORDER / 2;
	ctx.strokeStyle = '#000000';
	ctx.lineWidth = PH7_BACK_BORDER;
	ctx.beginPath();
	for (let i = 0; i < count; i++) ctx.roundRect(x + i * pitch + inset, y + inset, size - PH7_BACK_BORDER, size - PH7_BACK_BORDER, radius - inset);
	ctx.stroke();
}

export class Ph7Overlay {
	readonly group = new THREE.Group();
	private readonly strip: { mesh: THREE.Mesh; canvas: HTMLCanvasElement; texture: THREE.CanvasTexture; dispose: () => void };
	private readonly images = new Map<string, HTMLImageElement | null>();
	private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	private disposed = false;
	private onScreen = false;
	private ready = false;
	private phase: 'armed' | 'resting' | 'entering' | 'carousel' = this.reducedMotion ? 'carousel' : 'armed';
	private setIndex = 0;
	private clock = 0;

	constructor(
		sampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
		maskUniforms: ProjectMaskUniforms,
		private readonly requestRender: () => void,
	) {
		const forwardIsRight = sampler.sampleAtOutwardArc(PH5_SECTION_PX.left * (faceHeight / RIBBON_HEIGHT_PX)).forwardIsRight;
		this.strip = buildRibbonCanvasStrip(
			sampler,
			PH5_SECTION_PX,
			forwardIsRight,
			PH7_FRAME,
			PH7_STRIP_SCALE,
			radialThickness,
			faceHeight,
			maskUniforms,
		);
		this.group.add(this.strip.mesh);

		void Promise.all([
			document.fonts.load(`500 14px "${FONT_FAMILY}"`).catch(() => []),
			...PH7_PHOTO_URLS.map((url) => loadImage(url).then((image) => this.images.set(url, image))),
		]).then(() => {
			if (this.disposed) return;
			this.ready = true;
			this.paint();
			this.requestRender();
		});
	}

	get mesh() {
		return this.strip.mesh;
	}

	get isAnimating() {
		return this.onScreen && !this.reducedMotion && (this.phase === 'entering' || this.phase === 'carousel');
	}

	setOnScreen(onScreen: boolean) {
		this.onScreen = onScreen;
	}

	/** Triggers the scroll-in slide-up wave for the initial set of tiles before the carousel timer begins. */
	reveal() {
		if (this.reducedMotion || this.phase !== 'armed') return;
		this.phase = 'entering';
		this.clock = 0;
		this.setIndex = 0;
		this.requestRender();
	}

	/** Shows the first set still in its slots, for PH7 seen on a coil turn above or below the one in front. */
	rest() {
		if (this.reducedMotion || this.phase === 'resting') return;
		this.phase = 'resting';
		this.clock = 0;
		this.setIndex = 0;
		if (this.ready) this.paint();
	}

	/** Parks the tiles back below the frame once PH7 has scrolled completely out of view. */
	rearm() {
		if (this.reducedMotion || this.phase === 'armed') return;
		this.phase = 'armed';
		this.clock = 0;
		this.setIndex = 0;
		if (this.ready) this.paint();
	}

	/** One frame of the entrance wave or carousel: true when it needs repainting. */
	update(dt: number): boolean {
		if (!this.onScreen || this.reducedMotion || !this.ready || this.phase === 'armed' || this.phase === 'resting') return false;
		if (this.phase === 'entering') {
			this.clock += dt;
			if (this.clock >= PH7_ENTRANCE_TOTAL_S) {
				this.phase = 'carousel';
				this.clock = 0;
			}
			this.paint();
			return true;
		}
		this.clock += dt;
		const hold = PH7_CAROUSEL.periodS - PH7_MOVE_TOTAL_S;
		if (this.clock < hold) return false;
		if (this.clock >= PH7_CAROUSEL.periodS) {
			this.setIndex = (this.setIndex + 1) % PH7_WORDS.length;
			this.clock = 0;
		}
		this.paint();
		return true;
	}

	/**
	 * PH7's frame: the heading, then the tiles over it, clipped to the frame. Before scrolling into view, tiles sit below
	 * the clip; on reveal they sweep up left-to-right into place; thereafter each carousel wave lifts the current set out
	 * of the top as the next rises from below while the heading fades to the next word.
	 */
	private paint() {
		const { canvas, texture } = this.strip;
		const ctx = canvas.getContext('2d')!;
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.clearRect(0, 0, canvas.width, canvas.height);
		if (!this.ready) return;
		ctx.setTransform(PH7_STRIP_SCALE, 0, 0, PH7_STRIP_SCALE, -PH7_FRAME.x * PH7_STRIP_SCALE, 0);
		if (this.phase === 'armed') {
			drawTextBlock(ctx, ph7Heading(PH7_WORDS[0]));
			texture.needsUpdate = true;
			return;
		}
		if (this.phase === 'entering') {
			drawTextBlock(ctx, ph7Heading(PH7_WORDS[0]));
			ctx.save();
			ctx.beginPath();
			ctx.rect(PH7_FRAME.x, PH7_FRAME.y, PH7_FRAME.w, PH7_FRAME.h);
			ctx.clip();
			const { x, y, pitch, count } = PH7_SLOTS;
			const { moveS, staggerS, travelPx } = PH7_ENTRANCE;
			for (let slot = 0; slot < count; slot++) {
				const lift = easeOutCubic(THREE.MathUtils.clamp((this.clock - slot * staggerS) / moveS, 0, 1)) * travelPx;
				if (lift > 0) drawPh7Tile(ctx, x + slot * pitch, y + travelPx - lift, 0, slot, this.images);
			}
			ctx.restore();
			texture.needsUpdate = true;
			return;
		}
		const cur = this.setIndex;
		const next = (cur + 1) % PH7_WORDS.length;
		const { fadeOutS, fadeInS, fadeInClearFrac, moveS, staggerS } = PH7_CAROUSEL;
		// Time since the wave started (negative while holding).
		const t = this.clock - (PH7_CAROUSEL.periodS - PH7_MOVE_TOTAL_S);
		const rise = (slot: number) => easeInOutCubic(THREE.MathUtils.clamp((t - slot * staggerS) / moveS, 0, 1));
		// The last slot whose tile crosses the heading (at its widest word), and when that leaving tile clears it.
		ctx.font = PH7_FONT;
		const headingW = Math.max(...PH7_WORDS.map((word) => ctx.measureText(`${PH7_HEADING_TEXT} ${word}`).width));
		const lastCover = Math.min(Math.floor(headingW / PH7_SLOTS.pitch), PH7_SLOTS.count - 1);
		const fadeInAt = lastCover * staggerS + moveS * fadeInClearFrac;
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

	dispose() {
		this.disposed = true;
		this.strip.dispose();
	}
}
