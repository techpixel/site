import * as THREE from 'three';
import { DVD2_SECTION_PX } from './dvd2-flipdots';
import { PROJECT_MOSAIC_MASKS_GLSL, type ProjectMaskUniforms } from './horizons-mask';
import { buildRibbonStripGeometry, RIBBON_HEIGHT_PX, type OutwardSurfaceSampler } from './ribbon-content';

// Figma PH5 51:8078, one 1292px strip on a black ground, left to right:
//  - the song: album art and Spotify code beside a five-row 14-segment display (61:8529). The text slides in and out.
//  - the webring: a rounded card of three 60px colour bands (slate, peach, pink), each carrying the Purdue Hackers
//    webring in white (62:8933). The bands scroll downward forever, each sliding off the bottom as the next enters.
//  - the photos: a "RANDOM PHOTOS" label in bordered mono flip tiles (77:9465) above four polaroids taped to the spiral.
//    The polaroids are real 3D cards taped along their top edge. They lie flat on the spiral; the one under the
//    pointer lifts its bottom slightly, and scrolling lifts and sways them a little against the scroll.
// Backside 61:8533 (PH5) and 62:8975 (PH6) are painted by the backside overlay from the constants below.
export const PH5_SECTION_PX = { left: DVD2_SECTION_PX.left + DVD2_SECTION_PX.width, width: 1292 } as const;
/** The song's own span of the strip, which is what the text's slide-in follows. */
export const PH5_SONG_PX = { left: PH5_SECTION_PX.left, width: 641 } as const;

const TEXTURE_SCALE = 2;
const BLACK = '#000';

// Song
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

// Webring card
export const PH5_CARD = { x: 649, y: 8, size: 184, radius: 8 } as const;
const BANDS = ['#4f7995', '#f8bdaf', '#eb8996'] as const; // C3 slate, C1 peach, C2 pink, top to bottom
const BAND_PX = 60;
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
// horizontally; each icon is centred on a midline ROW_DROP_PX below its band's, since Figma pads the row's top only.
const ROW_GAP_PX = 24.615;
const ROW_DROP_PX = 1.538;
const ROW_X = (PH5_CARD.size - (2 * ARROW_PX + LOGO_PX + 2 * ROW_GAP_PX)) / 2;
const centreY = (size: number) => (BAND_PX - size) / 2 + ROW_DROP_PX;
const WEBRING = [
	{ kind: 'previous', url: 'https://ring.purduehackers.com/previous', x: ROW_X, y: centreY(ARROW_PX), size: ARROW_PX },
	{ kind: 'home', url: 'https://ring.purduehackers.com/', x: ROW_X + ARROW_PX + ROW_GAP_PX, y: centreY(LOGO_PX), size: LOGO_PX },
	{ kind: 'next', url: 'https://ring.purduehackers.com/next', x: ROW_X + ARROW_PX + LOGO_PX + 2 * ROW_GAP_PX, y: centreY(ARROW_PX), size: ARROW_PX },
] as const;
export type Ph5WebringHit = (typeof WEBRING)[number]['kind'];

// Photo label
// The label flips between two phrases (Figma 62:8934 is the second), one tile at a time, left to right.
export const PH5_LABELS = ['RANDOM PHOTOS  ', 'FROM THE ALBUM '] as const;
export const PH5_LABEL = PH5_LABELS[0];
const HOLD_MS = 3200;
const STEP_MS = 55; // one flap falling
const STAGGER_MS = 55;
// Tiles count up the alphabet (space, A to Z, wrapping) to reach their glyph, so the longest run is a full lap.
const WHEEL = ' ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const CYCLE_MS = HOLD_MS + (WHEEL.length - 1) * STEP_MS + STAGGER_MS * PH5_LABELS[0].length;
export const PH5_LABEL_ORIGIN = { x: 849, y: 8 } as const;
export const PH5_TILE = { w: 25.263, h: 41.789, gap: 4, radius: 4.842, border: 1.211, color: '#6b6b6b' } as const;
const LABEL_FONT = '29.053px "Fragment Mono"';
const LABEL_CAP_RATIO = 0.7;
const FACE_SCALE = 4;
const HINGE_DEPTH = 0.006; // world units the flaps' hinge floats above the ribbon face
const TILE_PITCH = PH5_TILE.w + PH5_TILE.gap;
/** Where the label's strip of the section starts: everything left of it is repainted by the song and the card. */
const LABEL_LEFT = PH5_LABEL_ORIGIN.x - 8;

// Polaroids
const PHOTO_COLOR = '#0c5ec1'; // placeholder until the photos land
const TAPE_COLOR = 'rgba(217, 217, 217, 0.5)';
const POLAROID_SCALE = 4;
const TAPE_SCALE = 8;
// A polaroid is a 94x144 white card with a 1px black border, its photo inset 5.44px from the left and 11px from the top
// (inside the border).
export const PH5_POLAROID = {
	w: 94,
	h: 144,
	border: 1,
	photo: { x: 6.44, y: 12, w: 82, h: 108 },
	tape: { w: 33.174, h: 11.554 },
} as const;
// `x`/`y` are the card's centre in the section and `angle` its clockwise tilt in degrees; the tape's `x`/`y` are its
// centre from the card's, and `angle` its own tilt on top of the card's.
export const PH5_POLAROIDS = [
	{ x: 896.186, y: 140.876, angle: 5.08, tape: { x: 0.708, y: -72.034, angle: 3.49 } },
	{ x: 1008.188, y: 132.88, angle: -4.93, tape: { x: 0.7, y: -72.04, angle: -1.36 } },
	{ x: 1111.012, y: 141.77, angle: 6.94, tape: { x: 0.7, y: -72.04, angle: -1.36 } },
	{ x: 1234.738, y: 139.79, angle: -6.4, tape: { x: 0.589, y: -71.043, angle: -5.42 } },
] as const;
const TAPE_LIFT_PX = 0.3; // how far the tape floats over the card and the ribbon
const TAPE_FOLD_PX = 1.5; // the tape turns from lying on the ribbon to lying on the card over this far below the hinge
const TAPE_GRID = { u: 12, v: 3 } as const;
// Hovering a polaroid lifts its bottom slightly off the ribbon, on a lightly damped spring.
const HOVER_LIFT = THREE.MathUtils.degToRad(7);
const LIFT_OMEGA = 14;
const LIFT_ZETA = 0.65;
const LIFT_REST_RAD = 1e-3;
// Scrolling adds a slight lift and a slight sway against the scroll direction. Both ease toward their maximum
// (a tanh of the helix's rad/s over WIND_SPEED), so a fast scroll never flings the cards. The sway is a looser spring
// than the lift, and each card has its own weight so they don't swing in lockstep.
const WIND_LIFT_MAX = THREE.MathUtils.degToRad(6);
const WIND_SWAY_MAX = THREE.MathUtils.degToRad(3);
const WIND_SPEED = 1.5;
const SWAY_OMEGA = 11;
const SWAY_ZETA = 0.6;
const WIND_WEIGHTS = [1, 0.85, 1.15, 0.95] as const;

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

interface HungPolaroid {
	swayGroup: THREE.Group;
	leanGroup: THREE.Group;
	tape: THREE.BufferGeometry;
	/** The tape's vertices as (u across, v down from the hinge) pairs on the card, in px. */
	tapeUv: Float32Array;
	outward: 1 | -1;
	weight: number;
	/** How far the card's bottom is lifted off the ribbon, and how far it swings clockwise in its plane, in radians. */
	lift: number;
	liftVel: number;
	sway: number;
	swayVel: number;
}

interface FlipTile {
	pivot: THREE.Group;
	flapFront: THREE.Mesh;
	flapRear: THREE.Mesh;
	swing: 1 | -1;
}

export class Ph5Overlay {
	readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
	/** The 3D parts: the label's flap cards, hinged on the ribbon face, and the polaroids taped to it. */
	readonly group = new THREE.Group();
	private readonly canvas = document.createElement('canvas');
	private readonly ctx: CanvasRenderingContext2D;
	private readonly texture: THREE.CanvasTexture;
	private disposed = false;
	private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	private onScreen = false;

	// Song
	private art: HTMLImageElement | null = null;
	private code: HTMLImageElement | null = null;
	private visible = false;
	private slide = -1;
	private target = -1;
	private lastTick = 0;
	private shifts: number[] = [];

	// Webring
	/** How far the bands have travelled down, in px, within one cycle of all three. */
	private offset = 0;
	private hovered: Ph5WebringHit | null = null;
	/** Eased 0..1 hover progress of each control. */
	private readonly hoverAmount: Record<Ph5WebringHit, number> = { previous: 0, home: 0, next: 0 };
	private readonly raycaster = new THREE.Raycaster();
	private readonly pointer = new THREE.Vector2();

	// Label
	private readonly startedAt = performance.now();
	private settled = false;
	private readonly faces = new Map<string, THREE.CanvasTexture>();
	private readonly tiles: FlipTile[] = [];

	// Polaroids
	private readonly polaroids: HungPolaroid[] = [];
	private hoveredPolaroid = -1;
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

		this.buildTiles();
		this.buildPolaroids();
		this.paintAll(this.startedAt);
		void Promise.all([
			loadImage(PH5_ART_URL),
			loadImage(PH5_CODE_FRONT_URL),
			document.fonts.load(PH5_FONT, 'SONG').catch(() => []),
			document.fonts.load(LABEL_FONT, 'RANDOM').catch(() => []),
		]).then(([art, code]) => {
			if (this.disposed) return;
			this.art = art;
			this.code = code;
			for (const face of this.faces.values()) face.dispose();
			this.faces.clear();
			this.paintAll(performance.now());
			this.requestRender();
		});
	}

	/** Horizontal screen position of the display's middle, -1 at the viewport's left edge and 1 at its right. */
	displayNdcX(camera: THREE.Camera): number {
		const px = PH5_SECTION_PX.left + PH5_DISPLAY.x + (PH5_DISPLAY.cols * PH5_DISPLAY.pitch) / 2;
		const { center } = this.sampler.sampleAtOutwardArc((px * this.faceHeight) / RIBBON_HEIGHT_PX);
		return this.mesh.localToWorld(center.clone()).project(camera).x;
	}

	private get hoverSettling() {
		return WEBRING.some(({ kind }) => this.hoverAmount[kind] !== (kind === this.hovered ? 1 : 0));
	}

	/** Whether a polaroid is still rising, settling or yet to start towards where the hover wants it. */
	private get liftSettling() {
		return this.polaroids.some(
			(p, i) => p.lift !== this.liftTarget(i) || p.liftVel !== 0 || p.sway !== this.swayTarget(i) || p.swayVel !== 0,
		);
	}

	private liftTarget(index: number) {
		const wind = WIND_LIFT_MAX * this.polaroids[index].weight * Math.tanh(Math.abs(this.wind) / WIND_SPEED);
		return (index === this.hoveredPolaroid ? HOVER_LIFT : 0) + wind;
	}

	/** Against the scroll: a strip carried leftward (positive speed) streams the bottoms of the cards to the right. */
	private swayTarget(index: number) {
		return -WIND_SWAY_MAX * this.polaroids[index].weight * Math.tanh(this.wind / WIND_SPEED);
	}

	/** The helix's rotation speed in rad/s, signed: scrolling forward is positive. */
	setWind(radPerSec: number) {
		this.wind = this.reducedMotion ? 0 : radPerSec;
	}

	/** Whether anything is still moving: the text sliding, a flap mid-turn, a polaroid rising or settling, or, while the strip is on screen, the bands, hover or label. */
	get isAnimating() {
		return this.slide !== this.target || (!this.reducedMotion && !this.settled) || (this.onScreen && (!this.reducedMotion || this.hoverSettling)) || this.liftSettling;
	}

	get isVisible() {
		return this.visible;
	}

	/** Tell the overlay whether the strip is on screen; the bands, label and polaroids only move while it is. */
	setOnScreen(onScreen: boolean) {
		this.onScreen = onScreen;
	}

	/**
	 * The text slides in from the left when the song comes into view and out to the right when it leaves. A single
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

	/** Advances everything that moves by one frame (`dt` seconds); true when the texture changed. */
	update(now: number, dt: number): boolean {
		let changed = false;
		if (this.slide !== this.target) {
			const slid = Math.min(now - this.lastTick, 50);
			this.lastTick = now;
			const ms = this.slide < 0 && this.target > this.slide ? SLIDE_IN_MS : SLIDE_OUT_MS;
			const step = slid / ms;
			this.slide = this.target > this.slide
				? Math.min(this.target, this.slide + step)
				: Math.max(this.target, this.slide - step);
			changed = this.applySlide() || changed;
		}
		if (this.onScreen ? this.liftPolaroids(dt) : this.settlePolaroids()) changed = true;
		// Off screen the bands rest, but a flap already in the air keeps falling so it never freezes mid-turn.
		if (this.onScreen && this.scrollBands(dt)) changed = true;
		if ((this.onScreen || !this.settled) && this.flipLabel(now)) changed = true;
		return changed;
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
		this.paintSong();
		return true;
	}

	/** Scrolls the bands down and eases the hover, by `dt` seconds' worth. */
	private scrollBands(dt: number) {
		if (this.reducedMotion && !this.hoverSettling) return false;
		if (!this.reducedMotion) this.offset = (this.offset + dt * SCROLL_PX_PER_SEC) % (BAND_PX * BANDS.length);
		const step = dt / HOVER_SECONDS;
		for (const { kind } of WEBRING) {
			const target = kind === this.hovered ? 1 : 0;
			const amount = this.hoverAmount[kind];
			this.hoverAmount[kind] = amount < target ? Math.min(target, amount + step) : Math.max(target, amount - step);
		}
		this.paintCard();
		return true;
	}

	/** Advances the flaps and repaints the label while any tile is turning (and once more when the last lands). */
	private flipLabel(now: number, force = false) {
		if (this.reducedMotion && !force) return false;
		const flipping = [...PH5_LABEL].some((_, i) => this.tile(i, now).progress !== null);
		if (!force && !flipping && this.settled) return false;
		this.settled = !flipping;
		this.paintLabel(now);
		return true;
	}

	/** One frame of the hover and scroll lift and sway on the polaroids; true when any card moved. */
	private liftPolaroids(dt: number) {
		let changed = false;
		this.polaroids.forEach((p, i) => {
			const lift = this.liftTarget(i);
			const sway = this.swayTarget(i);
			if (p.lift === lift && p.liftVel === 0 && p.sway === sway && p.swayVel === 0) return;
			if (this.reducedMotion) {
				Object.assign(p, { lift, liftVel: 0, sway, swayVel: 0 });
			} else {
				p.liftVel += (-LIFT_OMEGA * LIFT_OMEGA * (p.lift - lift) - 2 * LIFT_ZETA * LIFT_OMEGA * p.liftVel) * dt;
				p.lift = Math.max(0, p.lift + p.liftVel * dt);
				p.swayVel += (-SWAY_OMEGA * SWAY_OMEGA * (p.sway - sway) - 2 * SWAY_ZETA * SWAY_OMEGA * p.swayVel) * dt;
				p.sway += p.swayVel * dt;
				if (Math.abs(p.lift - lift) < LIFT_REST_RAD && Math.abs(p.liftVel) < LIFT_REST_RAD * 10) {
					p.lift = lift;
					p.liftVel = 0;
				}
				if (Math.abs(p.sway - sway) < LIFT_REST_RAD && Math.abs(p.swayVel) < LIFT_REST_RAD * 10) {
					p.sway = sway;
					p.swayVel = 0;
				}
			}
			this.poseHung(p);
			changed = true;
		});
		return changed;
	}

	/** Off screen the cards just lie flat again, so they come back at rest. */
	private settlePolaroids() {
		this.hoveredPolaroid = -1;
		this.wind = 0;
		let changed = false;
		for (const p of this.polaroids) {
			if (p.lift === 0 && p.liftVel === 0 && p.sway === 0 && p.swayVel === 0) continue;
			Object.assign(p, { lift: 0, liftVel: 0, sway: 0, swayVel: 0 });
			this.poseHung(p);
			changed = true;
		}
		return changed;
	}

	/** Puts a polaroid where its lift and sway say: the card and the tape that holds it. */
	private poseHung(p: HungPolaroid) {
		p.swayGroup.rotation.z = -p.sway * p.outward;
		p.leanGroup.rotation.x = -p.lift * p.outward;
		const wpp = this.worldPerPx;
		const position = p.tape.getAttribute('position') as THREE.BufferAttribute;
		const o = p.outward;
		for (let i = 0; i < position.count; i++) {
			const u = p.tapeUv[2 * i];
			const v = p.tapeUv[2 * i + 1];
			// Below the hinge the tape is stuck to the card, so it goes where the card goes; above it, it stays on the ribbon.
			const s = THREE.MathUtils.smoothstep(v, 0, TAPE_FOLD_PX);
			const d = p.sway * s;
			const u2 = u * Math.cos(d) - v * Math.sin(d);
			const v2 = u * Math.sin(d) + v * Math.cos(d);
			if (v2 <= 0) {
				position.setXYZ(i, u2 * wpp, -v2 * wpp, TAPE_LIFT_PX * wpp);
				continue;
			}
			const t = p.lift * s;
			position.setXYZ(
				i,
				u2 * wpp,
				(-v2 * Math.cos(t) + o * TAPE_LIFT_PX * Math.sin(t)) * wpp,
				(o * v2 * Math.sin(t) + TAPE_LIFT_PX * Math.cos(t)) * wpp,
			);
		}
		position.needsUpdate = true;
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

	/** Which webring control is under the pointer, if any; the controls ride along with their scrolling band. */
	hitTest(clientX: number, clientY: number, canvas: HTMLCanvasElement, camera: THREE.Camera, occluders: THREE.Object3D[]) {
		return this.webringAt(this.pick(clientX, clientY, canvas, camera, occluders));
	}

	private webringAt(point: { x: number; y: number } | null) {
		if (!point) return null;
		const { x, y } = point;
		const card = PH5_CARD;
		if (x < card.x || x > card.x + card.size || y < card.y || y > card.y + card.size) return null;
		const local = THREE.MathUtils.euclideanModulo(y - card.y - this.offset, BAND_PX);
		const cx = x - card.x;
		const pad = ICON_PAD_PX;
		const hit = WEBRING.find(
			(c) => cx >= c.x - pad && cx <= c.x + c.size + pad && local >= c.y - pad && local <= c.y + c.size + pad,
		);
		return hit?.kind ?? null;
	}

	/** Like `hitTest`, and also the control the hover effect plays on. */
	hover(clientX: number, clientY: number, canvas: HTMLCanvasElement, camera: THREE.Camera, occluders: THREE.Object3D[]) {
		const point = this.pick(clientX, clientY, canvas, camera, occluders);
		this.hovered = this.webringAt(point);
		this.hoveredPolaroid = point ? this.polaroidAt(point.x, point.y) : -1;
		return this.hovered;
	}

	clearHover() {
		this.hovered = null;
		this.hoveredPolaroid = -1;
	}

	/** Which polaroid a point of the section lies on, or -1: the cards lie on the ribbon, so it is a point in a tilted rectangle. */
	private polaroidAt(x: number, y: number) {
		const { w, h } = PH5_POLAROID;
		return PH5_POLAROIDS.findIndex((card) => {
			const theta = THREE.MathUtils.degToRad(card.angle);
			const dx = x - card.x;
			const dy = y - card.y;
			const u = dx * Math.cos(theta) + dy * Math.sin(theta);
			const v = -dx * Math.sin(theta) + dy * Math.cos(theta);
			return Math.abs(u) <= w / 2 && Math.abs(v) <= h / 2;
		});
	}

	open(kind: Ph5WebringHit) {
		window.location.href = WEBRING.find((c) => c.kind === kind)!.url;
	}

	private paintAll(now: number) {
		this.paintSong();
		this.paintCard();
		this.flipLabel(now, true);
	}

	private paintSong() {
		const { ctx } = this;
		ctx.setTransform(TEXTURE_SCALE, 0, 0, TEXTURE_SCALE, 0, 0);
		ctx.fillStyle = BLACK;
		ctx.fillRect(0, 0, PH5_SONG_PX.width, RIBBON_HEIGHT_PX);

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

	private paintCard() {
		const { ctx } = this;
		const card = PH5_CARD;
		ctx.setTransform(TEXTURE_SCALE, 0, 0, TEXTURE_SCALE, 0, 0);
		ctx.fillStyle = BLACK;
		ctx.fillRect(PH5_SONG_PX.width, 0, LABEL_LEFT - PH5_SONG_PX.width, RIBBON_HEIGHT_PX);

		ctx.save();
		ctx.beginPath();
		ctx.roundRect(card.x, card.y, card.size, card.size, card.radius);
		ctx.clip();
		// Band 0 (slate) starts at the card's top and the offset runs up to a whole cycle, so bands up to a full cycle above it
		// are needed to keep the top of the card covered as everything moves down.
		for (let n = -BANDS.length; n <= Math.ceil(card.size / BAND_PX); n++) {
			const top = card.y + this.offset + n * BAND_PX;
			ctx.fillStyle = BANDS[THREE.MathUtils.euclideanModulo(n, BANDS.length)];
			ctx.fillRect(card.x, top, card.size, BAND_PX + 0.5);
			this.paintWebring(top);
		}
		ctx.restore();
		this.texture.needsUpdate = true;
	}

	private paintWebring(bandTop: number) {
		const { ctx } = this;
		ctx.lineWidth = 3.07692;
		ctx.lineCap = 'round';
		ctx.lineJoin = 'round';
		ctx.strokeStyle = '#fff';
		ctx.fillStyle = '#fff';
		for (const { kind, x, y } of WEBRING) {
			ctx.save();
			const t = this.hoverAmount[kind];
			const eased = t * t * (3 - 2 * t);
			ctx.translate(PH5_CARD.x + x, bandTop + y);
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

	/** A card spanning y0..y1 up from its hinge (world units), its texture running from v0 at y0 to v1 at y1. */
	private card(y0: number, y1: number, v0: number, v1: number, mirror = false) {
		const w = (PH5_TILE.w - 2 * PH5_TILE.border) * this.worldPerPx;
		const geometry = new THREE.PlaneGeometry(w, y1 - y0);
		geometry.translate(0, (y0 + y1) / 2, 0);
		const position = geometry.getAttribute('position');
		const uv = geometry.getAttribute('uv');
		for (let i = 0; i < position.count; i++) {
			uv.setY(i, position.getY(i) > (y0 + y1) / 2 ? v1 : v0);
			if (mirror) uv.setX(i, 1 - uv.getX(i));
		}
		this.geometries.push(geometry);
		return geometry;
	}

	/**
	 * One flap per tile, hinged across the middle of the tile. Its front shows the old top half; its back, the new bottom
	 * half. Turned about the vertical axis and then folded over, the back would end up rotated half a turn, so it is mapped
	 * the other way round: hinge at the middle, free edge at the tile's bottom.
	 */
	private buildTiles() {
		const halfH = ((PH5_TILE.h - 2 * PH5_TILE.border) / 2) * this.worldPerPx;
		const front = this.card(0, halfH, 0.5, 1);
		const back = this.card(0, halfH, 0.5, 0, true);
		const material = () => new THREE.MeshBasicMaterial({ map: this.face(' '), toneMapped: false });
		const mid = PH5_LABEL_ORIGIN.y + PH5_TILE.h / 2;
		for (let i = 0; i < PH5_LABEL.length; i++) {
			const cx = PH5_LABEL_ORIGIN.x + i * TILE_PITCH + PH5_TILE.w / 2;
			const { anchor, outward } = this.anchorAt(cx, mid, HINGE_DEPTH);
			const pivot = new THREE.Group();
			const flapFront = new THREE.Mesh(front, material());
			const flapRear = new THREE.Mesh(back, material());
			flapRear.rotation.y = Math.PI;
			pivot.add(flapFront, flapRear);
			pivot.visible = false;
			anchor.add(pivot);
			this.tiles.push({ pivot, flapFront, flapRear, swing: outward });
		}
	}

	/**
	 * Each polaroid hangs from its tape: the hinge is the middle of the card's top edge, the card tilts in the plane of the
	 * ribbon as in Figma and leans its bottom out of it. The cards are whole, so they hang past the ribbon's bottom edge.
	 * The tape bends over the hinge, flat on the ribbon above it and flat on the card below.
	 */
	private buildPolaroids() {
		const { w, h, border, tape } = PH5_POLAROID;
		const wpp = this.worldPerPx;

		const cardCanvas = document.createElement('canvas');
		cardCanvas.width = w * POLAROID_SCALE;
		cardCanvas.height = h * POLAROID_SCALE;
		const cctx = cardCanvas.getContext('2d')!;
		cctx.scale(POLAROID_SCALE, POLAROID_SCALE);
		cctx.fillStyle = BLACK;
		cctx.fillRect(0, 0, w, h);
		cctx.fillStyle = '#fff';
		cctx.fillRect(border, border, w - 2 * border, h - 2 * border);
		cctx.fillStyle = PHOTO_COLOR;
		cctx.fillRect(PH5_POLAROID.photo.x, PH5_POLAROID.photo.y, PH5_POLAROID.photo.w, PH5_POLAROID.photo.h);
		const cardMap = this.texture3d(cardCanvas);

		const tapeCanvas = document.createElement('canvas');
		tapeCanvas.width = Math.round(tape.w * TAPE_SCALE);
		tapeCanvas.height = Math.round(tape.h * TAPE_SCALE);
		const tctx = tapeCanvas.getContext('2d')!;
		tctx.scale(tapeCanvas.width / tape.w, tapeCanvas.height / tape.h);
		tctx.fillStyle = TAPE_COLOR;
		tctx.fillRect(0, 0, tape.w, tape.h);
		tctx.lineWidth = border;
		tctx.strokeStyle = BLACK;
		tctx.strokeRect(border / 2, border / 2, tape.w - border, tape.h - border);
		const tapeMap = this.texture3d(tapeCanvas);

		const frontMaterial = this.material(new THREE.MeshBasicMaterial({ map: cardMap, side: THREE.FrontSide, toneMapped: false }));
		const backMaterial = this.material(new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.BackSide, toneMapped: false }));
		const tapeMaterial = this.material(
			new THREE.MeshBasicMaterial({
				map: tapeMap,
				transparent: true,
				depthWrite: false,
				side: THREE.DoubleSide,
				toneMapped: false,
			}),
		);

		for (const [index, { x, y, angle, tape: tapeSpec }] of PH5_POLAROIDS.entries()) {
			const theta = THREE.MathUtils.degToRad(angle);
			// The middle of the card's top edge, in the section.
			const hingeX = x + (h / 2) * Math.sin(theta);
			const hingeY = y - (h / 2) * Math.cos(theta);
			const { anchor, outward } = this.anchorAt(hingeX, hingeY, HINGE_DEPTH);

			// Tilted in the plane of the ribbon as in Figma; the sway then swings the card about the hinge in that plane and
			// the lean lifts its bottom out of it.
			const plane = new THREE.Group();
			plane.rotation.z = -theta * outward;
			anchor.add(plane);
			const swayGroup = new THREE.Group();
			plane.add(swayGroup);
			const leanGroup = new THREE.Group();
			swayGroup.add(leanGroup);

			// The card as a quad, (u across, v down from the hinge), its texture running over the whole of it.
			const geometry = new THREE.BufferGeometry();
			geometry.setAttribute(
				'position',
				new THREE.Float32BufferAttribute(
					[-w / 2, 0, 0, -w / 2, -h, 0, w / 2, -h, 0, w / 2, 0, 0].map((n) => n * wpp),
					3,
				),
			);
			geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 1, 1], 2));
			geometry.setIndex([0, 1, 2, 0, 2, 3]);
			this.geometries.push(geometry);
			leanGroup.add(new THREE.Mesh(geometry, frontMaterial), new THREE.Mesh(geometry, backMaterial));

			// The tape, centred (u, v) on the card, in its own tilt. Its positions are written by `poseHung`, since they
			// follow the card as it moves.
			const phi = THREE.MathUtils.degToRad(tapeSpec.angle);
			const cu = tapeSpec.x;
			const cv = tapeSpec.y + h / 2;
			const tapeUv: number[] = [];
			const uvs: number[] = [];
			for (let j = 0; j <= TAPE_GRID.v; j++) {
				for (let i = 0; i <= TAPE_GRID.u; i++) {
					const a = (i / TAPE_GRID.u - 0.5) * tape.w;
					const b = (j / TAPE_GRID.v - 0.5) * tape.h;
					tapeUv.push(cu + a * Math.cos(phi) - b * Math.sin(phi), cv + a * Math.sin(phi) + b * Math.cos(phi));
					uvs.push(i / TAPE_GRID.u, 1 - j / TAPE_GRID.v);
				}
			}
			const tapeIndex: number[] = [];
			const row = TAPE_GRID.u + 1;
			for (let j = 0; j < TAPE_GRID.v; j++) {
				for (let i = 0; i < TAPE_GRID.u; i++) {
					const p = j * row + i;
					tapeIndex.push(p, p + row, p + 1, p + 1, p + row, p + row + 1);
				}
			}
			const tapeGeometry = new THREE.BufferGeometry();
			tapeGeometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((uvs.length / 2) * 3), 3));
			tapeGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
			tapeGeometry.setIndex(tapeIndex);
			this.geometries.push(tapeGeometry);
			const tapeMesh = new THREE.Mesh(tapeGeometry, tapeMaterial);
			tapeMesh.renderOrder = 1;
			plane.add(tapeMesh);

			const hung: HungPolaroid = {
				swayGroup,
				leanGroup,
				tape: tapeGeometry,
				tapeUv: new Float32Array(tapeUv),
				outward,
				weight: WIND_WEIGHTS[index % WIND_WEIGHTS.length],
				lift: 0,
				liftVel: 0,
				sway: 0,
				swayVel: 0,
			};
			this.poseHung(hung);
			this.polaroids.push(hung);
		}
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

	private face(glyph: string) {
		let texture = this.faces.get(glyph);
		if (texture) return texture;
		const w = PH5_TILE.w - 2 * PH5_TILE.border;
		const h = PH5_TILE.h - 2 * PH5_TILE.border;
		const canvas = document.createElement('canvas');
		canvas.width = Math.round(w * FACE_SCALE);
		canvas.height = Math.round(h * FACE_SCALE);
		const ctx = canvas.getContext('2d')!;
		ctx.scale(FACE_SCALE, FACE_SCALE);
		ctx.fillStyle = BLACK;
		ctx.fillRect(0, 0, w, h);
		if (glyph !== ' ') {
			ctx.font = LABEL_FONT;
			ctx.textAlign = 'center';
			ctx.textBaseline = 'alphabetic';
			ctx.fillStyle = '#fff';
			ctx.fillText(glyph, w / 2, h / 2 + (29.053 * LABEL_CAP_RATIO) / 2);
		}
		texture = new THREE.CanvasTexture(canvas);
		texture.colorSpace = THREE.SRGBColorSpace;
		texture.minFilter = THREE.LinearFilter;
		texture.generateMipmaps = false;
		this.faces.set(glyph, texture);
		return texture;
	}

	/** The glyph the tile's flap is leaving and arriving at, and how far through that flip it is, 0 to 1 (null when at rest). */
	private tile(index: number, now: number) {
		const elapsed = now - this.startedAt - HOLD_MS - index * STAGGER_MS;
		if (elapsed < 0 || this.reducedMotion) {
			return { from: PH5_LABELS[0][index], to: PH5_LABELS[0][index], progress: null };
		}
		const cycle = Math.floor(elapsed / CYCLE_MS);
		const local = elapsed - cycle * CYCLE_MS;
		const start = WHEEL.indexOf(PH5_LABELS[cycle % 2][index]);
		const to = PH5_LABELS[(cycle + 1) % 2][index];
		const steps = (WHEEL.indexOf(to) - start + WHEEL.length) % WHEEL.length;
		const step = Math.floor(local / STEP_MS);
		if (step >= steps) return { from: to, to, progress: null };
		return {
			from: WHEEL[(start + step) % WHEEL.length],
			to: WHEEL[(start + step + 1) % WHEEL.length],
			progress: (local - step * STEP_MS) / STEP_MS,
		};
	}

	private paintLabel(now: number) {
		const { ctx } = this;
		ctx.setTransform(TEXTURE_SCALE, 0, 0, TEXTURE_SCALE, 0, 0);
		ctx.fillStyle = BLACK;
		ctx.fillRect(LABEL_LEFT, 0, PH5_SECTION_PX.width - LABEL_LEFT, RIBBON_HEIGHT_PX);

		const border = PH5_TILE.border;
		const innerW = PH5_TILE.w - 2 * border;
		const halfH = (PH5_TILE.h - 2 * border) / 2;
		ctx.lineWidth = border;
		ctx.strokeStyle = PH5_TILE.color;
		[...PH5_LABEL].forEach((_, i) => {
			const { from, to, progress } = this.tile(i, now);
			const left = PH5_LABEL_ORIGIN.x + i * TILE_PITCH;
			const top = PH5_LABEL_ORIGIN.y;
			// What the tile shows under the flap: the new top half and the old bottom half (the same glyph at rest).
			const upper = (this.face(to).image as HTMLCanvasElement);
			const lower = (this.face(progress === null ? to : from).image as HTMLCanvasElement);
			const sh = upper.height / 2;
			ctx.drawImage(upper, 0, 0, upper.width, sh, left + border, top + border, innerW, halfH);
			ctx.drawImage(lower, 0, sh, lower.width, sh, left + border, top + border + halfH, innerW, halfH);
			ctx.beginPath();
			ctx.roundRect(left + border / 2, top + border / 2, PH5_TILE.w - border, PH5_TILE.h - border, PH5_TILE.radius);
			ctx.stroke();

			const tile = this.tiles[i];
			tile.pivot.visible = progress !== null;
			if (progress === null) return;
			// The card falls out of the spiral: its top edge arcs up and over toward the viewer until it lies on the lower half.
			const angle = progress * Math.PI;
			const shade = 1 - 0.5 * Math.sin(angle);
			tile.pivot.rotation.x = angle * tile.swing;
			const front = tile.flapFront.material as THREE.MeshBasicMaterial;
			const rear = tile.flapRear.material as THREE.MeshBasicMaterial;
			front.map = this.face(from);
			rear.map = this.face(to);
			front.color.setScalar(shade);
			rear.color.setScalar(shade);
		});
		this.texture.needsUpdate = true;
	}

	dispose() {
		this.disposed = true;
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
		this.texture.dispose();
		for (const face of this.faces.values()) face.dispose();
		for (const geometry of this.geometries) geometry.dispose();
		for (const material of this.materials) material.dispose();
		for (const texture of this.textures) texture.dispose();
		for (const { flapFront, flapRear } of this.tiles) {
			(flapFront.material as THREE.Material).dispose();
			(flapRear.material as THREE.Material).dispose();
		}
	}
}
