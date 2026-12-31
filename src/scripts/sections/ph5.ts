import * as THREE from 'three';
import { DVD2_SECTION_PX } from './dvd2-flipdots';
import { PROJECT_MOSAIC_MASKS_GLSL, type ProjectMaskUniforms } from '../horizons-mask';
import { buildRibbonStripGeometry, RIBBON_HEIGHT_PX, type OutwardSurfaceSampler } from '../ribbon-content';

// Shared black strip for the bio, favourite things, photos and essays (PH5–PH8).
export const PH8_FRAME = { x: 4710, width: 684 } as const;
/** PH5 starts this far past the end of DVD2. */
const GAP_AFTER_DVD2_PX = 8;
export const PH5_SECTION_PX = { left: DVD2_SECTION_PX.left + DVD2_SECTION_PX.width + GAP_AFTER_DVD2_PX, width: PH8_FRAME.x + PH8_FRAME.width } as const;
/** Figma's PH5 frame (51:8078): the photo and bio. The favourite things after it are Figma's PH6 (165:1311). */
export const PH5_INTRO_WIDTH_PX = 853;

const TEXTURE_SCALE = 2;
const BLACK = '#000';

// Intro
// Figma's Allo Variable at opsz 32, wght 500, ROND 14, as a static cut (canvas text can't set variation axes).
export const FONT_FAMILY = 'Allo About';
export const PH5_PHOTO = { x: 16, y: 8, size: 184, radius: 8 } as const;
const PHOTO_URL = '/images/ph5/me.jpg';
// The photo is cropped to its middle: Figma scales it to the slot's width and lifts it by 39.07% of the slot.
const PHOTO_CROP_TOP = 0.3907;

export interface TextRun {
	text: string;
	color?: string;
}
/** A paragraph in one size and font (Allo at 500 unless given); one without runs is an empty line of that size. */
export interface TextPara {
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
export const line = (size: number, text: string, color?: string): TextPara => ({ size, runs: [{ text, color }] });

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
export function drawCover(ctx: CanvasRenderingContext2D, image: HTMLImageElement, x: number, y: number, w: number, h: number) {
	const scale = Math.max(w / image.naturalWidth, h / image.naturalHeight);
	const sw = w / scale;
	const sh = h / scale;
	ctx.drawImage(image, (image.naturalWidth - sw) / 2, (image.naturalHeight - sh) / 2, sw, sh, x, y, w, h);
}

/** Builds a transparent canvas strip over a sub-box of a section, in front of the main black strip. */
export function buildRibbonCanvasStrip(
	sampler: OutwardSurfaceSampler,
	section: { left: number; width: number },
	forwardIsRight: boolean,
	box: { x: number; w: number },
	scale: number,
	radialThickness: number,
	faceHeight: number,
	maskUniforms: ProjectMaskUniforms,
) {
	const arcLeft = section.left + (forwardIsRight ? box.x : section.width - box.x - box.w);
	const geometry = buildRibbonStripGeometry(sampler, arcLeft, box.w, radialThickness, faceHeight);
	const canvas = document.createElement('canvas');
	canvas.width = box.w * scale;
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
	const mesh = new THREE.Mesh(geometry, material);
	const dispose = () => {
		geometry.dispose();
		material.dispose();
		texture.dispose();
	};
	return { mesh, canvas, texture, dispose };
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

const PH8_COMING_SOON_SLOT = { x: 0, y: 35, w: 320, h: 35, textX: 8 } as const;
const PH8_COMING_SOON_FONT = '400 16px "Luminator 4X7", -apple-system, BlinkMacSystemFont, sans-serif';
/** Luminator 4X7 is 7 dots tall per em, so at 16px one dot column is 16/7 px wide. */
const PH8_DOT_PITCH = 16 / 7;
const PH8_SLIDE_S = 0.9;
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

// Figma 248:2481. The reverse follows PH7's outlined slots on white.
export function paintPh8(ctx: CanvasRenderingContext2D, backside = false) {
	ctx.save();
	ctx.translate(PH8_FRAME.x + 16, 16);
	const color = backside ? BLACK : '#fff';
	drawTextBlock(ctx, { x: 0, top: 0, width: 320, color, paras: [line(20, 'Essays')] });
	ctx.fillStyle = '#1c1c1c';
	ctx.strokeStyle = BLACK;
	ctx.lineWidth = 4;
	for (const x of [0, 332]) {
		for (const y of [35, 84, 133]) {
			if (backside) ctx.strokeRect(x + 2, y + 2, 316, 31);
			else ctx.fillRect(x, y, 320, 35);
		}
	}
	// On the front face, Ph8Overlay animates "Coming soon" in from the left edge of the first slot.
	if (backside) {
		drawTextBlock(ctx, {
			x: PH8_COMING_SOON_SLOT.textX,
			middle: PH8_COMING_SOON_SLOT.y + PH8_COMING_SOON_SLOT.h / 2,
			width: 304,
			color,
			paras: [{ ...line(16, 'Coming soon'), family: '"Luminator 4X7"', weight: 400 }],
		});
	}
	ctx.restore();
}

/** PH8's animated "Coming soon" label, sliding in from the left edge of the first essay slot on scroll enter. */
export class Ph8Overlay {
	private readonly strip: { mesh: THREE.Mesh; canvas: HTMLCanvasElement; texture: THREE.CanvasTexture; dispose: () => void };
	private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	private disposed = false;
	private onScreen = false;
	private ready = false;
	private phase: 'armed' | 'entering' | 'done' = this.reducedMotion ? 'done' : 'armed';
	private clock = 0;
	private lastSteppedCols = -1;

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
			{ x: PH8_FRAME.x + 16, w: PH8_COMING_SOON_SLOT.w },
			TEXTURE_SCALE,
			radialThickness,
			faceHeight,
			maskUniforms,
		);
		void document.fonts.load('16px "Luminator 4X7"').catch(() => []).then(() => {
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
		return this.onScreen && !this.reducedMotion && this.phase === 'entering';
	}

	setOnScreen(onScreen: boolean) {
		this.onScreen = onScreen;
	}

	/** Triggers the left-to-right dot-by-dot slide-in once PH8 scrolls into view. */
	reveal() {
		if (this.reducedMotion || this.phase !== 'armed') return;
		this.phase = 'entering';
		this.clock = 0;
		this.lastSteppedCols = -1;
		this.requestRender();
	}

	/** Shows the label already in place, for PH8 seen on a coil turn above or below the one in front. */
	rest() {
		if (this.reducedMotion || this.phase === 'done') return;
		this.phase = 'done';
		this.clock = 0;
		this.lastSteppedCols = -1;
		if (this.ready) this.paint();
	}

	/** Hides the label back off the slot's left edge once PH8 has scrolled completely out of view. */
	rearm() {
		if (this.reducedMotion || this.phase === 'armed') return;
		this.phase = 'armed';
		this.clock = 0;
		this.lastSteppedCols = -1;
		if (this.ready) this.paint();
	}

	update(dt: number): boolean {
		if (!this.onScreen || this.reducedMotion || !this.ready || this.phase !== 'entering') return false;
		this.clock += dt;
		if (this.clock >= PH8_SLIDE_S) this.phase = 'done';
		return this.paint();
	}

	private paint(): boolean {
		const { canvas, texture } = this.strip;
		const ctx = canvas.getContext('2d')!;
		if (!this.ready || this.phase === 'armed') {
			ctx.setTransform(1, 0, 0, 1, 0, 0);
			ctx.clearRect(0, 0, canvas.width, canvas.height);
			texture.needsUpdate = true;
			return true;
		}
		const { y: slotY, w: slotW, h: slotH, textX } = PH8_COMING_SOON_SLOT;
		ctx.font = PH8_COMING_SOON_FONT;
		const textW = ctx.measureText('Coming soon').width;
		// Snap both the travel and left clip edge to whole Luminator 4X7 dot columns so dots step in whole.
		const leadCols = Math.floor(textX / PH8_DOT_PITCH);
		const clipLeft = textX - leadCols * PH8_DOT_PITCH;
		const totalCols = leadCols + Math.ceil(textW / PH8_DOT_PITCH);
		const progress = this.phase === 'done' ? 1 : easeOutCubic(THREE.MathUtils.clamp(this.clock / PH8_SLIDE_S, 0, 1));
		const steppedCols = Math.round(progress * totalCols);
		if (steppedCols === this.lastSteppedCols) return false;
		this.lastSteppedCols = steppedCols;

		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.clearRect(0, 0, canvas.width, canvas.height);
		ctx.setTransform(TEXTURE_SCALE, 0, 0, TEXTURE_SCALE, 0, 16 * TEXTURE_SCALE);
		ctx.save();
		ctx.beginPath();
		ctx.rect(clipLeft, slotY, slotW - clipLeft, slotH);
		ctx.clip();
		const x = textX - (totalCols - steppedCols) * PH8_DOT_PITCH;
		drawTextBlock(ctx, {
			x,
			middle: slotY + slotH / 2,
			width: 304,
			color: '#fff',
			paras: [{ ...line(16, 'Coming soon'), family: '"Luminator 4X7"', weight: 400 }],
		});
		ctx.restore();
		texture.needsUpdate = true;
		return true;
	}

	dispose() {
		this.disposed = true;
		this.strip.dispose();
	}
}

export class Ph5Overlay {
	readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
	private readonly canvas = document.createElement('canvas');
	private readonly ctx: CanvasRenderingContext2D;
	private readonly texture: THREE.CanvasTexture;
	private photo: HTMLImageElement | null = null;
	private disposed = false;

	constructor(
		sampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
		maskUniforms: ProjectMaskUniforms,
		private readonly requestRender: () => void,
	) {
		const { width } = PH5_SECTION_PX;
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

		this.paintStrip();
		void Promise.all([
			loadImage(PHOTO_URL).then((image) => {
				this.photo = image;
			}),
			document.fonts.load(`500 14px "${FONT_FAMILY}"`).catch(() => []),
			document.fonts.load('16px "Luminator 4X7"').catch(() => []),
		]).then(() => {
			if (this.disposed) return;
			this.paintStrip();
			this.requestRender();
		});
	}

	/** The black ground strip for PH5–PH8, with the bio and essays painted onto it. */
	private paintStrip() {
		const { ctx } = this;
		ctx.setTransform(TEXTURE_SCALE, 0, 0, TEXTURE_SCALE, 0, 0);
		ctx.fillStyle = BLACK;
		ctx.fillRect(0, 0, PH5_SECTION_PX.width, RIBBON_HEIGHT_PX);
		if (this.photo) drawPhoto(ctx, this.photo);
		drawTextBlock(ctx, PH5_BIO);
		paintPh8(ctx);
		this.texture.needsUpdate = true;
	}

	dispose() {
		this.disposed = true;
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
		this.texture.dispose();
	}
}
