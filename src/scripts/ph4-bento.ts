import * as THREE from 'three';
import { PROJECT_MOSAIC_MASKS_GLSL, type ProjectMaskUniforms } from './horizons-mask';
import { PROJECTS_END_PX } from './pj4-warp';
import { buildRibbonStripGeometry, RIBBON_HEIGHT_PX, type OutwardSurfaceSampler } from './ribbon-content';

// Figma PH4 58:8151, PH4 Morphed 58:8166 / 58:8176, backside 58:8210.
export const PH4_SECTION_PX = { left: PROJECTS_END_PX, width: 1057 } as const;

const TEXTURE_SCALE = 2;
const CARD_RADIUS = 8;
const BUTTON_FILL = '#eb8996';
const BUTTON_INK = '#d7132d';
const BUTTON_FONT = '500 27.958px Allo, sans-serif';

type Rect = readonly [x: number, y: number, w: number, h: number];

// PH4 as a looping carousel of columns. Each step every column slides right by the width of the
// entering column plus a gap: the last one exits, the next enters first. Columns keep the four
// slot widths of Figma 58:8151 but each entering column draws a random layout from the Figma
// variants (58:8151 / 58:8166 / 58:8176), with exactly one "More Projects" button per four columns.
// Rects are column-relative [x, y, w, h].
export const COLUMN_GAP = 10;
/** Black gap between PH4 and the project card before it. */
export const PH4_LEADING_GAP = 16;
const SLOTS = [
	{ x: PH4_LEADING_GAP, w: 300 },
	{ x: PH4_LEADING_GAP + 310, w: 218 },
	{ x: PH4_LEADING_GAP + 538, w: 275 },
	{ x: PH4_LEADING_GAP + 823, w: 218 },
] as const;
interface ColumnLayout {
	button?: Rect;
	cards: readonly Rect[];
}
// Only the shapes drawn in the Figma frames (58:8151, 58:8166, 58:8176).
// Every gap, horizontal and vertical, is COLUMN_GAP; cards span y 8..192 (Figma PH4 inset frame).
const CARD_LAYOUTS: Record<number, readonly ColumnLayout[]> = {
	300: [
		{ cards: [[0, 8, 300, 184]] },
		{ cards: [[0, 8, 142, 184], [152, 8, 148, 87], [152, 105, 148, 87]] },
	],
	218: [{ cards: [[0, 8, 218, 184]] }],
	275: [
		{ cards: [[0, 8, 275, 116], [0, 134, 275, 58]] },
		{ cards: [[0, 8, 275, 64], [0, 82, 275, 110]] },
	],
};
const BUTTON_LAYOUTS: Record<number, ColumnLayout> = {
	300: { button: [0, 8, 300, 54], cards: [[0, 72, 300, 120]] },
	218: { button: [0, 138, 218, 54], cards: [[0, 8, 218, 120]] },
	275: { button: [0, 138, 275, 54], cards: [[0, 8, 275, 120]] },
};
const PERIOD_PX = SLOTS.reduce((sum, { w }) => sum + w + COLUMN_GAP, 0);
const HOLD_MS = 1800;
const SLIDE_MS = 800;
const STEP_MS = HOLD_MS + SLIDE_MS;
const easeInOut = (t: number) => t * t * (3 - 2 * t);
const wrap = (n: number) => ((n % SLOTS.length) + SLOTS.length) % SLOTS.length;
const stepShift = (step: number) => SLOTS[wrap(-step)].w + COLUMN_GAP;
const columnX = (n: number) => SLOTS[wrap(n)].x + Math.floor(n / SLOTS.length) * PERIOD_PX;
/** Total rightward travel after `time` ms. */
function carouselOffset(timeMs: number) {
	const step = Math.floor(timeMs / STEP_MS);
	let offset = Math.floor(step / SLOTS.length) * PERIOD_PX;
	for (let t = 1; t <= step % SLOTS.length; t++) offset += stepShift(t);
	const slide = easeInOut(THREE.MathUtils.clamp((timeMs % STEP_MS - HOLD_MS) / SLIDE_MS, 0, 1));
	return offset + slide * stepShift(step + 1);
}
const pick = <T,>(items: readonly T[]) => items[Math.floor(Math.random() * items.length)];
const SEAM_CLEARANCE_PX = 10;
/** Y positions of horizontal seams inside a column, which neighbours must not line up with. */
const seamsOf = ({ button, cards }: ColumnLayout) =>
	[...(button ? [button] : []), ...cards].map(([, y, , h]) => y + h).filter((bottom) => bottom < 192);
const seamsClash = (a: ColumnLayout, b: ColumnLayout) =>
	seamsOf(a).some((x) => seamsOf(b).some((y) => Math.abs(x - y) < SEAM_CLEARANCE_PX));

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
	const radius = Math.min(r, w / 2, h / 2);
	ctx.beginPath();
	ctx.roundRect(x, y, w, h, radius);
}

export class Ph4Overlay {
	readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
	private readonly canvas = document.createElement('canvas');
	private readonly ctx: CanvasRenderingContext2D;
	private readonly texture: THREE.CanvasTexture;
	private readonly raycaster = new THREE.Raycaster();
	private readonly pointer = new THREE.Vector2();
	private readonly label: string;
	private timeMs = 0;
	private offset = 0;
	private step = 0;
	private readonly layouts = new Map<number, ColumnLayout>();
	// The last slot never carries the button: no Figma frame puts it there.
	private readonly buttonPhase = Math.floor(Math.random() * (SLOTS.length - 1));
	private disposed = false;

	constructor(
		sampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
		maskUniforms: ProjectMaskUniforms,
		private readonly link: HTMLAnchorElement,
		private readonly requestRender: () => void,
	) {
		const { width } = PH4_SECTION_PX;
		this.canvas.width = width * TEXTURE_SCALE;
		this.canvas.height = RIBBON_HEIGHT_PX * TEXTURE_SCALE;
		this.ctx = this.canvas.getContext('2d')!;
		this.texture = new THREE.CanvasTexture(this.canvas);
		this.texture.minFilter = THREE.LinearFilter;
		this.texture.generateMipmaps = false;

		const geometry = buildRibbonStripGeometry(sampler, PH4_SECTION_PX.left, width, radialThickness, faceHeight);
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

		this.label = link.textContent?.trim() ?? '';
		this.paint();
		void document.fonts.load(BUTTON_FONT, this.label).then(() => {
			if (this.disposed) return;
			this.paint();
			requestRender();
		}).catch(() => { /* Keep the fallback font if Allo fails to load. */ });
	}

	/** Column indices that can be on screen at the current step, highest index first, so each column is rolled after its right neighbour. */
	private visibleColumns() {
		const first = -this.step - 2;
		return Array.from({ length: SLOTS.length + 3 }, (_, i) => first + SLOTS.length + 2 - i);
	}

	/** A column's layout is rolled once when it first appears; exactly every fourth column carries the "More Projects" button. */
	private layoutAt(n: number): ColumnLayout {
		let layout = this.layouts.get(n);
		if (!layout) {
			const { w } = SLOTS[wrap(n)];
			if (wrap(n - this.buttonPhase) === 0) {
				layout = BUTTON_LAYOUTS[w];
			} else {
				// Rows must not line up with the column to the right, or the bento reads as a grid.
				const right = this.layouts.get(n + 1);
				const isWhole = ({ button, cards }: ColumnLayout) => !button && cards.length === 1;
				const options = CARD_LAYOUTS[w].filter((option) =>
					!right || (!seamsClash(option, right) && !(isWhole(option) && isWhole(right))));
				layout = pick(options.length ? options : CARD_LAYOUTS[w]);
			}
			this.layouts.set(n, layout);
		}
		return layout;
	}

	private paint() {
		const { ctx } = this;
		const { width } = PH4_SECTION_PX;
		ctx.setTransform(TEXTURE_SCALE, 0, 0, TEXTURE_SCALE, 0, 0);
		ctx.fillStyle = '#000';
		ctx.fillRect(0, 0, width, RIBBON_HEIGHT_PX);

		for (const n of this.visibleColumns()) {
			const { w } = SLOTS[wrap(n)];
			const columnLeft = columnX(n) + this.offset;
			if (columnLeft >= width || columnLeft + w <= PH4_LEADING_GAP) continue;
			const column = this.layoutAt(n);
			for (const rect of [...(column.button ? [column.button] : []), ...column.cards]) {
				const isButton = rect === column.button;
				const [rx, y, cardW, h] = rect;
				const x = rx + columnLeft;
				// Cards cut off by the section edge keep rounded corners on the cut side; the leading gap stays black.
				const left = Math.max(x, PH4_LEADING_GAP);
				const visibleW = Math.min(x + cardW, width) - left;
				if (visibleW < 1) continue;
				ctx.fillStyle = isButton ? BUTTON_FILL : '#fff';
				roundedRect(ctx, left, y, visibleW, h, CARD_RADIUS);
				ctx.fill();
				if (isButton) {
					ctx.save();
					roundedRect(ctx, left, y, visibleW, h, CARD_RADIUS);
					ctx.clip();
					ctx.font = BUTTON_FONT;
					ctx.textAlign = 'left';
					ctx.fillStyle = BUTTON_INK;
					// Centre on cap height and ink width so descenders and the arrow glyph don't skew the label.
					const { actualBoundingBoxAscent: capHeight } = ctx.measureText('M');
					const { actualBoundingBoxLeft, actualBoundingBoxRight } = ctx.measureText(this.label);
					const inkWidth = actualBoundingBoxLeft + actualBoundingBoxRight;
					ctx.fillText(this.label, x + (cardW - inkWidth) / 2 + actualBoundingBoxLeft, y + (h + capHeight) / 2);
					ctx.restore();
				}
			}
		}
		this.texture.needsUpdate = true;
	}

	/** Advances the carousel and repaints. */
	update(dt: number): boolean {
		this.timeMs += dt * 1000;
		this.step = Math.floor(this.timeMs / STEP_MS);
		this.offset = carouselOffset(this.timeMs);
		// Columns that slid off the right edge are never needed again.
		for (const n of this.layouts.keys()) if (n > -this.step + SLOTS.length + 2) this.layouts.delete(n);
		this.paint();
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
		return hit.uv.set(hit.uv.x * PH4_SECTION_PX.width, (1 - hit.uv.y) * RIBBON_HEIGHT_PX);
	}

	hitTest(clientX: number, clientY: number, canvas: HTMLCanvasElement, camera: THREE.Camera, occluders: THREE.Object3D[]) {
		const point = this.pick(clientX, clientY, canvas, camera, occluders);
		if (!point) return null;
		for (const n of this.visibleColumns()) {
			const { button } = this.layoutAt(n);
			if (!button) continue;
			const x = columnX(n) + this.offset + button[0];
			if (point.x >= x && point.x <= x + button[2] && point.y >= button[1] && point.y <= button[1] + button[3]) return 'button';
		}
		return null;
	}

	open() {
		this.link.click();
	}

	dispose() {
		this.disposed = true;
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
		this.texture.dispose();
	}
}
