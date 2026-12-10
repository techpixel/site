import * as THREE from 'three';
import { PH5_SECTION_PX } from './ph5';
import { PROJECT_MOSAIC_MASKS_GLSL, type ProjectMaskUniforms } from './horizons-mask';
import { buildRibbonStripGeometry, RIBBON_HEIGHT_PX, type OutwardSurfaceSampler } from './ribbon-content';

// Figma DVD4 23:2325: a 1700px strip inside a 4px black border, showing a horizontal slice of a portrait photo.
export const DVD4_SECTION_PX = { left: PH5_SECTION_PX.left + PH5_SECTION_PX.width, width: 1700 } as const;
export const DVD4_BORDER_PX = 4;
export const DVD4_PHOTO_URL = '/images/dvd4/strip.jpg';
// The photo (768x1024) is scaled to the strip's width and its slice starts 965px down from the top of the strip.
const PHOTO_RECT = { x: 0, y: -965, w: 1700, h: 2267 } as const;
const TEXTURE_SCALE = 2;
// Figma 25:2328 pixelates the photo into blocks and maps their brightness onto the webring card's palette: slate (C3) for the
// darkest, pink (C2), then peach (C1) for the lightest. The cut-offs are brightness quantiles so all three always show.
const CELL_PX = 12;
const PALETTE = [[0x4f, 0x79, 0x95], [0xeb, 0x89, 0x96], [0xf8, 0xbd, 0xaf]] as const;
const QUANTILES = [0.3, 0.7] as const;
// Figma 62:9055: the back shows the same photo mirrored and thresholded to black and white; the darkest 40% goes black.
// The reveal's fade: a band FADE_CELLS wide, stepped in FADE_STEPS opacity levels, with a per-block ragged edge.
const FADE_CELLS = 18;
const FADE_STEPS = 5;
const FADE_JITTER = 10;
const FADE_BLOCK = { cols: 4, rows: 3 } as const;
/** Deterministic pseudo-random value in [-1, 1] for a block of cells. */
const blockJitter = (bx: number, by: number) => {
	const h = Math.sin(bx * 127.1 + by * 311.7) * 43758.5453;
	return (h - Math.floor(h)) * 2 - 1;
};
const BACK_BLACK_QUANTILE = 0.4;

/** Paints the strip's back onto a canvas drawn in `widthPx` x `heightPx` units: the photo, mirrored, as pure black and white. */
export function paintDvd4Back(ctx: CanvasRenderingContext2D, photo: HTMLImageElement, widthPx: number, heightPx: number) {
	const inset = DVD4_BORDER_PX;
	const scale = ctx.getTransform().a;
	const w = Math.round(widthPx * scale);
	const h = Math.round(heightPx * scale);
	const off = document.createElement('canvas');
	off.width = w;
	off.height = h;
	const octx = off.getContext('2d', { willReadFrequently: true })!;
	octx.imageSmoothingQuality = 'high';
	octx.setTransform(-scale, 0, 0, scale, w, 0);
	octx.drawImage(photo, PHOTO_RECT.x, PHOTO_RECT.y, PHOTO_RECT.w, PHOTO_RECT.h);
	const img = octx.getImageData(0, 0, w, h);
	const { data } = img;
	const luma = new Float32Array(w * h);
	for (let i = 0; i < luma.length; i++) luma[i] = 0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2];
	const cut = [...luma].sort((a, b) => a - b)[Math.floor(BACK_BLACK_QUANTILE * (luma.length - 1))];
	for (let i = 0; i < luma.length; i++) {
		const v = luma[i] <= cut ? 0 : 255;
		data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = v;
		data[i * 4 + 3] = 255;
	}
	octx.putImageData(img, 0, 0);
	ctx.fillStyle = '#fff';
	ctx.fillRect(0, 0, widthPx, heightPx);
	ctx.save();
	ctx.beginPath();
	ctx.rect(inset, inset, widthPx - 2 * inset, heightPx - 2 * inset);
	ctx.clip();
	ctx.drawImage(off, 0, 0, widthPx, heightPx);
	ctx.restore();
	ctx.lineWidth = inset;
	ctx.strokeStyle = '#000';
	ctx.strokeRect(inset / 2, inset / 2, widthPx - inset, heightPx - inset);
}

export class Dvd4Overlay {
	readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
	private readonly canvas = document.createElement('canvas');
	private readonly ctx: CanvasRenderingContext2D;
	private readonly texture: THREE.CanvasTexture;
	private disposed = false;
	private cells: { cols: number; rows: number; palette: Uint8Array } | null = null;
	private progress = 0;

	constructor(
		sampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
		maskUniforms: ProjectMaskUniforms,
		requestRender: () => void,
	) {
		const { width } = DVD4_SECTION_PX;
		this.canvas.width = width * TEXTURE_SCALE;
		this.canvas.height = RIBBON_HEIGHT_PX * TEXTURE_SCALE;
		this.ctx = this.canvas.getContext('2d')!;
		this.texture = new THREE.CanvasTexture(this.canvas);
		this.texture.minFilter = THREE.LinearFilter;
		this.texture.generateMipmaps = false;

		const geometry = buildRibbonStripGeometry(sampler, DVD4_SECTION_PX.left, width, radialThickness, faceHeight);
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
		const img = new Image();
		img.onload = () => {
			if (this.disposed) return;
			this.cells = this.quantizePhoto(img);
			this.paint();
			requestRender();
		};
		img.src = DVD4_PHOTO_URL;
	}

	/** Reveals the pixel blocks from black along a top-left to bottom-right sweep; returns whether the texture changed. */
	setProgress(progress: number): boolean {
		const next = THREE.MathUtils.clamp(progress, 0, 1);
		if (next === this.progress) return false;
		this.progress = next;
		this.paint();
		return true;
	}

	private paint() {
		const { ctx } = this;
		const { width } = DVD4_SECTION_PX;
		const inset = DVD4_BORDER_PX;
		ctx.setTransform(TEXTURE_SCALE, 0, 0, TEXTURE_SCALE, 0, 0);
		ctx.fillStyle = '#000';
		ctx.fillRect(0, 0, width, RIBBON_HEIGHT_PX);
		if (this.cells) {
			ctx.save();
			ctx.beginPath();
			ctx.rect(inset, inset, width - 2 * inset, RIBBON_HEIGHT_PX - 2 * inset);
			ctx.clip();
			this.paintCells(this.cells);
			ctx.restore();
		}
		this.texture.needsUpdate = true;
	}

	/** Pixelates the photo into CELL_PX blocks on a grid starting at the inner corner of the border, as palette indices. */
	private quantizePhoto(photo: HTMLImageElement) {
		const inset = DVD4_BORDER_PX;
		const cols = Math.ceil((DVD4_SECTION_PX.width - 2 * inset) / CELL_PX);
		const rows = Math.ceil((RIBBON_HEIGHT_PX - 2 * inset) / CELL_PX);
		const small = document.createElement('canvas');
		small.width = cols;
		small.height = rows;
		const sctx = small.getContext('2d', { willReadFrequently: true })!;
		sctx.imageSmoothingQuality = 'high';
		sctx.drawImage(
			photo,
			(PHOTO_RECT.x - inset) / CELL_PX,
			(PHOTO_RECT.y - inset) / CELL_PX,
			PHOTO_RECT.w / CELL_PX,
			PHOTO_RECT.h / CELL_PX,
		);
		const { data } = sctx.getImageData(0, 0, cols, rows);
		const luma = Array.from({ length: cols * rows }, (_, i) => 0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2]);
		const sorted = [...luma].sort((a, b) => a - b);
		const [low, high] = QUANTILES.map((q) => sorted[Math.floor(q * (sorted.length - 1))]);
		const palette = Uint8Array.from(luma, (l) => (l <= low ? 0 : l <= high ? 1 : 2));
		return { cols, rows, palette };
	}

	private paintCells({ cols, rows, palette }: { cols: number; rows: number; palette: Uint8Array }) {
		const inset = DVD4_BORDER_PX;
		// Blocks light up in order of their diagonal (column + row), behind a ragged, stepped fade of black (Figma 38:14797):
		// each block of cells gets its own offset, and the cover over a cell drops in FADE_STEPS levels as the sweep passes.
		const reach = FADE_CELLS + FADE_JITTER;
		const sweep = -reach + this.progress * (cols + rows - 1 + 2 * reach);
		for (let i = 0; i < palette.length; i++) {
			const col = i % cols;
			const row = Math.floor(i / cols);
			const jitter = blockJitter(Math.floor(col / FADE_BLOCK.cols), Math.floor(row / FADE_BLOCK.rows)) * FADE_JITTER;
			const cover = THREE.MathUtils.clamp((col + row + jitter - sweep) / FADE_CELLS, 0, 1);
			const level = Math.ceil(cover * FADE_STEPS) / FADE_STEPS;
			if (level >= 1) continue;
			const [r, g, b] = PALETTE[palette[i]];
			this.ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
			this.ctx.fillRect(inset + col * CELL_PX, inset + row * CELL_PX, CELL_PX, CELL_PX);
			if (level > 0) {
				this.ctx.fillStyle = `rgba(0, 0, 0, ${level})`;
				this.ctx.fillRect(inset + col * CELL_PX, inset + row * CELL_PX, CELL_PX, CELL_PX);
			}
		}
	}

	dispose() {
		this.disposed = true;
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
		this.texture.dispose();
	}
}
