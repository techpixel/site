import * as THREE from 'three';
import { DVD2_SECTION_PX } from './dvd2-flipdots';
import { PROJECT_MOSAIC_MASKS_GLSL, type ProjectMaskUniforms } from './horizons-mask';
import { buildRibbonStripGeometry, RIBBON_HEIGHT_PX, type OutwardSurfaceSampler } from './ribbon-content';

// Figma PH5 51:8078, backside 61:8533: album art and Spotify code beside a five-row 14-segment display.
export const PH5_SECTION_PX = { left: DVD2_SECTION_PX.left + DVD2_SECTION_PX.width, width: 642 } as const;

const TEXTURE_SCALE = 2;
export const PH5_ART = { x: 8, y: 8, size: 150, radius: 6.565 } as const;
export const PH5_CODE = { x: 8, y: 167, w: 150, h: 24.926 } as const;
export const PH5_DISPLAY = { x: 170, y: 9.963, cols: 20, pitch: 23.2, rowPitch: 38, rows: 5, cap: 28 } as const;
export const PH5_FONT = '28.364px "DSEG14 Classic"';
export const PH5_ART_URL = '/images/ph5/album.png';
export const PH5_CODE_FRONT_URL = '/images/ph5/spotify-front.svg';
export const PH5_CODE_BACK_URL = '/images/ph5/spotify-back.svg';

const ROW_STAGGER = 0.15;
const SLIDE_IN_MS = 1400;
const SLIDE_OUT_MS = 900;
const UNLIT = '#252525';
const ROWS: readonly { text?: string; color?: string }[] = [
	{ text: 'Song!this!year', color: '#ffffff' },
	{},
	{ text: '!TO!BE!FREE', color: '#4f7995' },
	{ text: '!!BY!NIGHT!TAPES', color: '#eb8996' },
	{},
];

/** Draws one display row a glyph at a time so the cells keep the Figma pitch whatever the font's advance. */
export function drawSegments(ctx: CanvasRenderingContext2D, text: string, x: number, baseline: number) {
	[...text].forEach((glyph, i) => ctx.fillText(glyph, x + i * PH5_DISPLAY.pitch, baseline));
}

export function loadImage(src: string): Promise<HTMLImageElement | null> {
	return new Promise((resolve) => {
		const img = new Image();
		img.onload = () => resolve(img);
		img.onerror = () => resolve(null);
		img.src = src;
	});
}

export class Ph5Overlay {
	readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
	private readonly canvas = document.createElement('canvas');
	private readonly ctx: CanvasRenderingContext2D;
	private readonly texture: THREE.CanvasTexture;
	private art: HTMLImageElement | null = null;
	private code: HTMLImageElement | null = null;
	private visible = false;
	private slide = -1;
	private target = -1;
	private lastTick = 0;
	private shifts: number[] = [];
	private disposed = false;

	constructor(
		private readonly sampler: OutwardSurfaceSampler,
		radialThickness: number,
		private readonly faceHeight: number,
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

		this.paint();
		void Promise.all([
			loadImage(PH5_ART_URL),
			loadImage(PH5_CODE_FRONT_URL),
			document.fonts.load(PH5_FONT, 'SONG').catch(() => []),
		]).then(([art, code]) => {
			if (this.disposed) return;
			this.art = art;
			this.code = code;
			this.paint();
			requestRender();
		});
	}

	/** Horizontal screen position of the display's middle, -1 at the viewport's left edge and 1 at its right. */
	displayNdcX(camera: THREE.Camera): number {
		const px = PH5_SECTION_PX.left + PH5_DISPLAY.x + (PH5_DISPLAY.cols * PH5_DISPLAY.pitch) / 2;
		const { center } = this.sampler.sampleAtOutwardArc((px * this.faceHeight) / RIBBON_HEIGHT_PX);
		return this.mesh.localToWorld(center.clone()).project(camera).x;
	}

	get isAnimating() {
		return this.slide !== this.target;
	}

	get isVisible() {
		return this.visible;
	}

	/**
	 * The text slides in from the left when the strip comes into view and out to the right when it leaves. A single
	 * position (-1 hidden left, 0 shown, 1 hidden right) glides toward its target, so flipping direction mid-slide
	 * reverses smoothly from wherever the text is instead of restarting.
	 */
	setVisible(visible: boolean, now: number) {
		if (visible === this.visible) return;
		this.visible = visible;
		this.target = visible ? 0 : this.slide <= -1 ? -1 : 1;
		if (visible && this.slide >= 1) this.slide = -1;
		this.lastTick = now;
		this.requestRender();
	}

	update(now: number): boolean {
		if (!this.isAnimating) return false;
		const dt = Math.min(now - this.lastTick, 50);
		this.lastTick = now;
		const ms = this.slide < 0 && this.target > this.slide ? SLIDE_IN_MS : SLIDE_OUT_MS;
		const step = dt / ms;
		this.slide = this.target > this.slide
			? Math.min(this.target, this.slide + step)
			: Math.max(this.target, this.slide - step);
		return this.applySlide();
	}

	/** Moves each row a whole cell at a time so glyphs stay on the grid, rows starting a beat apart. */
	private applySlide(): boolean {
		const { slide } = this;
		const shifts = ROWS.map(({ text }, row) => {
			if (!text) return 0;
			const progress = slide < 0 ? 1 + slide : slide;
			const p = THREE.MathUtils.clamp((progress - row * ROW_STAGGER) / (1 - ROW_STAGGER * (ROWS.length - 1)), 0, 1);
			if (slide >= 0) return Math.round(p ** 2 * PH5_DISPLAY.cols);
			return -Math.round((1 - p) ** 3 * (text.length + 2));
		});
		if (shifts.every((shift, i) => shift === this.shifts[i])) return false;
		this.shifts = shifts;
		this.paint();
		return true;
	}

	private paint() {
		const { ctx } = this;
		const { width } = PH5_SECTION_PX;
		ctx.setTransform(TEXTURE_SCALE, 0, 0, TEXTURE_SCALE, 0, 0);
		ctx.fillStyle = '#000';
		ctx.fillRect(0, 0, width, RIBBON_HEIGHT_PX);

		if (this.art) {
			ctx.save();
			ctx.beginPath();
			ctx.roundRect(PH5_ART.x, PH5_ART.y, PH5_ART.size, PH5_ART.size, PH5_ART.radius);
			ctx.clip();
			ctx.drawImage(this.art, PH5_ART.x, PH5_ART.y, PH5_ART.size, PH5_ART.size);
			ctx.restore();
		}
		if (this.code) ctx.drawImage(this.code, PH5_CODE.x, PH5_CODE.y, PH5_CODE.w, PH5_CODE.h);

		ctx.font = PH5_FONT;
		ctx.textAlign = 'left';
		ctx.textBaseline = 'alphabetic';
		const unlit = '~'.repeat(PH5_DISPLAY.cols);
		ROWS.forEach(({ text, color }, row) => {
			const baseline = PH5_DISPLAY.y + row * PH5_DISPLAY.rowPitch + PH5_DISPLAY.cap;
			ctx.fillStyle = UNLIT;
			drawSegments(ctx, unlit, PH5_DISPLAY.x, baseline);
			if (!text || !color) return;
			ctx.fillStyle = color;
			const shift = this.shifts[row] ?? -text.length;
			ctx.save();
			ctx.beginPath();
			ctx.rect(PH5_DISPLAY.x, 0, PH5_DISPLAY.cols * PH5_DISPLAY.pitch, RIBBON_HEIGHT_PX);
			ctx.clip();
			drawSegments(ctx, text, PH5_DISPLAY.x + shift * PH5_DISPLAY.pitch, baseline);
			ctx.restore();
		});
		this.texture.needsUpdate = true;
	}

	dispose() {
		this.disposed = true;
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
		this.texture.dispose();
	}
}
