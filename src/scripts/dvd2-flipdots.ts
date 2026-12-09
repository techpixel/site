import * as THREE from 'three';
import { PROJECT_MOSAIC_MASKS_GLSL, type ProjectMaskUniforms } from './horizons-mask';
import { PH4_SECTION_PX } from './ph4-bento';
import { buildRibbonStripGeometry, RIBBON_HEIGHT_PX, type OutwardSurfaceSampler } from './ribbon-content';

// Figma DVD2 51:7904: a flip-dot display (mask 51:7907) beside three colour swatches (58:8198).
// Black gap between the last PH4 card and the first dot.
const PH4_GAP_PX = 14;
export const DVD2_SECTION_PX = { left: PH4_SECTION_PX.left + PH4_SECTION_PX.width, width: 1703 + PH4_GAP_PX } as const;

const TEXTURE_SCALE = 2;
const COLORS = ['#f8bdaf', '#eb8996', '#4f7995'] as const; // C1 peach, C2 pink, C3 slate
export const DVD2_GRID = { cols: 59, rows: 7, pitch: 27.7447, x: PH4_GAP_PX + 8 + 9.9, y: 4.266 + 12.5, radius: 10.275 } as const;
// The selected swatch is the tall one; the others stay short (Figma 58:8198).
const SWATCH = { x: PH4_GAP_PX + 1645, w: 50, top: 6, gap: 8, selectedH: 111, restH: 30, radius: 4 } as const;
const SWATCH_SLIDE_MS = 240;
export const DVD2_BACKSIDE_SWATCHES = [
	{ y: 6, h: 56.886 },
	{ y: 71.99, h: 58.024 },
	{ y: 139.11, h: 56.886 },
] as const;
const FLIP_MS = 260;
const DIAGONALS_PER_SCROLL_PX = 1 / 12;
const MAX_SWEEP_LINES_PER_FRAME = 12;
const DOUBLE_CLICK_MS = 350;
const EXPLOSION_RADIUS_DOTS = 4.5;
const EXPLOSION_RIPPLE_MS = 45;
const easeInOut = (t: number) => t * t * (3 - 2 * t);

interface Dot {
	color: number;
	from: number;
	flipStart: number;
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
	private flipping = 0;
	private painting = false;
	private scrollPhase = 0;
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
				this.dots.push({ color, from: color, flipStart: -Infinity });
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

	/** Parks every dot on its back face (a colour other than its own) until the next reveal. */
	private arm() {
		for (const dot of this.dots) {
			dot.from = (dot.color + 1 + Math.floor(Math.random() * 2)) % COLORS.length;
			dot.flipStart = Infinity;
		}
	}

	/** Flips every dot to its colour in a staggered wave, from the left when scrolling down and from the right when scrolling up. */
	reveal(fromRight = false) {
		const now = performance.now();
		this.dots.forEach((dot, i) => {
			const col = fromRight ? DVD2_GRID.cols - 1 - (i % DVD2_GRID.cols) : i % DVD2_GRID.cols;
			const row = Math.floor(i / DVD2_GRID.cols);
			dot.flipStart = now + col * 14 + row * 22 + Math.random() * 90;
		});
		this.paint(now);
		this.requestRender();
	}

	/** Scrolling sweeps a diagonal line of flips across the dots, forward or back with the scroll direction. */
	onScroll(signedDistancePx: number) {
		if (this.reducedMotion || !signedDistancePx) return;
		const before = Math.floor(this.scrollPhase);
		this.scrollPhase += signedDistancePx * DIAGONALS_PER_SCROLL_PX;
		const after = Math.floor(this.scrollPhase);
		const span = DVD2_GRID.cols + DVD2_GRID.rows - 1;
		const now = performance.now();
		const step = Math.sign(after - before);
		const steps = Math.min(Math.abs(after - before), MAX_SWEEP_LINES_PER_FRAME);
		for (let i = 1; i <= steps; i++) {
			const line = (((before + i * step) % span) + span) % span;
			for (let row = 0; row < DVD2_GRID.rows; row++) {
				const col = line - row;
				if (col < 0 || col >= DVD2_GRID.cols) continue;
				const dot = this.dots[row * DVD2_GRID.cols + col];
				if (!Number.isFinite(dot.flipStart) || now - dot.flipStart < FLIP_MS) continue;
				dot.from = dot.color;
				dot.color = (dot.color + 1) % COLORS.length;
				dot.flipStart = now;
			}
		}
		if (!steps) return;
		this.paint(now);
		this.requestRender();
	}

	/** Called once the section has scrolled away, so the next scroll-in plays the reveal again. */
	rearm() {
		if (this.painting) return;
		this.arm();
		this.paint(performance.now());
	}

	private swatchSliding(now: number) {
		return !this.reducedMotion && now - this.swatchSlideStart < SWATCH_SLIDE_MS;
	}

	get isAnimating() {
		return this.flipping > 0 || this.swatchSliding(performance.now());
	}

	private paintDot(cx: number, cy: number, dot: Dot, now: number) {
		const { ctx } = this;
		const { radius } = DVD2_GRID;
		const progress = this.reducedMotion ? 1 : (now - dot.flipStart) / FLIP_MS;
		if (progress >= 1 || progress <= 0) {
			ctx.fillStyle = COLORS[progress >= 1 ? dot.color : dot.from];
			ctx.beginPath();
			ctx.arc(cx, cy, radius, 0, Math.PI * 2);
			ctx.fill();
			return;
		}
		// The disc turns half a revolution about its vertical axis: it narrows to an edge-on sliver,
		// then widens again showing its other face.
		const turn = easeInOut(progress) * Math.PI;
		ctx.fillStyle = COLORS[turn < Math.PI / 2 ? dot.from : dot.color];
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
				if (Number.isFinite(dot.flipStart) && now - dot.flipStart < FLIP_MS && !this.reducedMotion) flipping++;
				this.paintDot(DVD2_GRID.x + col * DVD2_GRID.pitch, DVD2_GRID.y + row * DVD2_GRID.pitch, dot, now);
			}
		}
		this.flipping = flipping;
		this.paintSwatches(now);
		this.texture.needsUpdate = true;
	}

	/** Repaints while any dot is mid-flip. */
	update(): boolean {
		if (!this.flipping && !this.swatchSliding(performance.now())) return false;
		this.paint(performance.now());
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

	/** Double click: every dot within a radius flips to the selected colour, rippling out from the centre. */
	private explode(col: number, row: number, now: number) {
		for (let r = 0; r < DVD2_GRID.rows; r++) {
			for (let c = 0; c < DVD2_GRID.cols; c++) {
				const distance = Math.hypot(c - col, r - row);
				if (distance > EXPLOSION_RADIUS_DOTS) continue;
				const dot = this.dots[r * DVD2_GRID.cols + c];
				if (dot.color === this.selected && Number.isFinite(dot.flipStart)) continue;
				dot.from = dot.color;
				dot.color = this.selected;
				dot.flipStart = now + distance * EXPLOSION_RIPPLE_MS;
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
		if (dot.color === this.selected) return;
		dot.from = dot.color;
		dot.color = this.selected;
		dot.flipStart = now;
		this.flipping++;
		this.paint(now);
	}

	dispose() {
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
		this.texture.dispose();
	}
}
