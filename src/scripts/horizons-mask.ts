import * as THREE from 'three';
import { PROJECT_IDS } from './interface/tooltip-content';

export interface HorizonsMaskUniforms {
	uMaskStartCenter: { value: THREE.Vector2 };
	uMaskCenter: { value: THREE.Vector2 };
	uMaskStartHalfSize: { value: THREE.Vector2 };
	uMaskHalfSize: { value: THREE.Vector2 };
	uMaskPixelSize: { value: number };
	/** Width of the open portal's dithered edge, in mosaic cells. */
	uMaskFeather: { value: number };
	uMaskReveal: { value: number };
	/** How far the mask's edge has spread past the portal's own, in buffer px, on the way into its case study. */
	uMaskSpread: { value: number };
	/** How opaque the wireframe and the header dots are where the portal covers them. */
	uMaskEdgeOpacity: { value: number };
	uMaskHeaderColor: { value: THREE.Color };
	/**
	 * The stretch of ribbon, from `x` to `y` in ribbon px, whose wireframe the portal shows: the near half of its own turn.
	 * Before it only the ribbon's top edge carries on, around the bend and across the back; after it nothing does.
	 */
	uMaskWireframeSpan: { value: THREE.Vector2 };
}

export function createHorizonsMaskUniforms(): HorizonsMaskUniforms {
	return {
		uMaskStartCenter: { value: new THREE.Vector2(-9999, -9999) },
		uMaskCenter: { value: new THREE.Vector2(-9999, -9999) },
		uMaskStartHalfSize: { value: new THREE.Vector2(200, 76) },
		uMaskHalfSize: { value: new THREE.Vector2(448, 254) },
		uMaskPixelSize: { value: 4 },
		uMaskFeather: { value: 11 },
		uMaskReveal: { value: 0 },
		uMaskSpread: { value: 0 },
		uMaskEdgeOpacity: { value: 1 },
		uMaskHeaderColor: { value: new THREE.Color(0x333333) },
		uMaskWireframeSpan: { value: new THREE.Vector2(-1e6, 1e6) },
	};
}

/** Masks the PH4 hover portal can have open at once: one per column, so a fast sweep lets every tile finish closing. */
export const PH4_MASK_COUNT = 5;
const PROJECT_MASK_COUNT = PROJECT_IDS.length + PH4_MASK_COUNT;

export function projectMaskUniform(uniforms: HorizonsMaskUniforms) {
	return {
		startCenter: uniforms.uMaskStartCenter.value,
		center: uniforms.uMaskCenter.value,
		startHalfSize: uniforms.uMaskStartHalfSize.value,
		halfSize: uniforms.uMaskHalfSize.value,
		headerColor: uniforms.uMaskHeaderColor.value,
		get pixelSize() { return uniforms.uMaskPixelSize.value; },
		get feather() { return uniforms.uMaskFeather.value; },
		get reveal() { return uniforms.uMaskReveal.value; },
		get spread() { return uniforms.uMaskSpread.value; },
		get edgeOpacity() { return uniforms.uMaskEdgeOpacity.value; },
		wireframeSpan: uniforms.uMaskWireframeSpan.value,
	};
}

export function createProjectMaskUniforms() {
	return {
		uProjectMasks: {
			value: Array.from({ length: PROJECT_MASK_COUNT }, () => projectMaskUniform(createHorizonsMaskUniforms())),
		},
	};
}

export type ProjectMaskUniforms = ReturnType<typeof createProjectMaskUniforms>;

/** A hover-opened portal shuts if its window turns away from the camera. */
export const portalFacingGate = (facing: number) => THREE.MathUtils.smoothstep(facing, 0.25, 0.45);

/**
 * The reveal that puts the mask at `morph` (0-1) of the way from window to portal. The portals run on a clock with their
 * own easing, so this undoes the shader's smoothstep, which would idle at both ends.
 */
export const revealForMorph = (morph: number) => 0.5 - Math.sin(Math.asin(1 - 2 * morph) / 3);

// Critically damped rates (1/s): moving from the first frame, no overshoot, about 90% there after 3.9 / rate seconds.
const PORTAL_OPEN_RATE = 16;
const PORTAL_CLOSE_RATE = 22;
// Closing aims a little past shut, so the last sparse dither cells clear promptly instead of lingering on the ribbon.
const PORTAL_CLOSE_AIM = -0.04;
/** An open portal holds under the pointer once it is this far open. */
export const PORTAL_HOLD_OPEN = 0.3;

export interface PortalSpring {
	/** How far hovering has morphed the window into the portal, 0-1, and how fast that is changing. */
	open: number;
	openVelocity: number;
}

/** Steps a hover portal (PJ or PH4) towards open or shut; true while it is moving. */
export function stepPortalSpring(spring: PortalSpring, hovered: boolean, dt: number, reducedMotion: boolean): boolean {
	const target = hovered ? 1 : 0;
	if (spring.open === target && spring.openVelocity === 0) return false;
	const rate = hovered ? PORTAL_OPEN_RATE : PORTAL_CLOSE_RATE;
	// Exact step, so it is the same at any frame rate and turns around smoothly when the pointer leaves midway.
	const aim = target || PORTAL_CLOSE_AIM;
	const offset = spring.open - aim;
	const pull = (spring.openVelocity + rate * offset) * dt;
	const decay = Math.exp(-rate * dt);
	spring.open = THREE.MathUtils.clamp(aim + (offset + pull) * decay, 0, 1);
	spring.openVelocity = (spring.openVelocity - rate * pull) * decay;
	if (reducedMotion || Math.abs(spring.open - target) < 0.003) {
		spring.open = target;
		spring.openVelocity = 0;
	}
	return true;
}

/** Each px a mask spreads also widens its dithered edge by this much, so the spread reads as a sweep of dither. */
const SPREAD_FEATHER = 0.15;
const MASK_CORNER = 0.34;
const MASK_WOBBLE = 0.22;

/**
 * Sets how far a portal's mask has spread out over the screen, 0-1. Only its edge moves: the artwork keeps its place and
 * size, with more of its backdrop showing.
 */
export function spreadMask(uniforms: HorizonsMaskUniforms, spread: number, bufW: number, bufH: number) {
	const { x, y } = uniforms.uMaskCenter.value;
	const { x: halfW, y: halfH } = uniforms.uMaskHalfSize.value;
	const cell = uniforms.uMaskPixelSize.value;
	const smaller = Math.min(halfW, halfH);
	const corner = smaller * MASK_CORNER;
	const qx = Math.max(x, bufW - x) - halfW + corner;
	const qy = Math.max(y, bufH - y) - halfH + corner;
	const farthest = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - corner;
	// The same edge as in `mosaicMask`: past the farthest corner even where it wobbles in, its whole dithered band included.
	const inset = smaller * MASK_WOBBLE * 0.5 + cell * (uniforms.uMaskFeather.value * 0.65 + 1);
	const cover = Math.max(0, farthest + inset) / (1 - SPREAD_FEATHER * 0.65);
	uniforms.uMaskSpread.value = spread * cover;
}

/** What a portal's screen planes need past its full size, both sides together, to hold its dithered edge and its spread. */
export const portalMarginPx = ({ uMaskPixelSize, uMaskSpread }: HorizonsMaskUniforms) =>
	uMaskPixelSize.value * 28 + uMaskSpread.value * 2.4;

/** A portal's reveal once its mask is spreading: open however it faces, and even if it wasn't hovered. */
export const spreadReveal = (reveal: number, spread: number) =>
	Math.max(reveal, THREE.MathUtils.smoothstep(spread, 0, 0.35));

/** Overscan bleed (in 950x562 portal design px) painted around project backdrops so parallax never exposes edges. */
export const PORTAL_BG_BLEED_PX = 120;

const _parallaxCamRight = new THREE.Vector3();
/** Horizontal backdrop lag in portal-UV units per sin(azimuth) off dead-center (~10% slower than foreground). */
const PORTAL_BG_PARALLAX_X = 0.12;
/** Vertical lag ratio following the helix pitch slope so the backdrop drifts along the ribbon's scroll diagonal. */
const PORTAL_BG_PARALLAX_Y_RATIO = -0.15;

/** Computes scroll/camera-driven backdrop parallax in portal-UV units (zero when centered in front of the camera). */
export function computePortalBgParallax(
	camera: THREE.Camera,
	worldNormal: THREE.Vector3,
	out: THREE.Vector2,
	reducedMotion = false,
): THREE.Vector2 {
	if (reducedMotion) return out.set(0, 0);
	_parallaxCamRight.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
	// Positive while the project enters from the right, negative as it exits to the left.
	const sinAzimuth = THREE.MathUtils.clamp(worldNormal.dot(_parallaxCamRight), -1, 1);
	const shiftX = -sinAzimuth * PORTAL_BG_PARALLAX_X;
	return out.set(shiftX, shiftX * PORTAL_BG_PARALLAX_Y_RATIO);
}

const _axisPoint = new THREE.Vector3();
const _axisForward = new THREE.Vector3();
/** Clears the back of the coil (radius 7.4, plus its thickness and the camera's tilt). */
const PORTAL_BACKDROP_BEHIND_AXIS = 12;

/**
 * View depth for a portal's backdrop: behind the whole coil, measured from its axis level with `centerLocal`, a point on
 * the ribbon in `mesh`'s frame. Any nearer and the backdrop's depth cuts the ribbon's edges off mid-air where they curve
 * around the back. The wireframe's depth-only occluder still hides the edges behind the ribbon's faces.
 */
export function portalBackdropDepth(camera: THREE.Camera, mesh: THREE.Object3D, centerLocal: THREE.Vector3): number {
	mesh.localToWorld(_axisPoint.set(0, centerLocal.y, 0));
	return _axisPoint.sub(camera.position).dot(camera.getWorldDirection(_axisForward)) + PORTAL_BACKDROP_BEHIND_AXIS;
}

// The pixel mask's building blocks: hash, value noise and the 4x4 Bayer threshold. Also used on their own by the
// snap wave in conical-helix.ts, which dithers on the hand's dot grid instead of screen pixels.
export const MOSAIC_DITHER_GLSL = /* glsl */ `
float horizonsHash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}

float horizonsValueNoise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	float a = horizonsHash21(i);
	float b = horizonsHash21(i + vec2(1.0, 0.0));
	float c = horizonsHash21(i + vec2(0.0, 1.0));
	float d = horizonsHash21(i + vec2(1.0, 1.0));
	return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float horizonsBayer4(vec2 cell) {
	vec2 m = mod(floor(cell), 4.0);
	int x = int(floor(m.x + 0.5));
	int y = int(floor(m.y + 0.5));
	if (x >= 4) x = 0;
	if (y >= 4) y = 0;
	int idx = y * 4 + x;
	if (idx == 0)  return  0.5 / 16.0;
	if (idx == 1)  return  8.5 / 16.0;
	if (idx == 2)  return  2.5 / 16.0;
	if (idx == 3)  return 10.5 / 16.0;
	if (idx == 4)  return 12.5 / 16.0;
	if (idx == 5)  return  4.5 / 16.0;
	if (idx == 6)  return 14.5 / 16.0;
	if (idx == 7)  return  6.5 / 16.0;
	if (idx == 8)  return  3.5 / 16.0;
	if (idx == 9)  return 11.5 / 16.0;
	if (idx == 10) return  1.5 / 16.0;
	if (idx == 11) return  9.5 / 16.0;
	if (idx == 12) return 15.5 / 16.0;
	if (idx == 13) return  7.5 / 16.0;
	if (idx == 14) return 13.5 / 16.0;
	return 5.5 / 16.0;
}
`;

// Screen-parallel organic mosaic/dithered mask (Bayer 4x4 + 2-octave organic value-noise SDF).
// Morphs smoothly from the actual projected screen bounding box of the curved 878x184 plaid window
// (uMaskStartCenter, uMaskStartHalfSize) into the full organic mosaic portal (uMaskCenter, uMaskHalfSize).
const MOSAIC_MASK_GLSL = /* glsl */ `
${MOSAIC_DITHER_GLSL}

float mosaicMask(vec2 fragCoord, vec2 startCenter, vec2 center,
	vec2 startHalfSize, vec2 halfSize, float pixelSize, float featherCells, float reveal, float spread) {
	if (reveal <= 0.001) return 0.0;
	float cellPx = max(2.0, pixelSize);
	float morph = smoothstep(0.0, 1.0, reveal);

	// Interpolate center & half-size from the actual projected curved plaid window to the full portal
	vec2 activeCenter = mix(startCenter, center, morph);
	vec2 rel = fragCoord - activeCenter;
	vec2 cell = floor(rel / cellPx);
	vec2 cellCenter = (cell + 0.5) * cellPx;

	vec2 hs = max(mix(startHalfSize, halfSize, morph), vec2(1.0));
	float startR = min(startHalfSize.x, startHalfSize.y) * 0.1;
	float endR = min(halfSize.x, halfSize.y) * ${MASK_CORNER};
	float cornerR = mix(startR, endR, morph);

	vec2 inner = hs - vec2(cornerR);
	vec2 q = abs(cellCenter) - inner;
	float sdfPx = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - cornerR - spread;

	vec2 nCoord = cellCenter / max(halfSize, vec2(1.0));
	float n1 = horizonsValueNoise(nCoord * 4.2 + vec2(3.7, 1.9)) - 0.5;
	float n2 = horizonsValueNoise(nCoord * 9.5 + vec2(8.1, 5.3)) - 0.5;
	float wobble = (n1 * 0.72 + n2 * 0.28) * min(hs.x, hs.y) * (${MASK_WOBBLE} * morph);

	float feather = cellPx * mix(1.5, featherCells, morph) + spread * ${SPREAD_FEATHER};
	float coverage = 1.0 - smoothstep(-feather * 0.65, feather * 0.55, sdfPx + wobble);
	coverage *= smoothstep(0.0, 0.25, reveal);
	if (coverage <= 0.001) return 0.0;
	if (coverage >= 0.999) return 1.0;

	return step(horizonsBayer4(cell), coverage);
}
`;

export const HORIZONS_MOSAIC_MASK_GLSL = /* glsl */ `
${MOSAIC_MASK_GLSL}
uniform vec2 uMaskStartCenter;
uniform vec2 uMaskCenter;
uniform vec2 uMaskStartHalfSize;
uniform vec2 uMaskHalfSize;
uniform float uMaskPixelSize;
uniform float uMaskFeather;
uniform float uMaskReveal;
uniform float uMaskSpread;

float horizonsMosaicMask(vec2 fragCoord) {
	return mosaicMask(fragCoord, uMaskStartCenter, uMaskCenter,
		uMaskStartHalfSize, uMaskHalfSize, uMaskPixelSize, uMaskFeather, uMaskReveal, uMaskSpread);
}
`;

export const PROJECT_MOSAIC_MASKS_GLSL = /* glsl */ `
${MOSAIC_MASK_GLSL}
struct ProjectMask {
	vec2 startCenter;
	vec2 center;
	vec2 startHalfSize;
	vec2 halfSize;
	vec3 headerColor;
	float pixelSize;
	float feather;
	float reveal;
	float spread;
	float edgeOpacity;
	vec2 wireframeSpan;
};
uniform ProjectMask uProjectMasks[${PROJECT_MASK_COUNT}];

float projectMosaicMask(vec2 fragCoord, ProjectMask mask) {
	return mosaicMask(fragCoord, mask.startCenter, mask.center,
		mask.startHalfSize, mask.halfSize, mask.pixelSize, mask.feather, mask.reveal, mask.spread);
}

float projectMosaicCoverage(vec2 fragCoord) {
	for (int i = 0; i < ${PROJECT_MASK_COUNT}; i++) {
		if (projectMosaicMask(fragCoord, uProjectMasks[i]) > 0.5) return 1.0;
	}
	return 0.0;
}

// Whether a portal covering this pixel hides the wireframe at ribbonPx along the ribbon (see uMaskWireframeSpan).
bool projectMosaicHidesWireframe(vec2 fragCoord, float ribbonPx, bool topEdge) {
	for (int i = 0; i < ${PROJECT_MASK_COUNT}; i++) {
		vec2 span = uProjectMasks[i].wireframeSpan;
		bool outside = ribbonPx > span.y || (ribbonPx < span.x && !topEdge);
		if (outside && projectMosaicMask(fragCoord, uProjectMasks[i]) > 0.5) return true;
	}
	return false;
}

/** How opaque the wireframe and the header dots stay where a portal covers them. */
float projectMosaicEdgeOpacity(vec2 fragCoord) {
	float opacity = 1.0;
	for (int i = 0; i < ${PROJECT_MASK_COUNT}; i++) {
		if (uProjectMasks[i].edgeOpacity < opacity && projectMosaicMask(fragCoord, uProjectMasks[i]) > 0.5) {
			opacity = uProjectMasks[i].edgeOpacity;
		}
	}
	return opacity;
}

vec3 projectMosaicHeaderColor(vec2 fragCoord, vec3 color) {
	float maxReveal = 0.0;
	for (int i = 0; i < ${PROJECT_MASK_COUNT}; i++) {
		ProjectMask mask = uProjectMasks[i];
		if (mask.reveal > maxReveal && projectMosaicMask(fragCoord, mask) > 0.5) {
			maxReveal = mask.reveal;
			color = mask.headerColor;
		}
	}
	return color;
}
`;

/** Hides a ribbon layer that draws after the portals' backdrops wherever a portal covers it. */
export function hideUnderPortals(material: THREE.Material | THREE.Material[], masks: ProjectMaskUniforms) {
	for (const item of Array.isArray(material) ? material : [material]) {
		item.onBeforeCompile = (shader) => {
			shader.uniforms.uProjectMasks = masks.uProjectMasks;
			shader.fragmentShader = shader.fragmentShader.replace(
				'void main() {',
				`${PROJECT_MOSAIC_MASKS_GLSL}\nvoid main() {\n\tif (projectMosaicCoverage(gl_FragCoord.xy) > 0.5) discard;`,
			);
		};
		item.needsUpdate = true;
	}
}
