import * as THREE from 'three';
import { PROJECT_MOSAIC_MASKS_GLSL, type ProjectMaskUniforms } from '../horizons-mask';
import { PH5_SECTION_PX } from './ph5';
import { buildRibbonStripGeometry, RIBBON_HEIGHT_PX, type OutwardSurfaceSampler } from '../ribbon-content';

// Figma DVD3A (151:845): a 1703px divider right after PH7, a grid of square bricks on black, each one of Figma's brick
// tiles: pink (151:847), slate (151:852) or peach (the Sample Shutter's front, 156:878), with a 2px black border and an
// arrow in a darker shade of its colour. The bricks are real 3D blocks on the face, with flat #1c1c1c sides.
// Like Figma's bricks, which are windows onto moving colour, they show a roving gradient: pink, slate and peach, over
// and over, in chevron-shaped bands drifting right forever, sharp, so a brick can be split between colours. The
// blocks sit flush except where wave fronts, full-height ridges rolling right, push them out, and where the blocks
// facing the camera rise into a tall chevron ridge that follows the scroll; toward both ends of the strip it all eases down
// to flush. Every brick is a push button.
export const DVD3A_SECTION_PX = { left: PH5_SECTION_PX.left + PH5_SECTION_PX.width, width: 1703 } as const;

const GRID = { x: 4, y: 4, pitch: 32.13, size: 27, border: 2 } as const;
const BRICKS = {
	c: { fill: '#f8bdaf', ink: '#f17b5f' },
	p: { fill: '#eb8996', ink: '#d7132d' },
	b: { fill: '#4f7995', ink: '#00002b' },
} as const;
const KINDS = ['c', 'p', 'b'] as const;
/** The bricks' grid in section px, also for the backside (Figma 205:168: white squares on black behind each brick). */
export const DVD3A_GRID = { x: GRID.x, y: GRID.y, pitch: GRID.pitch, size: GRID.size, cols: 53, rows: 6 } as const;
// The arrow: Allo at 24px, centred on the brick 1px right of its middle, as Figma sets it.
const ARROW_FONT = '500 24px "Allo About", -apple-system, BlinkMacSystemFont, sans-serif';
const ARROW_DX = 1;
/**
 * Texture px per brick px on the face's mask: green inside the black border, red where the arrow is (the shader
 * colours them with the gradient).
 */
const FACE_SCALE = 6;

/** A fixed random value per brick, 0 to 1. */
const brickHash = (col: number, row: number) => {
	let h = Math.imul(col, 374761393) + Math.imul(row, 668265263);
	h = Math.imul(h ^ (h >>> 13), 1274126177);
	return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
// The gradient: one cycle (pink, slate, peach, left to right) every CYCLE_PX, rushing right at SPEED px/s, in bands
// shaped like Figma's chevron (216:530), a ">" whose arms run SLOPE px across for every px up or down from the middle
// row. It's sharp: every point takes whichever of the three colours it's nearest, so a brick can be split between them.
const GRADIENT = { cyclePx: 450, speed: 120, slope: 121 / 106.5 } as const;
// Every brick is a push button: pressed, it sinks to flush (its face dimmed by PRESS_DIM) and, let go, springs back
// out with a little overshoot (a spring of STIFFNESS and DAMPING, per second squared and per second).
const BUTTON = { pressDim: 0.18, stiffness: 900, damping: 34 } as const;
/**
 * GLSL: where a point (section px) sits on the gradient, in bands, unwrapped: its band (pink, slate, peach, over and
 * over) is the floor of it, mod 3 (uGradient.z: how far it has slid, in cycles).
 */
const GRADIENT_GLSL = /* glsl */ `
	uniform vec4 uGradient;
	float gradientBands(vec2 at) {
		// Along the chevrons: each band's arms trail back from its point on the middle row.
		float along = at.x + ${GRADIENT.slope.toFixed(4)} * abs(at.y - ${(RIBBON_HEIGHT_PX / 2).toFixed(1)});
		return (along / ${GRADIENT.cyclePx.toFixed(1)} + uGradient.z) * 3.0;
	}
`;
/** A seeded random value, 0 to 1, for the I'th of something, SALT telling its draws apart. */
const seeded = (i: number, salt: number) => brickHash(i * 7 + 3, salt + 101);
const lerp = ([a, b]: readonly [number, number], t: number) => a + (b - a) * t;
// The small peaks: wave fronts, each a ridge the strip's full height, rolling right together at SPEED px/s. Along the
// strip each is a crest WIDTH px long and HEIGHT px tall, shaped like Figma's curve (208:208): a long easing rise to a
// pointed top, then a short steep drop that leads, like a wave's front. They're spaced evenly round a loop
// BUMP_LOOP_PX long, never overlapping (so their heights never add and part), and SPEED keeps each frame's step to
// well under a brick, so every block follows the curve smoothly; sizes drawn at random, seeded.
const BUMP_LOOP_PX = 2500;
const BUMP_FIELD = { count: 4, width: [440, 580], height: [8, 13], speed: 180 } as const;
// Each row of bricks takes the fronts a little differently: lagging by up to LAG_PX behind or ahead, and standing out
// SCALE times as far, both drifting over their own DRIFT_S seconds; drawn at random per row, seeded.
const ROW_VARIANCE = { lagPx: 70, scale: [0.6, 1.3], driftS: [4, 9] } as const;
const ROWS = Array.from({ length: DVD3A_GRID.rows }, (_, row) => ({
	lagPhase: 2 * Math.PI * brickHash(row, 301),
	scalePhase: 2 * Math.PI * brickHash(row, 302),
	driftS: lerp(ROW_VARIANCE.driftS, brickHash(row, 303)),
}));
const BUMPS = Array.from({ length: BUMP_FIELD.count }, (_, i) => ({
	x: i * (BUMP_LOOP_PX / BUMP_FIELD.count),
	width: lerp(BUMP_FIELD.width, seeded(i, 22)),
	height: lerp(BUMP_FIELD.height, seeded(i, 23)),
	speed: BUMP_FIELD.speed,
}));
/** How far the crest's sharp top is rounded off, in steps of BUMP_PROFILE (a Gaussian blur's sigma). */
const BUMP_SOFTEN = 2.5;
/**
 * The crest's height (0 to 1) at even steps along it, softened by BUMP_SOFTEN, from Figma's path (y down, 107 tall):
 * M0.334 107 C118.834 0.5 181.834 0.5 244.834 0.5 C245.401 53.023 346.195 107.458 356.834 107.
 */
const BUMP_PROFILE = (() => {
	const curves = [
		[[0.334, 107], [118.834, 0.5], [181.834, 0.5], [244.834, 0.5]],
		[[244.834, 0.5], [245.401, 53.023], [346.195, 107.458], [356.834, 107]],
	];
	const points: [number, number][] = [];
	for (const [a, b, c, d] of curves) {
		for (let k = 0; k <= 200; k++) {
			const t = k / 200, u = 1 - t;
			const at = (i: 0 | 1) => u * u * u * a[i] + 3 * u * u * t * b[i] + 3 * u * t * t * c[i] + t * t * t * d[i];
			points.push([at(0), at(1)]);
		}
	}
	const [x0, x1] = [points[0][0], points[points.length - 1][0]];
	const raw = Array.from({ length: 48 }, (_, i) => {
		const x = x0 + ((x1 - x0) * i) / 47;
		const j = Math.max(1, points.findIndex(([px]) => px >= x));
		const [[ax, ay], [bx, by]] = [points[j - 1], points[j]];
		const y = bx > ax ? ay + ((by - ay) * (x - ax)) / (bx - ax) : by;
		return Math.max(0, 1 - (y - 0.5) / 106.5);
	});
	// Blurred (past the ends it's flat ground), then scaled back up so the top is 1 again.
	const reach = Math.ceil(BUMP_SOFTEN * 3);
	const soft = raw.map((_, i) => {
		let sum = 0, weights = 0;
		for (let k = -reach; k <= reach; k++) {
			const w = Math.exp(-0.5 * (k / BUMP_SOFTEN) ** 2);
			sum += w * (raw[i + k] ?? 0);
			weights += w;
		}
		return sum / weights;
	});
	const top = Math.max(...soft);
	return soft.map((h) => h / top);
})();
// The camera's peak: a chevron ridge pointing right, its tip on the block facing the camera and its arms swept back
// SLOPE px along the strip per px up or down it (steeper than the gradient's bands, so the V reads across just six
// rows). Across the ridge it's pointed: PEAK_MAX px tall on the crease, falling away as the square of the distance to
// nothing HALF_WIDTH px off it.
const EXTRUDE = { peakMax: 170 } as const;
const PEAK = { halfWidth: 360, slope: 1.6 } as const;
/** Toward the strip's left and right ends every block eases down to flush, over its last EDGE_FADE_PX px. */
const EDGE_FADE_PX = 260;
const SIDE_COLOR = '#1c1c1c';

/** A hex colour as a raw sRGB vector (a THREE.Color in a ShaderMaterial comes out dark). */
const srgbVector = (hex: string) => new THREE.Vector3(...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255));

export class Dvd3aMosaicOverlay {
	/** The black ground the blocks stand on. */
	readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
	readonly tiles: THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
	private readonly atlas = document.createElement('canvas');
	private readonly atlasTexture: THREE.CanvasTexture;
	private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	private onScreen = false;
	private disposed = false;
	private readonly forwardIsRight: boolean;
	private time = 0;
	private readonly pressAttr: THREE.InstancedBufferAttribute;
	/** Each block's press: where it is, how fast it's moving, and where it's headed (1 held, 0 let go). */
	private readonly press: { at: Float32Array; speed: Float32Array; target: Float32Array };
	private readonly pressing = new Set<number>();
	/** Which block each pointer holds. */
	private readonly held = new Map<number, number>();
	private readonly worldPerPx: number;
	private readonly hitTiles: THREE.InstancedMesh;
	private readonly tilePx: Float32Array;
	private readonly anchors: THREE.Matrix4[] = [];
	private readonly raycaster = new THREE.Raycaster();
	private readonly pointer = new THREE.Vector2();

	constructor(
		sampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
		maskUniforms: ProjectMaskUniforms,
		private readonly requestRender: () => void,
	) {
		const { left, width } = DVD3A_SECTION_PX;
		const worldPerPx = faceHeight / RIBBON_HEIGHT_PX;
		const ground = new THREE.ShaderMaterial({
			vertexShader: /* glsl */ `
				void main() {
					gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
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
			polygonOffset: true,
			polygonOffsetFactor: 1,
			polygonOffsetUnits: 1,
		});
		this.mesh = new THREE.Mesh(buildRibbonStripGeometry(sampler, left, width, radialThickness, faceHeight), ground);

		this.atlas.width = GRID.size * FACE_SCALE;
		this.atlas.height = GRID.size * FACE_SCALE;
		this.atlasTexture = new THREE.CanvasTexture(this.atlas);
		this.atlasTexture.anisotropy = 8;
		this.paintAtlas(false);

		// A block: the brick's square, z from 0 (on the face) to 1 (scaled to its extrusion in the shader).
		const size = GRID.size * worldPerPx;
		const geometry = new THREE.BoxGeometry(size, size, 1).translate(0, 0, 0.5);
		const count = DVD3A_GRID.cols * DVD3A_GRID.rows;
		// Per block: its middle in section px.
		const tileAttr = new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2);
		geometry.setAttribute('aTile', tileAttr);
		// Per block: how far it's pressed in, 0 (out) to 1 (flush).
		this.pressAttr = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
		this.pressAttr.setUsage(THREE.DynamicDrawUsage);
		geometry.setAttribute('aPress', this.pressAttr);
		this.press = { at: new Float32Array(count), speed: new Float32Array(count), target: new Float32Array(count) };
		this.worldPerPx = worldPerPx;
		// The blocks as the pointer finds them: the same boxes, each stretched to its extrusion when hit-tested.
		this.hitTiles = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial(), count);
		this.tilePx = tileAttr.array as Float32Array;
		const material = new THREE.ShaderMaterial({
			vertexShader: /* glsl */ `
				attribute vec2 aTile;
				attribute float aPress;
				varying float vPress;
				uniform float uFocusX;
				${GRADIENT_GLSL}
				uniform vec4 uBumps[${BUMPS.length}];
				uniform vec2 uRows[${DVD3A_GRID.rows}];
				uniform float uBumpProfile[${BUMP_PROFILE.length}];
				uniform float uPeakMax;
				uniform vec3 uPeak;
				uniform float uWorldPerPx;
				varying vec2 vUv;
				varying vec2 vAt;
				varying float vSide;
				void main() {
					// Where this corner of its face is, in section px (the face's v runs up, section px down).
					vAt = aTile + (uv - 0.5) * vec2(${GRID.size.toFixed(1)}, ${(-GRID.size).toFixed(1)});
					// The wave fronts (uBumps: left foot x, unused, width, height in px): Figma's crest along the strip, the
					// same all the way down it.
					// Each row's own lag and scale (uRows).
					int row = int(floor((aTile.y - ${GRID.y.toFixed(1)}) / ${GRID.pitch.toFixed(2)}));
					vec2 rowVariance = uRows[clamp(row, 0, ${DVD3A_GRID.rows - 1})];
					float bumps = 0.0;
					for (int i = 0; i < ${BUMPS.length}; i++) {
						float along = (aTile.x + rowVariance.x - uBumps[i].x) / uBumps[i].z;
						if (along <= 0.0 || along >= 1.0) continue;
						float at = along * ${(BUMP_PROFILE.length - 1).toFixed(1)};
						int k = int(floor(at));
						float crest = mix(uBumpProfile[k], uBumpProfile[min(k + 1, ${BUMP_PROFILE.length - 1})], fract(at));
						bumps += uBumps[i].w * crest;
					}
					bumps *= rowVariance.y;
					// The camera's chevron ridge (uPeak: half width, slope, the strip's middle in px).
					float offRidge = abs(aTile.x - uFocusX + uPeak.y * abs(aTile.y - uPeak.z)) / uPeak.x;
					float peak = pow(max(1.0 - offRidge, 0.0), 2.0);
					// Flush at both ends of the strip, easing up from them.
					float edges = smoothstep(0.0, ${EDGE_FADE_PX.toFixed(1)}, aTile.x) * smoothstep(0.0, ${EDGE_FADE_PX.toFixed(1)}, ${DVD3A_SECTION_PX.width.toFixed(1)} - aTile.x);
					// Pushed in as far as it's pressed (or, springing back past rest, out a little further).
					float depth = (bumps + peak * uPeakMax) * edges * (1.0 - min(aPress, 1.0)) * uWorldPerPx;
					vPress = clamp(aPress, 0.0, 1.0);
					vec3 p = vec3(position.xy, position.z * depth);
					vUv = uv;
					vSide = normal.z > 0.5 ? 0.0 : 1.0;
					gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
				}
			`,
			fragmentShader: /* glsl */ `
				uniform sampler2D uAtlas;
				uniform vec3 uSide;
				uniform vec3 uFills[3];
				uniform vec3 uInks[3];
				${GRADIENT_GLSL}
				varying vec2 vUv;
				varying vec2 vAt;
				varying float vSide;
				varying float vPress;
				${PROJECT_MOSAIC_MASKS_GLSL}
				/** One of COLORS (peach, pink, slate) by band: pink, then slate, then peach. */
				vec3 bandColor(vec3 colors[3], float band) {
					float k = mod(band, 3.0);
					return k < 0.5 ? colors[1] : k < 1.5 ? colors[2] : colors[0];
				}
				/** A face in a fill and ink: its black border, fill and arrow. */
				vec3 face(vec3 fill, vec3 ink) {
					vec2 mask = texture2D(uAtlas, vUv).rg;
					return mix(vec3(0.0), mix(fill, ink, mask.r), mask.g);
				}
				void main() {
					if (projectMosaicCoverage(gl_FragCoord.xy) > 0.5) discard;
					// The gradient here, sharp: its band's colour, stepping to the next over a screen px at the band's edges.
					float bands = gradientBands(vAt);
					float px = max(fwidth(bands), 1e-4);
					float band = floor(bands);
					float f = bands - band;
					float next = f < 0.5 ? band - 1.0 : band + 1.0;
					float toNext = clamp(0.5 - min(f, 1.0 - f) / px, 0.0, 1.0);
					vec3 fill = mix(bandColor(uFills, band), bandColor(uFills, next), toNext);
					vec3 ink = mix(bandColor(uInks, band), bandColor(uInks, next), toNext);
					vec3 color = vSide > 0.5 ? uSide : face(fill, ink) * (1.0 - ${BUTTON.pressDim.toFixed(2)} * vPress);
					gl_FragColor = vec4(color, 1.0);
				}
			`,
			uniforms: {
				uAtlas: { value: this.atlasTexture },
				uFills: { value: KINDS.map((kind) => srgbVector(BRICKS[kind].fill)) },
				uInks: { value: KINDS.map((kind) => srgbVector(BRICKS[kind].ink)) },
				uSide: { value: srgbVector(SIDE_COLOR) },
				uFocusX: { value: -1e4 },
				uGradient: { value: new THREE.Vector4(1, 0, 0, 0) },
				uBumps: { value: BUMPS.map(() => new THREE.Vector4()) },
				uRows: { value: ROWS.map(() => new THREE.Vector2(0, 1)) },
				uBumpProfile: { value: BUMP_PROFILE },
				uPeakMax: { value: EXTRUDE.peakMax },
				uPeak: { value: new THREE.Vector3(PEAK.halfWidth, PEAK.slope, RIBBON_HEIGHT_PX / 2) },
				uWorldPerPx: { value: worldPerPx },
				...maskUniforms,
			},
		});
		this.tiles = new THREE.InstancedMesh(geometry, material, count);
		this.placeGradient();
		// The blocks reach out of the face as they extrude, past what the box's own bounds say.
		this.tiles.frustumCulled = false;

		// Where a point of the section lands on the black ground (which buildRibbonStripGeometry lifts 0.0015 off the
		// face): flush blocks lie on it, and win over it by its polygon offset.
		const halfA = radialThickness / 2 + 0.0015;
		const halfB = faceHeight / 2;
		const { forwardIsRight } = sampler.sampleAtOutwardArc(left * worldPerPx);
		this.forwardIsRight = forwardIsRight;
		const point = (xPx: number, yPx: number) => {
			const sample = sampler.sampleAtOutwardArc((left + (forwardIsRight ? xPx : width - xPx)) * worldPerPx);
			return sample.center.clone().addScaledVector(sample.U, halfA).addScaledVector(sample.upDir, halfB - yPx * worldPerPx);
		};
		const anchor = new THREE.Matrix4();
		for (let row = 0; row < DVD3A_GRID.rows; row++) {
			for (let col = 0; col < DVD3A_GRID.cols; col++) {
				const cx = GRID.x + col * GRID.pitch + GRID.size / 2;
				const cy = GRID.y + row * GRID.pitch + GRID.size / 2;
				const right = point(cx + 1, cy).sub(point(cx - 1, cy)).normalize();
				const up = point(cx, cy - 1).sub(point(cx, cy + 1)).normalize();
				up.addScaledVector(right, -up.dot(right)).normalize();
				const out = new THREE.Vector3().crossVectors(right, up).normalize();
				anchor.makeBasis(right, up, out).setPosition(point(cx, cy));
				const i = row * DVD3A_GRID.cols + col;
				this.tiles.setMatrixAt(i, anchor);
				this.anchors[i] = anchor.clone();
				tileAttr.setXY(i, cx, cy);
			}
		}

		void document.fonts.load(ARROW_FONT, '→').catch(() => []).then(() => {
			if (this.disposed) return;
			this.paintAtlas(true);
			this.requestRender();
		});
	}

	/** The face's mask: black border, green inside it, red-and-green where the arrow is (once the font is in). */
	private paintAtlas(withArrows: boolean) {
		const ctx = this.atlas.getContext('2d')!;
		const { size, border } = GRID;
		ctx.setTransform(FACE_SCALE, 0, 0, FACE_SCALE, 0, 0);
		ctx.fillStyle = '#000';
		ctx.fillRect(0, 0, size, size);
		ctx.fillStyle = '#0f0';
		ctx.fillRect(border, border, size - border * 2, size - border * 2);
		if (withArrows) {
			ctx.font = ARROW_FONT;
			ctx.textAlign = 'center';
			ctx.textBaseline = 'alphabetic';
			// Centres the arrow's own ink on the brick, whatever the font's metrics, then 1px right, as Figma has it.
			const ink = ctx.measureText('→');
			const dx = (ink.actualBoundingBoxLeft - ink.actualBoundingBoxRight) / 2 + ARROW_DX;
			const dy = (ink.actualBoundingBoxAscent - ink.actualBoundingBoxDescent) / 2;
			ctx.fillStyle = '#ff0';
			ctx.fillText('→', size / 2 + dx, size / 2 + dy);
		}
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		this.atlasTexture.needsUpdate = true;
	}

	/** Tell the overlay whether DVD3A is on screen; the gradient only moves while it is. */
	setOnScreen(onScreen: boolean) {
		this.onScreen = onScreen;
	}

	/** Tell the overlay how far (ribbon px) the point facing the camera is past DVD3A's middle; the peak sits there. */
	setFocus(px: number) {
		this.tiles.material.uniforms.uFocusX.value = DVD3A_SECTION_PX.width / 2 + (this.forwardIsRight ? px : -px);
	}

	get isAnimating() {
		return (this.onScreen && !this.reducedMotion) || this.pressing.size > 0;
	}

	/** Moves the gradient and the pressed buttons on by `dt` seconds; true when anything moved. */
	update(dt: number) {
		const springing = this.stepPresses(dt);
		if (!this.onScreen || this.reducedMotion) return springing;
		this.time += dt;
		this.placeGradient();
		return true;
	}

	/** Springs each moving button toward its target; true when any moved. */
	private stepPresses(dt: number) {
		if (this.pressing.size === 0) return false;
		const { at, speed, target } = this.press;
		const { stiffness, damping } = BUTTON;
		// A few small steps a frame, so the spring stays steady at any frame rate.
		const steps = Math.max(1, Math.ceil(Math.min(dt, 0.1) / (1 / 240)));
		const h = Math.min(dt, 0.1) / steps;
		for (const i of this.pressing) {
			for (let k = 0; k < steps; k++) {
				speed[i] += (stiffness * (target[i] - at[i]) - damping * speed[i]) * h;
				at[i] += speed[i] * h;
			}
			if (Math.abs(target[i] - at[i]) < 1e-3 && Math.abs(speed[i]) < 1e-2) {
				at[i] = target[i];
				speed[i] = 0;
				this.pressing.delete(i);
			}
			this.pressAttr.setX(i, at[i]);
		}
		this.pressAttr.needsUpdate = true;
		return true;
	}

	/** A block's extrusion in px, as the vertex shader has it now, pressed as far as it is. */
	private extrusionPx(i: number) {
		const { uniforms } = this.tiles.material;
		const x = this.tilePx[i * 2];
		const y = this.tilePx[i * 2 + 1];
		const row = Math.min(DVD3A_GRID.rows - 1, Math.max(0, Math.floor((y - GRID.y) / GRID.pitch)));
		const rowVariance: THREE.Vector2 = uniforms.uRows.value[row];
		let bumps = 0;
		for (const bump of uniforms.uBumps.value as THREE.Vector4[]) {
			const along = (x + rowVariance.x - bump.x) / bump.z;
			if (along <= 0 || along >= 1) continue;
			const at = along * (BUMP_PROFILE.length - 1);
			const k = Math.floor(at);
			bumps += bump.w * THREE.MathUtils.lerp(BUMP_PROFILE[k], BUMP_PROFILE[Math.min(k + 1, BUMP_PROFILE.length - 1)], at - k);
		}
		bumps *= rowVariance.y;
		const peak: THREE.Vector3 = uniforms.uPeak.value;
		const offRidge = Math.abs(x - uniforms.uFocusX.value + peak.y * Math.abs(y - peak.z)) / peak.x;
		const edges = THREE.MathUtils.smoothstep(x, 0, EDGE_FADE_PX) * THREE.MathUtils.smoothstep(DVD3A_SECTION_PX.width - x, 0, EDGE_FADE_PX);
		const extrusion = (bumps + Math.max(1 - offRidge, 0) ** 2 * uniforms.uPeakMax.value) * edges;
		return extrusion * (1 - Math.min(this.press.at[i], 1));
	}

	/** The block under the pointer (nothing nearer hiding it), or null. */
	hitTest(clientX: number, clientY: number, canvas: HTMLCanvasElement, camera: THREE.Camera, occluders: THREE.Object3D[]) {
		if (!this.onScreen) return null;
		const rect = canvas.getBoundingClientRect();
		if (!rect.width || !rect.height) return null;
		this.pointer.set((clientX - rect.left) / rect.width * 2 - 1, 1 - (clientY - rect.top) / rect.height * 2);
		this.raycaster.setFromCamera(this.pointer, camera);
		// Each box stretched to its extrusion now (at least a sliver, so flush ones can still be found).
		const stretch = new THREE.Matrix4();
		for (let i = 0; i < this.anchors.length; i++) {
			const depth = Math.max(0.5, this.extrusionPx(i)) * this.worldPerPx;
			this.hitTiles.setMatrixAt(i, stretch.makeScale(1, 1, depth).premultiply(this.anchors[i]));
		}
		this.hitTiles.instanceMatrix.needsUpdate = true;
		this.hitTiles.boundingSphere = null;
		this.hitTiles.computeBoundingSphere();
		this.tiles.updateWorldMatrix(true, false);
		this.hitTiles.matrixWorld.copy(this.tiles.matrixWorld);
		const [hit] = this.raycaster.intersectObject(this.hitTiles, false);
		if (!hit || hit.instanceId === undefined) return null;
		const [occluder] = this.raycaster.intersectObjects(occluders, false);
		if (occluder && occluder.distance < hit.distance - 1e-4) return null;
		return hit.instanceId;
	}

	/** Presses the block under the pointer, if any, and holds it till the pointer's let go; true when it did. */
	handlePointerDown(e: PointerEvent, canvas: HTMLCanvasElement, camera: THREE.Camera, occluders: THREE.Object3D[]) {
		if (e.button !== 0) return false;
		const i = this.hitTest(e.clientX, e.clientY, canvas, camera, occluders);
		if (i === null) return false;
		this.held.set(e.pointerId, i);
		this.press.target[i] = 1;
		this.pressing.add(i);
		// (So its let-go still reaches the canvas if it wanders off; not every pointer can be captured.)
		try {
			canvas.setPointerCapture(e.pointerId);
		} catch {}
		this.requestRender();
		return true;
	}

	/** Lets go of the block a pointer held, springing it back out; true when it held one. */
	handlePointerRelease(pointerId: number, canvas: HTMLCanvasElement) {
		const i = this.held.get(pointerId);
		if (i === undefined) return false;
		this.held.delete(pointerId);
		this.press.target[i] = 0;
		this.pressing.add(i);
		if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
		this.requestRender();
		return true;
	}

	/** Moves the gradient and the wave fronts (both right) to where they are at the current time. */
	private placeGradient() {
		const bumps: THREE.Vector4[] = this.tiles.material.uniforms.uBumps.value;
		const t = this.time;
		const slid = THREE.MathUtils.euclideanModulo((-GRADIENT.speed * t) / GRADIENT.cyclePx, 1);
		const { uniforms } = this.tiles.material;
		uniforms.uGradient.value.set(0, 0, slid, 0);
		const rows: THREE.Vector2[] = uniforms.uRows.value;
		const [lo, hi] = ROW_VARIANCE.scale;
		ROWS.forEach(({ lagPhase, scalePhase, driftS }, i) => {
			const w = (2 * Math.PI * t) / driftS;
			rows[i].set(ROW_VARIANCE.lagPx * Math.sin(w + lagPhase), lo + (hi - lo) * (0.5 + 0.5 * Math.sin(w * 0.7 + scalePhase)));
		});
		const margin = Math.max(...BUMPS.map(({ width }) => width)) + ROW_VARIANCE.lagPx;
		BUMPS.forEach(({ x, width, height, speed }, i) => {
			bumps[i].set(THREE.MathUtils.euclideanModulo(x + speed * t, BUMP_LOOP_PX) - margin, 0, width, height);
		});
	}

	dispose() {
		this.disposed = true;
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
		this.tiles.geometry.dispose();
		this.tiles.material.dispose();
		this.tiles.dispose();
		(this.hitTiles.material as THREE.Material).dispose();
		this.hitTiles.dispose();
		this.atlasTexture.dispose();
	}
}
