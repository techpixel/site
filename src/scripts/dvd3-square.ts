import * as THREE from 'three';
import { PH5_SECTION_PX } from './ph5-song';
import { PROJECT_MOSAIC_MASKS_GLSL, type ProjectMaskUniforms } from './horizons-mask';
import { buildRibbonStripGeometry, RIBBON_HEIGHT_PX, type OutwardSurfaceSampler } from './ribbon-content';

// Figma DVD3 61:8530: a rounded card of three 60px colour bands (slate, peach, pink), each carrying the Purdue Hackers
// webring (previous arrow, ring logo, next arrow). Animated, the bands scroll downward forever: each band slides off the
// bottom while the previous one in the cycle enters at the top.
export const DVD3_SECTION_PX = { left: PH5_SECTION_PX.left + PH5_SECTION_PX.width, width: 200 } as const;

const TEXTURE_SCALE = 2;
const CARD = { x: 8, y: 8, size: 184, radius: 8 } as const;
const BANDS = ['#4f7995', '#f8bdaf', '#eb8996'] as const; // C3 slate, C1 peach, C2 pink, top to bottom
const BAND_PX = 60;
// Each band's webring is inked in the wordmark's ink for that colour (wordmark-wave PALETTE): C3, C1, C2.
const BAND_INK = ['#00002b', '#f17b5f', '#d7132d'] as const;
const SCROLL_PX_PER_SEC = 45;
const HOVER_SECONDS = 0.15;
const HOVER_NUDGE_PX = 4; // arrows slide this far in their direction
const HOVER_LOGO_SCALE = 0.15;

const ARROW_PX = 36.923;
const LOGO_PX = 30.769;
const ICON_PAD_PX = 3.077;
const ARROW_LEFT = new Path2D('M29.2305 18.4613L7.69208 18.4613M18.4613 7.69208L7.69208 18.4613L18.4613 29.2305');
const ARROW_RIGHT = new Path2D('M7.69231 18.4613H29.2308M18.4615 29.2305L29.2308 18.4613L18.4615 7.69208');
const LOGO = new Path2D(
	'M10.2541 30.7614H0.00165264V20.5079H10.2541V30.7614ZM20.5064 10.2545H30.759V30.7614H20.5064V20.5079H10.2541V0.00105168H20.5064V10.2545Z',
);
// Within a band, left to right: [x, y, size] of each webring control, and where it links. The row is centred in the card
// horizontally and each icon is centred on its band's midline.
const ROW_GAP_PX = 24.615;
const ROW_X = (CARD.size - (2 * ARROW_PX + LOGO_PX + 2 * ROW_GAP_PX)) / 2;
const centreY = (size: number) => (BAND_PX - size) / 2;
const WEBRING = [
	{ kind: 'previous', url: 'https://ring.purduehackers.com/previous', x: ROW_X, y: centreY(ARROW_PX), size: ARROW_PX },
	{ kind: 'home', url: 'https://ring.purduehackers.com/', x: ROW_X + ARROW_PX + ROW_GAP_PX, y: centreY(LOGO_PX), size: LOGO_PX },
	{ kind: 'next', url: 'https://ring.purduehackers.com/next', x: ROW_X + ARROW_PX + LOGO_PX + 2 * ROW_GAP_PX, y: centreY(ARROW_PX), size: ARROW_PX },
] as const;
export type Dvd3Hit = (typeof WEBRING)[number]['kind'];

export class Dvd3Overlay {
	readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
	private readonly canvas = document.createElement('canvas');
	private readonly ctx: CanvasRenderingContext2D;
	private readonly texture: THREE.CanvasTexture;
	/** How far the bands have travelled down, in px, within one cycle of all three. */
	private offset = 0;
	private hovered: Dvd3Hit | null = null;
	/** Eased 0..1 hover progress of each control. */
	private readonly hoverAmount: Record<Dvd3Hit, number> = { previous: 0, home: 0, next: 0 };
	private readonly raycaster = new THREE.Raycaster();
	private readonly pointer = new THREE.Vector2();
	private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

	constructor(
		sampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
		maskUniforms: ProjectMaskUniforms,
	) {
		const { width } = DVD3_SECTION_PX;
		this.canvas.width = width * TEXTURE_SCALE;
		this.canvas.height = RIBBON_HEIGHT_PX * TEXTURE_SCALE;
		this.ctx = this.canvas.getContext('2d')!;
		this.texture = new THREE.CanvasTexture(this.canvas);
		this.texture.minFilter = THREE.LinearFilter;
		this.texture.generateMipmaps = false;

		const geometry = buildRibbonStripGeometry(sampler, DVD3_SECTION_PX.left, width, radialThickness, faceHeight);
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
	}

	private get hoverSettling() {
		return WEBRING.some(({ kind }) => this.hoverAmount[kind] !== (kind === this.hovered ? 1 : 0));
	}

	get isAnimating() {
		return !this.reducedMotion || this.hoverSettling;
	}

	/** Scrolls the bands down and eases the hover, by `dt` seconds' worth; call only while the section is on screen. */
	update(dt: number) {
		if (!this.isAnimating) return false;
		if (!this.reducedMotion) this.offset = (this.offset + dt * SCROLL_PX_PER_SEC) % (BAND_PX * BANDS.length);
		const step = dt / HOVER_SECONDS;
		for (const { kind } of WEBRING) {
			const target = kind === this.hovered ? 1 : 0;
			const amount = this.hoverAmount[kind];
			this.hoverAmount[kind] = amount < target ? Math.min(target, amount + step) : Math.max(target, amount - step);
		}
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
		return { x: hit.uv.x * DVD3_SECTION_PX.width, y: (1 - hit.uv.y) * RIBBON_HEIGHT_PX };
	}

	/** Which webring control is under the pointer, if any; the controls ride along with their scrolling band. */
	hitTest(clientX: number, clientY: number, canvas: HTMLCanvasElement, camera: THREE.Camera, occluders: THREE.Object3D[]) {
		const point = this.pick(clientX, clientY, canvas, camera, occluders);
		if (!point) return null;
		const { x, y } = point;
		if (x < CARD.x || x > CARD.x + CARD.size || y < CARD.y || y > CARD.y + CARD.size) return null;
		const local = THREE.MathUtils.euclideanModulo(y - CARD.y - this.offset, BAND_PX);
		const pad = ICON_PAD_PX;
		const hit = WEBRING.find(
			(c) => x >= c.x - pad && x <= c.x + c.size + pad && local >= c.y - pad && local <= c.y + c.size + pad,
		);
		return hit?.kind ?? null;
	}

	/** Like `hitTest`, and also the control the hover effect plays on. */
	hover(clientX: number, clientY: number, canvas: HTMLCanvasElement, camera: THREE.Camera, occluders: THREE.Object3D[]) {
		this.hovered = this.hitTest(clientX, clientY, canvas, camera, occluders);
		return this.hovered;
	}

	clearHover() {
		this.hovered = null;
	}

	open(kind: Dvd3Hit) {
		window.location.href = WEBRING.find((c) => c.kind === kind)!.url;
	}

	private paint() {
		const { ctx } = this;
		const { width } = DVD3_SECTION_PX;
		ctx.setTransform(TEXTURE_SCALE, 0, 0, TEXTURE_SCALE, 0, 0);
		ctx.fillStyle = '#000';
		ctx.fillRect(0, 0, width, RIBBON_HEIGHT_PX);

		ctx.save();
		ctx.beginPath();
		ctx.roundRect(CARD.x, CARD.y, CARD.size, CARD.size, CARD.radius);
		ctx.clip();
		// Band 0 (slate) starts at the card's top and the offset runs up to a whole cycle, so bands up to a full cycle above it
		// are needed to keep the top of the card covered as everything moves down.
		for (let n = -BANDS.length; n <= Math.ceil(CARD.size / BAND_PX); n++) {
			ctx.fillStyle = BANDS[THREE.MathUtils.euclideanModulo(n, BANDS.length)];
			ctx.fillRect(CARD.x, CARD.y + this.offset + n * BAND_PX, CARD.size, BAND_PX + 0.5);
			this.paintWebring(CARD.y + this.offset + n * BAND_PX, BAND_INK[THREE.MathUtils.euclideanModulo(n, BANDS.length)]);
		}
		ctx.restore();
		this.texture.needsUpdate = true;
	}

	private paintWebring(bandTop: number, ink: string) {
		const { ctx } = this;
		ctx.lineWidth = 3.07692;
		ctx.lineCap = 'round';
		ctx.lineJoin = 'round';
		ctx.strokeStyle = ink;
		ctx.fillStyle = ink;
		for (const { kind, x, y } of WEBRING) {
			ctx.save();
			const t = this.hoverAmount[kind];
			const eased = t * t * (3 - 2 * t);
			ctx.translate(CARD.x + x, bandTop + y);
			if (kind === 'home') {
				const scale = 1 + HOVER_LOGO_SCALE * eased;
				ctx.translate(LOGO_PX / 2, LOGO_PX / 2);
				ctx.scale(scale, scale);
				ctx.translate(-LOGO_PX / 2, -LOGO_PX / 2);
				ctx.fill(LOGO, 'evenodd');
			} else {
				ctx.translate((kind === 'previous' ? -1 : 1) * HOVER_NUDGE_PX * eased, 0);
				ctx.stroke(kind === 'previous' ? ARROW_LEFT : ARROW_RIGHT);
			}
			ctx.restore();
		}
	}

	dispose() {
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
		this.texture.dispose();
	}
}
