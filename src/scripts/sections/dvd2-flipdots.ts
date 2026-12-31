import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SHOW_ALL_PROJECTS } from '../../lib/flags';
import { PROJECT_MOSAIC_MASKS_GLSL, type ProjectMaskUniforms } from '../horizons-mask';
import { PH3_SECTION_PX } from './ph3-cards';
import { PH4_FULL_WIDTH_PX } from './ph4-bento';
import { buildRibbonStripGeometry, RIBBON_HEIGHT_PX, type OutwardSurfaceSampler } from '../ribbon-content';

// Figma DVD2 51:7904: a flip-dot display (mask 51:7907) beside three colour swatches (58:8198).
// The swatches are painted on the strip; the dots are real discs that turn about their vertical diameters, which lie
// on the spiral's surface: midway through a flip a disc stands edge-on, half out of the face and half into it. So it
// never clips the spiral, each dot has a round opening in the face and a shallow dark pocket behind it. A disc turning
// about a diameter sweeps a ball that meets the face exactly at its own footprint, so at rest the disc plugs its
// opening. The pockets are black like the face, so the openings never show.

const TEXTURE_SCALE = 2;
const COLORS = ['#f8bdaf', '#eb8996', '#4f7995'] as const; // C1 peach, C2 pink, C3 slate
/** A hex colour as a raw sRGB vector (a THREE.Color in a ShaderMaterial comes out dark). */
const srgbVector = (hex: string) => new THREE.Vector3(...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255));
/** COLORS then the dark grey off face. */
const DISC_COLORS = [...COLORS, '#1c1c1c'].map(srgbVector);
const DISC_THICKNESS_PX = 2;
/** The openings reach this far past a disc's edge, enough to clear its rim's corners as it turns. */
const HOLE_MARGIN_PX = 0.4;
const HOLE_RADIUS_PX = Math.hypot(10.275, DISC_THICKNESS_PX / 2) + HOLE_MARGIN_PX;
/** Past the disc's radius, so its inner half never reaches the pocket's back. */
const POCKET_DEPTH_PX = 13;
const POCKET_SIDES = 40;
// The pocket's wall reaches a little past the opening and starts a little in front of the face (still behind the
// strip), so no crack between them lets the ribbon's white inside show at the opening's edge.
const POCKET_OVERLAP_PX = 0.25;
const POCKET_LIP_PX = 0.1;
/** The disc's rim, whatever its faces show. */
const DISC_RIM_COLOR = srgbVector('#1c1c1c');
/** A black ring around the outside of each face. */
const DISC_BORDER_PX = 1;
// Zoomed out (the outro), the dots get small enough that the openings' edges leak the ribbon's white inside (the face
// is cut per pixel, the pockets per sample) and the discs beat against the pixel grid: a grey lattice. Below
// FAR_CELL_PX screen px per dot the discs and openings step aside and the strip draws the dots itself, each fading to
// its average colour as it shrinks, the way PH5's LEDs do.
const FAR_CELL_PX = 10;
// Both shaders measure pitch at the same depth. A rotating face's projected width
// collapses mid-turn even when the grid itself is still close to the camera.
const GRID_SCALE_GLSL = /* glsl */ `
	uniform float uPitchScale;
	bool distantGrid() {
		return uPitchScale * gl_FragCoord.w < ${FAR_CELL_PX.toFixed(1)};
	}
`;
// The selector leads the section, with a 16px gap before the dots.
export const DVD2_SWATCH_X = 8;
const SWATCH_W = 50;
const SWATCH_DOT_GAP = 16;
const FIGMA_COLS = 59;
const FIGMA_PITCH = 27.7447;
/** HIDE-ALL-PROJECTS: while PH4 is hidden the display fills its room too: more columns, with the pitch opened a hair (0.1px) to land on the exact width.
 * To revert, go back to cols: 59, pitch: 27.7447, y: 4.266 + 12.5 and SWEEP_LINES = 4. */
export const DVD2_EXTRA_PX = SHOW_ALL_PROJECTS ? 0 : PH4_FULL_WIDTH_PX;
const COLS = FIGMA_COLS + Math.floor(DVD2_EXTRA_PX / FIGMA_PITCH);
const PITCH = ((FIGMA_COLS - 1) * FIGMA_PITCH + DVD2_EXTRA_PX) / (COLS - 1);
export const DVD2_GRID = { cols: COLS, rows: 7, pitch: PITCH, x: DVD2_SWATCH_X + SWATCH_W + SWATCH_DOT_GAP + 10.275, y: 4.266 + 12.5 - 3 * (PITCH - FIGMA_PITCH), radius: 10.275 } as const;
/**
 * GLSL: whether a point (px along the ribbon, px down from its top) falls in one of the dots' openings. uDvd2Holes is
 * the first column's x, the column pitch (negative when the columns run backwards), the first row's y and the row
 * pitch; uDvd2HoleCount is the columns, rows and the openings' radius (no openings while it is zero).
 */
export const DVD2_HOLES_GLSL = /* glsl */ `
	uniform vec4 uDvd2Holes;
	uniform vec3 uDvd2HoleCount;
	bool inDvd2Hole(vec2 px) {
		vec2 cell = (px - uDvd2Holes.xz) / uDvd2Holes.yw;
		vec2 k = floor(cell + 0.5);
		if (any(lessThan(k, vec2(0.0))) || any(greaterThanEqual(k, uDvd2HoleCount.xy))) return false;
		vec2 d = (cell - k) * abs(uDvd2Holes.yw);
		return dot(d, d) < uDvd2HoleCount.z * uDvd2HoleCount.z;
	}
`;
/** Black margin after the last dot; PH5's own 8px inset makes the visible gap 16px. */
const END_MARGIN_PX = 8;
export const DVD2_SECTION_PX = {
	left: PH3_SECTION_PX.right,
	width: DVD2_GRID.x + (DVD2_GRID.cols - 1) * DVD2_GRID.pitch + DVD2_GRID.radius + END_MARGIN_PX,
} as const;
// The selected swatch is the tall one; the others stay short (Figma 58:8198).
const SWATCH = { x: DVD2_SWATCH_X, w: SWATCH_W, top: 8, gap: 7.871, selectedH: 109.219, restH: 29.519, radius: 4 } as const;
const SWATCH_SLIDE_MS = 240;
export const DVD2_BACKSIDE_SWATCHES = [
	{ y: 8, h: 55.09 },
	{ y: 71.904, h: 56.192 },
	{ y: 136.91, h: 55.09 },
] as const;
const FLIP_MS = 260;
// A dot's flip to or from black, started by the scroll-driven wave front reaching it and always played out in full.
const BLACK_FLIP_MS = 300;
// Aim to finish a turn within 14 columns of travel, leaving at least four frames on fast scrolls.
const BLACK_LAG_DOTS = 14;
const BLACK_MIN_MS = 90;
// Where the blackout front rests once the user takes over: the middle row black for its last two dots.
const SETTLED_BLACKOUT_FRONT = 4.5;
const SWEEP_DOTS_PER_SEC = 10;
const MAX_SWEEP_LINES_PER_FRAME = 12;
// Chevrons sweeping at once, evenly spread along the grid: 4 across Figma's 59 columns.
const SWEEP_LINES = Math.round(4 * COLS / FIGMA_COLS);
// Each chevron is a gap this many dots wide. The line still moves a dot at a time, but a dot it passes closes to an edge-on
// sliver over one step, holds there and opens over one more, so the gap glides along at full width. The closing and
// opening dots each read as half a gap, so the hold is one step shorter than the width.
// In the black area it shows as one colour band per column.
const SWEEP_LINE_DOTS = 3;
const SWEEP_HOLD_STEPS = SWEEP_LINE_DOTS - 1;
const SWEEP_FLIP_STEPS = SWEEP_HOLD_STEPS + 2;
const SWEEP_FLIP_MS = SWEEP_FLIP_STEPS * 1000 / SWEEP_DOTS_PER_SEC;
// Every wave is chevron shaped: the middle row leads and each row away from it trails by one dot.
const MID_ROW = (DVD2_GRID.rows - 1) / 2;
const chevronOffset = (row: number) => Math.abs(row - MID_ROW);
/** How far the blackout's front travels, in dots: the grid plus the outer rows' trail. */
const BLACKOUT_TRAVEL = DVD2_GRID.cols - 1 + MID_ROW;
/** Where the middle of the blackout's chevron is as it starts and ends, in px from the section's left. */
export const DVD2_FADE_PX = {
	from: DVD2_GRID.x - MID_ROW / 2 * DVD2_GRID.pitch,
	to: DVD2_GRID.x + (BLACKOUT_TRAVEL - MID_ROW / 2) * DVD2_GRID.pitch,
} as const;
/** A sweep flip's half-turns (0-1) after `steps` sweep steps: closing over the first, edge-on, then opening over the last. */
const sweepTurn = (steps: number) =>
	steps < 1 ? easeInOut(steps) / 2 : steps < SWEEP_HOLD_STEPS + 1 ? 0.5 : 0.5 + easeInOut(steps - SWEEP_HOLD_STEPS - 1) / 2;
const DOUBLE_CLICK_MS = 350;
const EXPLOSION_RADIUS_DOTS = 4.5;
const EXPLOSION_RIPPLE_MS = 45;
/** A dot's face: 0-2 index COLORS, BLACK is the dark grey off face. */
const BLACK = 3;
const easeInOut = (t: number) => t * t * (3 - 2 * t);

/**
 * One flip pipeline for every source of flips (reveal, sweep loop, painting, explosion, blackout): a dot
 * only ever turns from `from` to `face`, and a request that arrives mid-flip waits in `pending` until the
 * flip in progress has finished, so flips never cut each other off.
 */
interface Dot {
	face: number;
	from: number;
	/** Infinity parks the dot on `from` until a reveal schedules its flip. */
	flipStart: number;
	dur: number;
	/** A sweep flip, which holds edge-on through the middle of its turn. */
	sweep: boolean;
	pending: { face: number; delay: number; dur: number } | null;
	/** The colour the dot shows when nothing overrides it. */
	base: number;
	/** Taken by the blackout wave. */
	blacked: boolean;
}

type Hit = { kind: 'dot'; col: number; row: number } | { kind: 'swatch'; index: number };

/** A thin disc in world units, its faces along local ±z and its flip axis along local y. */
function buildDiscGeometry(worldPerPx: number) {
	const geometry = new THREE.CylinderGeometry(DVD2_GRID.radius * worldPerPx, DVD2_GRID.radius * worldPerPx, DISC_THICKNESS_PX * worldPerPx, 40);
	geometry.rotateX(Math.PI / 2);
	return geometry;
}

/** A dot's pocket in world units: an open-fronted cylinder from the face (z 0) back into the ribbon. */
function buildPocketGeometry(worldPerPx: number) {
	// Wide enough that the flats between the wall's corners clear the round opening.
	const radius = (HOLE_RADIUS_PX / Math.cos(Math.PI / POCKET_SIDES) + POCKET_OVERLAP_PX) * worldPerPx;
	const depth = POCKET_DEPTH_PX * worldPerPx;
	const lip = POCKET_LIP_PX * worldPerPx;
	const walls = new THREE.CylinderGeometry(radius, radius, depth + lip, POCKET_SIDES, 1, true).rotateX(Math.PI / 2).translate(0, 0, (lip - depth) / 2);
	const back = new THREE.CircleGeometry(radius, POCKET_SIDES).translate(0, 0, -depth);
	back.deleteAttribute('uv');
	walls.deleteAttribute('uv');
	const geometry = mergeGeometries([walls, back])!;
	walls.dispose();
	back.dispose();
	return geometry;
}

export class Dvd2FlipDotsOverlay {
	readonly group = new THREE.Group();
	/** The strip behind the dots: black, with the swatches. */
	readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
	private readonly discs: THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
	private readonly pockets: THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
	/** The dots' openings in the ribbon face, for the face's shader (see DVD2_HOLES_GLSL), in px along the ribbon. */
	readonly faceHoles = { grid: new THREE.Vector4(0, 1, 0, 1), count: new THREE.Vector3() };
	/** Per disc: how far it has turned (radians, 0-π), and the faces it turns from and to. */
	private readonly turns = new THREE.InstancedBufferAttribute(new Float32Array(DVD2_GRID.rows * DVD2_GRID.cols), 1).setUsage(THREE.DynamicDrawUsage);
	private readonly faces = new THREE.InstancedBufferAttribute(new Float32Array(DVD2_GRID.rows * DVD2_GRID.cols * 2), 2).setUsage(THREE.DynamicDrawUsage);
	/** Per dot, the colour it shows (dimmed as it turns edge-on), for the strip to draw the dots when they're small. */
	private readonly dotColors = new Uint8Array(DVD2_GRID.rows * DVD2_GRID.cols * 4);
	private readonly dotTexture = new THREE.DataTexture(this.dotColors, DVD2_GRID.cols, DVD2_GRID.rows, THREE.RGBAFormat);
	/** The swatches still need repainting after a slide (its last frame may land short of the end). */
	private stripStale = false;
	private readonly pitchScale = { value: 0 };
	private readonly canvas = document.createElement('canvas');
	private readonly ctx: CanvasRenderingContext2D;
	private readonly texture: THREE.CanvasTexture;
	private readonly raycaster = new THREE.Raycaster();
	private readonly pointer = new THREE.Vector2();
	private readonly dots: Dot[] = [];
	private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	private selected = 0;
	private blackProgress = 0;
	private lastBlackoutAt = -Infinity;
	/** Smoothed speed of the blackout front, in dots per second. */
	private blackFrontSpeed = 0;
	private sweepPhase = 0;
	private looping = false;
	/** Set by the first press on the dots: the sweep and the blackout stop and the display settles as is. */
	private settled = false;
	private lastLoopTime = 0;
	private flipping = 0;
	private painting = false;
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
				this.dots.push({ face: BLACK, from: BLACK, flipStart: -Infinity, dur: FLIP_MS, sweep: false, pending: null, base: color, blacked: true });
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
				uniform sampler2D uDots;
				${GRID_SCALE_GLSL}
				uniform vec2 uSize;
				varying vec2 vUv;
				${PROJECT_MOSAIC_MASKS_GLSL}
				${DVD2_HOLES_GLSL}
				const vec2 GRID = vec2(${DVD2_GRID.cols.toFixed(1)}, ${DVD2_GRID.rows.toFixed(1)});
				const float PITCH = ${DVD2_GRID.pitch.toFixed(4)};
				const float FACE_R = ${(DVD2_GRID.radius - DISC_BORDER_PX).toFixed(4)};
				// How much of a cell a dot's face covers: what the grid averages to once a screen pixel spans the cell.
				const float COVERAGE = ${((Math.PI * (DVD2_GRID.radius - DISC_BORDER_PX) ** 2) / DVD2_GRID.pitch ** 2).toFixed(4)};
				void main() {
					vec2 px = vec2(vUv.x, 1.0 - vUv.y) * uSize;
					// Strip px per screen px (taken before any discard, so the derivatives stay defined).
					float pxRibbon = max(length(dFdx(px)), length(dFdy(px)));
					if (projectMosaicCoverage(gl_FragCoord.xy) > 0.5) discard;
					vec3 color = texture2D(uMap, vUv).rgb;
					if (!distantGrid()) {
						if (inDvd2Hole(px)) discard;
					} else {
						vec2 cell = (px - vec2(${DVD2_GRID.x.toFixed(4)}, ${DVD2_GRID.y.toFixed(4)})) / PITCH;
						vec2 k = floor(cell + 0.5);
						if (all(greaterThanEqual(k, vec2(0.0))) && all(lessThan(k, GRID))) {
							vec3 dotColor = texture2D(uDots, (k + 0.5) / GRID).rgb;
							float dist = length(cell - k) * PITCH;
							float aa = max(pxRibbon * 0.6, 0.05);
							float dot = 1.0 - smoothstep(FACE_R - aa, FACE_R + aa, dist);
							dot = mix(dot, COVERAGE, smoothstep(0.25, 0.5, pxRibbon / PITCH));
							color = mix(color, dotColor, dot);
						}
					}
					gl_FragColor = vec4(color, 1.0);
				}
			`,
			uniforms: {
				uMap: { value: this.texture },
				uDots: { value: this.dotTexture },
				uPitchScale: this.pitchScale,
				uSize: { value: new THREE.Vector2(width, RIBBON_HEIGHT_PX) },
				uDvd2Holes: { value: new THREE.Vector4(DVD2_GRID.x, DVD2_GRID.pitch, DVD2_GRID.y, DVD2_GRID.pitch) },
				uDvd2HoleCount: { value: new THREE.Vector3(DVD2_GRID.cols, DVD2_GRID.rows, HOLE_RADIUS_PX) },
				...maskUniforms,
			},
			polygonOffset: true,
			polygonOffsetFactor: 1,
			polygonOffsetUnits: 1,
		});
		this.mesh = new THREE.Mesh(geometry, material);
		({ discs: this.discs, pockets: this.pockets } = this.buildDiscs(sampler, radialThickness, faceHeight, maskUniforms));
		this.group.add(this.mesh, this.pockets, this.discs);
		const pitchWorld = DVD2_GRID.pitch * faceHeight / RIBBON_HEIGHT_PX;
		this.mesh.onBeforeRender = this.discs.onBeforeRender = (renderer, _scene, camera) => {
			this.pitchScale.value = pitchWorld * renderer.domElement.height * camera.projectionMatrix.elements[5] / 2;
		};
		const now = performance.now();
		this.paintStrip(now);
		this.paint(now);
	}

	private buildDiscs(sampler: OutwardSurfaceSampler, radialThickness: number, faceHeight: number, maskUniforms: ProjectMaskUniforms) {
		const worldPerPx = faceHeight / RIBBON_HEIGHT_PX;
		const halfA = radialThickness / 2;
		const halfB = faceHeight / 2;
		const { left, width } = DVD2_SECTION_PX;
		const { forwardIsRight } = sampler.sampleAtOutwardArc(left * worldPerPx);
		this.faceHoles.grid.set(left + (forwardIsRight ? DVD2_GRID.x : width - DVD2_GRID.x), forwardIsRight ? DVD2_GRID.pitch : -DVD2_GRID.pitch, DVD2_GRID.y, DVD2_GRID.pitch);
		this.faceHoles.count.set(DVD2_GRID.cols, DVD2_GRID.rows, HOLE_RADIUS_PX);
		// Where a point of the section lands on the ribbon face.
		const point = (xPx: number, yPx: number) => {
			const sample = sampler.sampleAtOutwardArc((left + (forwardIsRight ? xPx : width - xPx)) * worldPerPx);
			return sample.center.clone().addScaledVector(sample.U, halfA).addScaledVector(sample.upDir, halfB - yPx * worldPerPx);
		};
		const material = new THREE.ShaderMaterial({
			// The disc turns aTurn about its vertical diameter, which lies on the face. Its +z face shows aFaces.x (the
			// face it turns from) and its -z face aFaces.y, which faces out once the turn is done.
			vertexShader: /* glsl */ `
				attribute float aTurn;
				attribute vec2 aFaces;
				uniform vec3 uColors[4];
				uniform vec3 uRimColor;
				varying vec3 vColor;
				varying vec2 vFacePos;
				varying float vFace;
				void main() {
					vFacePos = position.xy;
					vFace = abs(normal.z);
					float c = cos(aTurn);
					float s = sin(aTurn);
					vec3 p = vec3(position.x * c + position.z * s, position.y, position.z * c - position.x * s);
					vec3 from = uColors[int(aFaces.x + 0.5)];
					vec3 to = uColors[int(aFaces.y + 0.5)];
					vColor = normal.z > 0.5 ? from : normal.z < -0.5 ? to : uRimColor;
					vec4 view = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
					gl_Position = projectionMatrix * view;
				}
			`,
			fragmentShader: /* glsl */ `
				${GRID_SCALE_GLSL}
				uniform float uRadius;
				uniform float uBorder;
				varying vec3 vColor;
				varying vec2 vFacePos;
				varying float vFace;
				${PROJECT_MOSAIC_MASKS_GLSL}
				void main() {
					// Too small to draw cleanly: the strip draws this dot instead (see FAR_CELL_PX).
					float r = length(vFacePos);
					float aa = fwidth(r) * 0.5;
					if (distantGrid()) discard;
					if (projectMosaicCoverage(gl_FragCoord.xy) > 0.5) discard;
					// Each face's outer ring is black, eased over under a screen pixel.
					float ring = vFace > 0.5 ? smoothstep(uRadius - uBorder - aa, uRadius - uBorder + aa, r) : 0.0;
					gl_FragColor = vec4(vColor * (1.0 - ring), 1.0);
				}
			`,
			uniforms: {
				uColors: { value: DISC_COLORS },
				uPitchScale: this.pitchScale,
				uRadius: { value: DVD2_GRID.radius * worldPerPx },
				uRimColor: { value: DISC_RIM_COLOR },
				uBorder: { value: DISC_BORDER_PX * worldPerPx },
				...maskUniforms,
			},
		});
		const geometry = buildDiscGeometry(worldPerPx);
		geometry.setAttribute('aTurn', this.turns);
		geometry.setAttribute('aFaces', this.faces);
		const discs = new THREE.InstancedMesh(geometry, material, this.dots.length);
		const pocketMaterial = new THREE.ShaderMaterial({
			vertexShader: /* glsl */ `
				void main() {
					gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
				}
			`,
			fragmentShader: /* glsl */ `
				${PROJECT_MOSAIC_MASKS_GLSL}
				void main() {
					if (projectMosaicCoverage(gl_FragCoord.xy) > 0.5) discard;
					gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
				}
			`,
			uniforms: { ...maskUniforms },
			side: THREE.DoubleSide,
		});
		const pockets = new THREE.InstancedMesh(buildPocketGeometry(worldPerPx), pocketMaterial, this.dots.length);
		const anchor = new THREE.Matrix4();
		for (let row = 0; row < DVD2_GRID.rows; row++) {
			for (let col = 0; col < DVD2_GRID.cols; col++) {
				const cx = DVD2_GRID.x + col * DVD2_GRID.pitch;
				const cy = DVD2_GRID.y + row * DVD2_GRID.pitch;
				const right = point(cx + 1, cy).sub(point(cx - 1, cy)).normalize();
				const up = point(cx, cy - 1).sub(point(cx, cy + 1)).normalize();
				up.addScaledVector(right, -up.dot(right)).normalize();
				const out = new THREE.Vector3().crossVectors(right, up).normalize();
				anchor.makeBasis(right, up, out).setPosition(point(cx, cy));
				discs.setMatrixAt(row * DVD2_GRID.cols + col, anchor);
				pockets.setMatrixAt(row * DVD2_GRID.cols + col, anchor);
			}
		}
		return { discs, pockets };
	}

	private flipInProgress(dot: Dot, now: number) {
		return now < dot.flipStart + dot.dur;
	}

	private targetOf(dot: Dot) {
		return dot.pending?.face ?? dot.face;
	}

	private startFlip(dot: Dot, face: number, start: number, dur: number) {
		dot.from = dot.face;
		dot.face = face;
		dot.flipStart = start;
		dot.dur = dur;
		dot.sweep = dur === SWEEP_FLIP_MS;
		dot.pending = null;
	}

	/** Shorten a live turn without changing its angle or compounding speedups on reversals. */
	private hurry(dot: Dot, now: number, duration: number) {
		if (!Number.isFinite(dot.flipStart) || !this.flipInProgress(dot, now)) return;
		const progress = Math.max(0, (now - dot.flipStart) / dot.dur);
		dot.dur = Math.min(dot.dur, duration);
		dot.flipStart = now - progress * dot.dur;
	}

	/** Asks a dot to end up on `face`; mid-flip it finishes the flip it is in first. */
	private flipTo(dot: Dot, face: number, now: number, delay = 0, dur = FLIP_MS) {
		if (this.reducedMotion) {
			Object.assign(dot, { face, from: face, flipStart: -Infinity, pending: null });
			return;
		}
		if (dot.flipStart === Infinity) {
			// Still parked before its reveal: just change where the reveal lands.
			dot.face = face;
			if (dot.from === face) dot.from = (face + 1) % COLORS.length;
			return;
		}
		if (face === this.targetOf(dot)) return;
		if (face === dot.face) {
			dot.pending = null;
			return;
		}
		if (this.flipInProgress(dot, now)) dot.pending = { face, delay, dur };
		else this.startFlip(dot, face, now + delay, dur);
	}

	/** What a dot should be showing: the blackout wins, then its own colour. */
	private desiredFace(dot: Dot) {
		if (dot.blacked) return BLACK;
		return dot.base;
	}

	/** Parks every dot on its back face (a colour other than its own) until the next reveal. */
	private arm() {
		this.dots.forEach((dot) => {
			if (dot.blacked) return;
			dot.pending = null;
			dot.face = dot.base;
			dot.from = (dot.base + 1 + Math.floor(Math.random() * 2)) % COLORS.length;
			dot.flipStart = Infinity;
			dot.dur = FLIP_MS;
			dot.sweep = false;
		});
	}

	/** Flips every parked dot to its colour in a staggered wave travelling right. */
	reveal() {
		const now = performance.now();
		this.dots.forEach((dot, i) => {
			if (dot.flipStart !== Infinity) return;
			const col = i % DVD2_GRID.cols;
			const row = Math.floor(i / DVD2_GRID.cols);
			dot.flipStart = now + col * 14 + chevronOffset(row) * 22 + Math.random() * 90;
		});
		this.paint(now);
		this.requestRender();
	}

	/** Follow the ribbon directly so even a brief pass can cover the full grid. */
	setBlackout(progress: number) {
		if (this.settled) return;
		this.moveBlackout(progress);
	}

	/** Moves the blackout front to `progress` (0-1), flipping every dot it crosses. */
	private moveBlackout(progress: number) {
		const next = THREE.MathUtils.clamp(progress, 0, 1);
		if (next === this.blackProgress) return;
		const travel = BLACKOUT_TRAVEL;
		const now = performance.now();
		const sinceMs = now - this.lastBlackoutAt;
		if (sinceMs > 200 || this.blackProgress < 0) this.blackFrontSpeed = 0;
		else if (sinceMs > 0) {
			const inst = Math.abs(next - this.blackProgress) * travel / sinceMs * 1000;
			this.blackFrontSpeed += (inst - this.blackFrontSpeed) * 0.5;
		}
		this.lastBlackoutAt = now;
		this.blackProgress = next;
		const front = next * travel;
		const frameFloor = sinceMs > 0 && sinceMs < 200 ? 4 * sinceMs : 0;
		const duration = Math.min(BLACK_FLIP_MS, Math.max(BLACK_MIN_MS, frameFloor, 1000 * BLACK_LAG_DOTS / this.blackFrontSpeed));
		this.dots.forEach((dot, i) => {
			const col = i % DVD2_GRID.cols;
			const row = Math.floor(i / DVD2_GRID.cols);
			const black = next === 0 || front < col + chevronOffset(row);
			if (black !== dot.blacked) {
				dot.blacked = black;
				// A scheduled reveal may still be waiting hundreds of ms. Turn directly
				// from the visible face if the blackout reaches it before it starts.
				if (Number.isFinite(dot.flipStart) && dot.flipStart > now) {
					dot.face = dot.from;
					dot.flipStart = -Infinity;
					dot.pending = null;
				}
				this.flipTo(dot, this.desiredFace(dot), now, 0, duration);
			}
			// Keep up if the scroll accelerates after this column was crossed.
			if (dot.from === BLACK || dot.face === BLACK || dot.pending?.face === BLACK) {
				this.hurry(dot, now, duration);
				if (dot.pending) dot.pending.dur = Math.min(dot.pending.dur, duration);
			}
		});
		this.paint(now);
		this.requestRender();
	}

	/** Runs the sweep loop (only while the section is on screen). */
	setLooping(on: boolean) {
		const looping = on && !this.reducedMotion && !this.settled;
		if (looping === this.looping) return;
		this.looping = looping;
		this.lastLoopTime = performance.now();
	}

	/** Several chevrons of colour flips sweep rightward across the dots, looping constantly, one flip per dot per pass. */
	private sweep(now: number) {
		const dt = Math.min(now - this.lastLoopTime, 100);
		this.lastLoopTime = now;
		const before = Math.floor(this.sweepPhase);
		this.sweepPhase += dt / 1000 * SWEEP_DOTS_PER_SEC;
		const after = Math.floor(this.sweepPhase);
		const span = DVD2_GRID.cols + MID_ROW;
		const steps = Math.min(after - before, MAX_SWEEP_LINES_PER_FRAME);
		for (let i = 1; i <= steps; i++) {
			for (let k = 0; k < SWEEP_LINES; k++) {
				const line = (after - steps + i + Math.round(k * span / SWEEP_LINES)) % span;
				const tail = (line - SWEEP_LINE_DOTS + span) % span;
				for (let row = 0; row < DVD2_GRID.rows; row++) {
					const col = line - chevronOffset(row);
					const tailCol = tail - chevronOffset(row);
					if (tailCol >= 0 && tailCol < DVD2_GRID.cols) {
						const tailDot = this.dots[row * DVD2_GRID.cols + tailCol];
						if (tailDot.blacked) this.flipTo(tailDot, BLACK, now);
					}
					if (col < 0 || col >= DVD2_GRID.cols) continue;
					const index = row * DVD2_GRID.cols + col;
					const dot = this.dots[index];
					// In the black area the chevron is a tri-colour band on black rather than a colour change.
					if (dot.blacked) {
						this.flipTo(dot, line % COLORS.length, now);
						continue;
					}
					if (this.flipInProgress(dot, now)) continue;
					dot.base = (dot.base + 1) % COLORS.length;
					this.flipTo(dot, this.desiredFace(dot), now, 0, SWEEP_FLIP_MS);
				}
			}
		}
		if (!steps) return false;
		this.paint(now);
		return true;
	}

	/** Called once the section has scrolled away, so the next scroll-in plays the reveal again. */
	rearm() {
		this.settled = false;
		if (this.painting) return;
		this.arm();
		this.paint(performance.now());
	}

	private swatchSliding(now: number) {
		return !this.reducedMotion && now - this.swatchSlideStart < SWATCH_SLIDE_MS;
	}

	get isAnimating() {
		return this.flipping > 0 || this.looping || this.swatchSliding(performance.now());
	}

	private poseDisc(index: number, dot: Dot, now: number) {
		const progress = this.reducedMotion ? 1 : (now - dot.flipStart) / dot.dur;
		// The disc turns half a revolution about its vertical axis: it stands edge-on through the face midway,
		// then lies back down showing its other face. A black face matches the ground. A sweep flip
		// holds edge-on through the middle of its turn (see SWEEP_LINE_DOTS).
		const t = THREE.MathUtils.clamp(progress, 0, 1);
		const turn = (dot.sweep ? sweepTurn(t * SWEEP_FLIP_STEPS) : easeInOut(t)) * Math.PI;
		this.turns.setX(index, turn);
		this.faces.setXY(index, dot.from, dot.face);
		// What the dot shows face-on, dimmed toward black (the ground) as it turns edge-on.
		const shown = DISC_COLORS[turn < Math.PI / 2 ? dot.from : dot.face];
		const lit = Math.abs(Math.cos(turn));
		const row = Math.floor(index / DVD2_GRID.cols);
		const col = index % DVD2_GRID.cols;
		const texel = (row * DVD2_GRID.cols + col) * 4;
		this.dotColors[texel] = Math.round(shown.x * lit * 255);
		this.dotColors[texel + 1] = Math.round(shown.y * lit * 255);
		this.dotColors[texel + 2] = Math.round(shown.z * lit * 255);
		this.dotColors[texel + 3] = 255;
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

	/** Paints the strip behind the dots: the black ground and the swatches. */
	private paintStrip(now: number) {
		const { ctx } = this;
		const { width } = DVD2_SECTION_PX;
		ctx.setTransform(TEXTURE_SCALE, 0, 0, TEXTURE_SCALE, 0, 0);
		ctx.fillStyle = '#000';
		ctx.fillRect(0, 0, width, RIBBON_HEIGHT_PX);
		this.paintSwatches(now);
		this.texture.needsUpdate = true;
	}

	/** Starts any flips waiting on finished ones and poses every disc for `now`. */
	private paint(now: number) {
		let flipping = 0;
		this.dots.forEach((dot, i) => {
			if (dot.pending && now >= dot.flipStart + dot.dur) {
				this.startFlip(dot, dot.pending.face, now + dot.pending.delay, dot.pending.dur);
			}
			if (Number.isFinite(dot.flipStart) && !this.reducedMotion && this.flipInProgress(dot, now)) flipping++;
			this.poseDisc(i, dot, now);
		});
		this.flipping = flipping;
		this.turns.needsUpdate = true;
		this.faces.needsUpdate = true;
		this.dotTexture.needsUpdate = true;
	}

	/** Advances the sweep loop and repaints while any dot is mid-flip or the swatches slide. */
	update(): boolean {
		const now = performance.now();
		const swept = this.looping && this.sweep(now);
		const sliding = this.swatchSliding(now);
		const restripe = sliding || this.stripStale;
		if (restripe) {
			this.paintStrip(now);
			this.stripStale = sliding;
		}
		if (!this.flipping) return swept || restripe;
		this.paint(now);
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
			this.stripStale = true;
			this.paintStrip(now);
			this.requestRender();
			return true;
		}
		const now = performance.now();
		this.settle(now);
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

	/** Stops the sweep and the blackout, wherever they are, and settles the blackout to a small chevron of black at the right end. */
	private settle(now: number) {
		if (this.settled) return;
		this.settled = true;
		this.looping = false;
		this.dots.forEach((dot) => {
			if (dot.blacked) this.flipTo(dot, BLACK, now);
		});
		this.blackProgress = -1;
		const travel = BLACKOUT_TRAVEL;
		this.moveBlackout((travel - SETTLED_BLACKOUT_FRONT) / travel);
	}

	/** Double click: every dot within a radius flips to the selected colour, rippling out from the centre. */
	private explode(col: number, row: number, now: number) {
		for (let r = 0; r < DVD2_GRID.rows; r++) {
			for (let c = 0; c < DVD2_GRID.cols; c++) {
				const distance = Math.hypot(c - col, r - row);
				if (distance > EXPLOSION_RADIUS_DOTS) continue;
				const dot = this.dots[r * DVD2_GRID.cols + c];
				if (dot.blacked) continue;
				dot.base = this.selected;
				this.flipTo(dot, this.desiredFace(dot), now, distance * EXPLOSION_RIPPLE_MS);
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
		if (dot.blacked) return;
		dot.base = this.selected;
		this.flipTo(dot, this.desiredFace(dot), now);
		this.paint(now);
	}

	dispose() {
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
		this.discs.geometry.dispose();
		this.discs.material.dispose();
		this.pockets.geometry.dispose();
		this.pockets.material.dispose();
		this.texture.dispose();
		this.dotTexture.dispose();
	}
}
