import * as THREE from 'three';
import { SHOW_ALL_PROJECTS } from '../../lib/flags';
import { PH4_SECTION_PX } from './ph4-bento';
import {
	RIBBON_HEIGHT_PX,
	type OutwardSurfaceSampler,
} from '../ribbon-content';

// Figma 22:2299 / 22:2300 ("DVD1A", 23-panel full-section span) + 19:1053 (3-color interlocking stripes):
// 23 thin 3D panels pinned along their vertical center Y axis inside sealed very-dark-grey pockets.
// All 23 panels start flush on their dark grey (#1c1c1c) off face and cascade-flip slowly around Y into the
// interlocking 3-color diagonal stripe pattern as each panel enters front view on scroll, with
// continuous gentle stripe drift and heavy grab-and-fling physics.
const DVD1_START_PX = PH4_SECTION_PX.left + PH4_SECTION_PX.width;

const PANEL = {
	count: 23,
	gapPx: 12,
	blockWidthPx: 85,
	pitchPx: 97, // 85px panel + 12px gap
	topPx: 4,
	heightPx: 192,
	radiusPx: 2,
	borderPx: 1, // Black border inside the rim of each face
	// Exact horizontal repeat period of the interlocking 3-color pattern (Figma 19:1053 / 17:444)
	tilePx: 810,
	// Thin 3D wafer thickness in world units (~3.5px) visible as tiles spin around Y
	thicknessWorld: 0.024,
} as const;

export const DVD1_SECTION_PX = { left: DVD1_START_PX, width: PANEL.count * PANEL.pitchPx + PANEL.gapPx } as const;

export const DVD1_WINDOW_PX = {
	count: PANEL.count,
	minX: DVD1_START_PX + PANEL.gapPx,
	maxX:
		DVD1_START_PX +
		PANEL.gapPx +
		(PANEL.count - 1) * PANEL.pitchPx +
		PANEL.blockWidthPx,
	minY: PANEL.topPx,
	maxY: PANEL.topPx + PANEL.heightPx,
	pitchPx: PANEL.pitchPx,
	widthPx: PANEL.blockWidthPx,
} as const;

// Scroll-driven reveal choreography for the 23-panel DVD1 span:
// Panel 0 starts flipping Black -> Stripes when the 3rd panel enters, cascading
// smoothly across all 23 panels with a slow, critically damped spring (always settles 100% flush).
const SCROLL_CHOREO = {
	revealLeadRad: 0.85,
	revealStaggerRad: 0.084, // Matches ~97px panel angular pitch along the helix
	revealSpringOmega: 5.4, // Critically damped spring frequency (rad/s; ~950ms velvety 180-deg flip)
	revealMaxSpeedup: 3, // Spring frequency multiplier at/above fastScrollRadPerSec
	fastScrollRadPerSec: 4, // Scroll angular speed that earns the full speedup
	// Past fastScrollRadPerSec the speedup keeps growing, up to veryFastMaxSpeedup at veryFastScrollRadPerSec.
	veryFastScrollRadPerSec: 12,
	veryFastMaxSpeedup: 8,
	arrowSlideMs: 500,
	// A panel the scroll has carried this share of the on-screen panels past its flip point flips faster to
	// catch up, reaching catchUpMaxSpeedup at catchUpFullView, so it settles before it leaves the view.
	catchUpFreeView: 0.6,
	catchUpFullView: 1,
	catchUpMaxSpeedup: 6,
	firstArrowTriggerPanel: 6,
	exitLeadPanels: 2,
} as const;
// Panels from the front of the turn onward start on stripes, then cascade to black as scrolling begins.
const RESTING_UNFLIP_RAD = 0.95;

// Heavy grab-and-fling stripe physics ported from main:src/components/Sidebar.astro
const PHYSICS = {
	driftPxPerMs: 0.022,
	pull: 0.00012,
	damp: 0.018,
	coastMs: 900,
	topSpeedPxPerMs: 0.8,
} as const;

const toRgbVec = (hex: number) =>
	new THREE.Vector3(
		((hex >> 16) & 255) / 255,
		((hex >> 8) & 255) / 255,
		(hex & 255) / 255,
	);

// Figma 0:1 palette (C3 Slate Blue, C2 Pink, C1 Peach) for the 19:1053 / 22:2299 interlocking stripes
const C_BLUE = toRgbVec(0x4f7995);
const C_PINK = toRgbVec(0xeb8996);
const C_PEACH = toRgbVec(0xf8bdaf);

// The linked Figma frame supplies the pink/red pair. The other two faces
// use darker arrow inks against the existing slate and peach backgrounds.
const ARROW_FACES = [
	{ background: C_PINK, ink: toRgbVec(0xd7132d) },
	{ background: C_BLUE, ink: toRgbVec(0x183e59) },
	{ background: C_PEACH, ink: toRgbVec(0xb5482d) },
] as const;

const VERT_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
	vUv = uv;
	gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// Opaque tile face shader: uShowStripes = 0 renders the dark grey off face (initial front face),
// uShowStripes = 1 renders the interlocking 3-color diagonal stripe slice (Figma 22:2299 / 19:1053).
const FRAG_SHADER = /* glsl */ `
uniform float uShowStripes;
uniform float uSliceStartX;
uniform float uSliceWidth;
uniform float uPanelTop;
uniform float uPanelHeight;
uniform float uRadius;
uniform float uBorder;
uniform float uTile;
uniform float uPhase;
uniform float uShade;
uniform float uArrowReveal;
uniform vec3 uArrowBackground;
uniform vec3 uArrowInk;
uniform vec3 uC0;
uniform vec3 uC1;
uniform vec3 uC2;
varying vec2 vUv;

float band(float u, float u0, float u1, float aa) {
	return smoothstep(u0 - aa, u0 + aa, u) * (1.0 - smoothstep(u1 - aa, u1 + aa, u));
}

float sdRoundedBox(vec2 p, vec2 b, float r) {
	vec2 q = abs(p) - (b - vec2(r));
	return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

// Right arrow in the 89 x 200 design frame, with square stroke ends.
float arrowMask(vec2 p) {
	vec2 shaft = abs(p - vec2(41.0, 99.5)) - vec2(27.3, 3.7);
	float shaftDist = max(shaft.x, shaft.y);
	vec2 head = vec2(p.x - 57.75, abs(p.y - 99.5) - 13.75);
	vec2 diagonal = abs(vec2(head.x - head.y, head.x + head.y) * 0.707107);
	vec2 arm = diagonal - vec2(19.45, 3.7);
	float dist = min(shaftDist, max(arm.x, arm.y));
	float aa = max(fwidth(dist) * 0.5, 0.35);
	return 1.0 - smoothstep(-aa, aa, dist);
}

vec3 sampleDvdPattern(float pxX, float pxY, float edgeAa, vec3 c0, vec3 c1, vec3 c2) {
	float x = mod((pxX - 8.0) - uPhase, uTile);
	float y = pxY - 8.0;
	float u = x + y;
	float v = x - y;

	// 1. Back layer: continuous 45-degree bands on c0 base
	vec3 rgb = c0;
	rgb = mix(rgb, c1, band(u, 338.5, 462.5, edgeAa));
	rgb = mix(rgb, c2, band(u, 462.5, 589.5, edgeAa));
	rgb = mix(rgb, c1, band(u, 635.0, 758.5, edgeAa));
	float backC2 = max(
		band(u, 758.5, 885.5, edgeAa),
		band(u, -51.5, 75.5, edgeAa)
	);
	rgb = mix(rgb, c2, backC2);

	// 2. Mid layer: top-half interlocking bars ending at their bottom-left caps (v >= vMin)
	rgb = mix(rgb, c1, band(u, 121.5, 173.5, edgeAa) * smoothstep(6.0 - edgeAa, 6.0 + edgeAa, v));
	rgb = mix(rgb, c0, band(u, 173.5, 280.0, edgeAa) * smoothstep(6.0 - edgeAa, 6.0 + edgeAa, v));
	rgb = mix(rgb, c1, band(u, 280.0, 404.0, edgeAa) * smoothstep(109.0 - edgeAa, 109.0 + edgeAa, v));
	rgb = mix(rgb, c2, band(u, 404.0, 531.0, edgeAa) * smoothstep(217.0 - edgeAa, 217.0 + edgeAa, v));
	rgb = mix(rgb, c0, band(u, 531.0, 635.0, edgeAa) * smoothstep(342.0 - edgeAa, 342.0 + edgeAa, v));

	// 3. Front layer: bottom-half interlocking bars starting at their top-right tips (v <= vMax)
	rgb = mix(rgb, c0, band(u, 687.5, 794.0, edgeAa) * (1.0 - smoothstep(562.0 - edgeAa, 562.0 + edgeAa, v)));
	rgb = mix(rgb, c1, band(u, 794.0, 918.0, edgeAa) * (1.0 - smoothstep(670.0 - edgeAa, 670.0 + edgeAa, v)));
	float frontC2 = max(
		band(u, 918.0, 1045.0, edgeAa) * (1.0 - smoothstep(794.0 - edgeAa, 794.0 + edgeAa, v)),
		band(u, 108.0, 235.0, edgeAa) * (1.0 - smoothstep(-16.0 - edgeAa, -16.0 + edgeAa, v))
	);
	rgb = mix(rgb, c2, frontC2);

	return rgb;
}

void main() {
	float localX = vUv.x * uSliceWidth;
	float localY = (1.0 - vUv.y) * uPanelHeight;

	vec2 boxHalf = vec2(uSliceWidth * 0.5, uPanelHeight * 0.5);
	float boxDist = sdRoundedBox(vec2(localX, localY) - boxHalf, boxHalf, uRadius);
	if (boxDist > 0.0) discard;

	vec3 rgb = vec3(0.10980); // #1c1c1c
	if (uShowStripes > 0.5) {
		float pxX = uSliceStartX + localX;
		float pxY = uPanelTop + localY;
		float edgeAa = max(fwidth(pxX + pxY) * 0.65, 0.85);
		rgb = sampleDvdPattern(pxX, pxY, edgeAa, uC0, uC1, uC2);
		// Translate the entire card upward, clipping it at the tile rim.
		float cardY = localY - (1.0 - uArrowReveal) * uPanelHeight;
		if (cardY >= 0.0 && cardY < uPanelHeight) {
			vec2 designPoint = vec2(vUv.x * 89.0, cardY * 200.0 / uPanelHeight);
			rgb = mix(uArrowBackground, uArrowInk, arrowMask(designPoint));
		}
		rgb *= uShade;
	}
	// 1px black border just inside the rounded rim, never thinner than a screen pixel so it holds as the panel turns edge-on.
	float pxPerScreen = fwidth(boxDist);
	float border = max(uBorder, pxPerScreen);
	float borderAa = max(pxPerScreen * 0.5, 0.35);
	rgb *= smoothstep(-border - borderAa, -border + borderAa, -boxDist);

	gl_FragColor = vec4(rgb, 1.0);
}
`;

// Each step is a half turn; steps run negative when panels turn backwards.
const stepFace = (step: number) => ((step % 2) + 2) % 2;

interface FlipTile {
	index: number;
	arrowPhase: number; // 0 = below the screen, 1 = centered, 2 = above (wraps to 0)
	arrowTarget: number;
	pivotGroup: THREE.Group;
	spinGroup: THREE.Group;
	pocketMesh: THREE.Mesh;
	frontMesh: THREE.Mesh;
	backMesh: THREE.Mesh;
	rimMesh: THREE.Mesh;
	frontMaterial: THREE.ShaderMaterial;
	backMaterial: THREE.ShaderMaterial;
	// Each step is a half turn. Even steps show black, odd steps show stripes.
	targetStep: number;
	currentStep: number;
	stepVelocity: number;
	// Scroll angle at which the scroll choreography set the current target; NaN when the arrow group set it.
	triggerAt: number;
}

const tmpE1 = new THREE.Vector3();
const tmpE2 = new THREE.Vector3();
const tmpCross = new THREE.Vector3();

function pushQuadOutward(
	positions: number[],
	uvs: number[] | null,
	a: THREE.Vector3,
	ua: number,
	va: number,
	b: THREE.Vector3,
	ub: number,
	vb: number,
	c: THREE.Vector3,
	uc: number,
	vc: number,
	d: THREE.Vector3,
	ud: number,
	vd: number,
	outwardHint: THREE.Vector3,
) {
	tmpE1.subVectors(b, a);
	tmpE2.subVectors(c, a);
	tmpCross.crossVectors(tmpE1, tmpE2);
	if (tmpCross.dot(outwardHint) >= 0) {
		positions.push(
			a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z,
			a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z,
		);
		if (uvs) {
			uvs.push(ua, va, ub, vb, uc, vc, ua, va, uc, vc, ud, vd);
		}
	} else {
		positions.push(
			a.x, a.y, a.z, c.x, c.y, c.z, b.x, b.y, b.z,
			a.x, a.y, a.z, d.x, d.y, d.z, c.x, c.y, c.z,
		);
		if (uvs) {
			uvs.push(ua, va, uc, vc, ub, vb, ua, va, ud, vd, uc, vc);
		}
	}
}

function buildTileData(
	sampler: OutwardSurfaceSampler,
	tileIndex: number,
	radialThickness: number,
	faceHeight: number,
) {
	const worldPerPx = faceHeight / RIBBON_HEIGHT_PX;
	const localStartInDvd = PANEL.gapPx + tileIndex * PANEL.pitchPx;
	const startPx = DVD1_START_PX + localStartInDvd;
	const endPx = startPx + PANEL.blockWidthPx;
	const sStart = startPx * worldPerPx;
	const sEnd = Math.min(sampler.totalOutwardLength, endPx * worldPerPx);
	const sMid = (sStart + sEnd) * 0.5;

	const halfA = radialThickness * 0.5;
	const halfT = PANEL.thicknessWorld * 0.5;
	const halfW = PANEL.blockWidthPx * 0.5 * worldPerPx;
	const halfH = PANEL.heightPx * 0.5 * worldPerPx;
	const frontSurfaceOffset = halfA + 0.003;

	const mid = sampler.sampleAtOutwardArc(sMid);
	const zAxis = mid.U.clone().normalize();
	const yAxis = mid.upDir.clone().normalize();
	const xAxis = new THREE.Vector3().crossVectors(yAxis, zAxis).normalize();
	yAxis.crossVectors(zAxis, xAxis).normalize();

	const basisMatrix = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis);
	const origin = mid.center
		.clone()
		.addScaledVector(zAxis, frontSurfaceOffset - halfT);

	// 8 corners of the symmetric flat 3D slab in local pivotGroup coordinates
	const fbl = new THREE.Vector3(-halfW, -halfH, halfT);
	const fbr = new THREE.Vector3(halfW, -halfH, halfT);
	const ftr = new THREE.Vector3(halfW, halfH, halfT);
	const ftl = new THREE.Vector3(-halfW, halfH, halfT);
	const bbl = new THREE.Vector3(-halfW, -halfH, -halfT);
	const bbr = new THREE.Vector3(halfW, -halfH, -halfT);
	const btr = new THREE.Vector3(halfW, halfH, -halfT);
	const btl = new THREE.Vector3(-halfW, halfH, -halfT);

	const frontPos: number[] = [];
	const frontUv: number[] = [];
	const backPos: number[] = [];
	const backUv: number[] = [];
	const rimPos: number[] = [];

	// Front (+Z) face: u=0 left, u=1 right, v=0 bottom, v=1 top
	pushQuadOutward(frontPos, frontUv, fbl, 0, 0, fbr, 1, 0, ftr, 1, 1, ftl, 0, 1, new THREE.Vector3(0, 0, 1));
	// Back (-Z) face: horizontal U mirrored (1 - u), V upright so after 180-deg Y flip it lands identical to Front
	pushQuadOutward(backPos, backUv, bbl, 1, 0, bbr, 0, 0, btr, 0, 1, btl, 1, 1, new THREE.Vector3(0, 0, -1));
	// 4 thin 3D wafer rim sides
	pushQuadOutward(rimPos, null, ftl, 0, 0, ftr, 0, 0, btr, 0, 0, btl, 0, 0, new THREE.Vector3(0, 1, 0));
	pushQuadOutward(rimPos, null, bbl, 0, 0, bbr, 0, 0, fbr, 0, 0, fbl, 0, 0, new THREE.Vector3(0, -1, 0));
	pushQuadOutward(rimPos, null, bbl, 0, 0, fbl, 0, 0, ftl, 0, 0, btl, 0, 0, new THREE.Vector3(-1, 0, 0));
	pushQuadOutward(rimPos, null, fbr, 0, 0, bbr, 0, 0, btr, 0, 0, ftr, 0, 0, new THREE.Vector3(1, 0, 0));

	const frontGeometry = new THREE.BufferGeometry();
	frontGeometry.setAttribute('position', new THREE.Float32BufferAttribute(frontPos, 3));
	frontGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(frontUv, 2));
	frontGeometry.computeVertexNormals();

	const backGeometry = new THREE.BufferGeometry();
	backGeometry.setAttribute('position', new THREE.Float32BufferAttribute(backPos, 3));
	backGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(backUv, 2));
	backGeometry.computeVertexNormals();

	const rimGeometry = new THREE.BufferGeometry();
	rimGeometry.setAttribute('position', new THREE.Float32BufferAttribute(rimPos, 3));
	rimGeometry.computeVertexNormals();

	return {
		origin,
		basisMatrix,
		localStartInDvd,
		frontGeometry,
		backGeometry,
		rimGeometry,
	};
}

// Sealed 5-wall dark-grey recessed pocket built in the tile's exact local pivotGroup space.
// Kept strictly behind outwardMesh (zFront=0.001 + polygonOffset 4,4) so it never z-fights
// with the black bezel ribs while completely blocking the spiral interior and adjacent panels.
function buildTilePocketGeometry(faceHeight: number): THREE.BufferGeometry {
	const worldPerPx = faceHeight / RIBBON_HEIGHT_PX;
	const halfW = (PANEL.blockWidthPx * 0.5 + 0.6) * worldPerPx;
	const halfH = (PANEL.heightPx * 0.5 + 0.6) * worldPerPx;
	const zFront = 0.001;
	const zBack = -0.44; // > 0.30 Y-axis swing radius, safely inside 0.80 ribbon thickness

	const ftl = new THREE.Vector3(-halfW, halfH, zFront);
	const ftr = new THREE.Vector3(halfW, halfH, zFront);
	const fbr = new THREE.Vector3(halfW, -halfH, zFront);
	const fbl = new THREE.Vector3(-halfW, -halfH, zFront);
	const btl = new THREE.Vector3(-halfW, halfH, zBack);
	const btr = new THREE.Vector3(halfW, halfH, zBack);
	const bbr = new THREE.Vector3(halfW, -halfH, zBack);
	const bbl = new THREE.Vector3(-halfW, -halfH, zBack);

	const pos: number[] = [];
	const colors: number[] = [];
	const backCol = new THREE.Color(0x1c1c1c);
	const wallCol = new THREE.Color(0x121212);

	const pushWall = (
		a: THREE.Vector3,
		b: THREE.Vector3,
		c: THREE.Vector3,
		d: THREE.Vector3,
		inwardHint: THREE.Vector3,
		col: THREE.Color,
	) => {
		pushQuadOutward(pos, null, a, 0, 0, b, 0, 0, c, 0, 0, d, 0, 0, inwardHint);
		for (let v = 0; v < 6; v++) {
			colors.push(col.r, col.g, col.b);
		}
	};

	pushWall(bbl, bbr, btr, btl, new THREE.Vector3(0, 0, 1), backCol);
	pushWall(ftl, ftr, btr, btl, new THREE.Vector3(0, -1, 0), wallCol);
	pushWall(fbl, fbr, bbr, bbl, new THREE.Vector3(0, 1, 0), wallCol);
	pushWall(fbl, ftl, btl, bbl, new THREE.Vector3(1, 0, 0), wallCol);
	pushWall(fbr, ftr, btr, bbr, new THREE.Vector3(-1, 0, 0), wallCol);

	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
	geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
	geometry.computeVertexNormals();
	return geometry;
}

export class StripeDividerOverlay {
	readonly group = new THREE.Group();
	// Per-panel open flags (1 while mid-flip, 0 when resting flush) shared directly with outwardMaterial
	readonly slotOpenFlags = new Float32Array(PANEL.count);
	private readonly hitTargets: THREE.Object3D[] = [];
	private readonly tiles: FlipTile[] = [];
	private readonly entryMarkers: { face: THREE.Plane; bounds: THREE.Box3 }[] = [];
	private readonly viewFrustum = new THREE.Frustum();
	private readonly viewProjection = new THREE.Matrix4();
	private readonly pocketGeometry: THREE.BufferGeometry;
	private readonly cavityMaterial: THREE.MeshBasicMaterial;
	private readonly rimMaterial: THREE.MeshBasicMaterial;
	private readonly raycaster = new THREE.Raycaster();
	private readonly ndc = new THREE.Vector2();
	private readonly reducedMotion: boolean;
	private readonly onUpdate?: () => void;
	// Stripe drift + grab-and-fling state
	private phase = 0;
	private target = 0;
	private velocity = 0;
	private held = false;
	private pointerId: number | null = null;
	private lastX = 0;
	private lastY = 0;
	private lastNow = -Infinity;
	private flipActive = false;
	private lastScrollAngle = NaN;
	private scrollAngle = 0;
	private scrollDirection = 1;
	private visiblePanels: number = PANEL.count;
	private lastScrollAt = 0;
	private scrollSpeed = 0; // Smoothed |d(scrollAngle)/dt| in rad/s
	private arrowsMoving = false;
	private disposed = false;
	private readonly revealStartRad: number;
	private readonly restingFlippedFrom: number;

	constructor(
		initialSampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
		dividerStartAngle: number,
		onUpdate?: () => void,
	) {
		this.onUpdate = onUpdate;
		this.revealStartRad = dividerStartAngle - SCROLL_CHOREO.revealLeadRad;
		const frontTurn = Math.round(dividerStartAngle / (2 * Math.PI)) * 2 * Math.PI;
		// HIDE-ALL-PROJECTS: without PH4, DVD1 starts left of the front of its turn, in view on the home screen, so every
		// panel starts on stripes. To revert, keep only the clamp.
		this.restingFlippedFrom = SHOW_ALL_PROJECTS
			? THREE.MathUtils.clamp(
				Math.round((frontTurn - dividerStartAngle) / SCROLL_CHOREO.revealStaggerRad),
				0,
				PANEL.count - 1,
			)
			: 0;
		this.reducedMotion =
			typeof matchMedia === 'function' &&
			matchMedia('(prefers-reduced-motion: reduce)').matches;
		this.velocity = this.baseDrift;

		this.rimMaterial = new THREE.MeshBasicMaterial({
			color: 0x111111,
		});

		this.cavityMaterial = new THREE.MeshBasicMaterial({
			vertexColors: true,
			side: THREE.FrontSide,
			polygonOffset: true,
			polygonOffsetFactor: 4,
			polygonOffsetUnits: 4,
		});
		this.pocketGeometry = buildTilePocketGeometry(faceHeight);

		for (let k = 0; k < PANEL.count; k++) {
			const built = buildTileData(
				initialSampler,
				k,
				radialThickness,
				faceHeight,
			);

			const arrowFace = ARROW_FACES[k % ARROW_FACES.length];
			const makeFaceMat = (showStripes: number) =>
				new THREE.ShaderMaterial({
					vertexShader: VERT_SHADER,
					fragmentShader: FRAG_SHADER,
					transparent: false,
					depthWrite: true,
					uniforms: {
						uShowStripes: { value: showStripes },
						uSliceStartX: { value: built.localStartInDvd },
						uSliceWidth: { value: PANEL.blockWidthPx },
						uPanelTop: { value: PANEL.topPx },
						uPanelHeight: { value: PANEL.heightPx },
						uRadius: { value: PANEL.radiusPx },
						uBorder: { value: PANEL.borderPx },
						uTile: { value: PANEL.tilePx },
						uPhase: { value: 0 },
						uShade: { value: 1 },
						uArrowReveal: { value: 0 },
						uArrowBackground: { value: arrowFace.background },
						uArrowInk: { value: arrowFace.ink },
						uC0: { value: C_BLUE.clone() },
						uC1: { value: C_PINK.clone() },
						uC2: { value: C_PEACH.clone() },
					},
				});

			const frontMaterial = makeFaceMat(0); // Initial solid black
			const backMaterial = makeFaceMat(1); // Interlocking 3-color stripes

			const frontMesh = new THREE.Mesh(built.frontGeometry, frontMaterial);
			const backMesh = new THREE.Mesh(built.backGeometry, backMaterial);
			const rimMesh = new THREE.Mesh(built.rimGeometry, this.rimMaterial);
			frontMesh.renderOrder = 0.5;
			backMesh.renderOrder = 0.5;
			rimMesh.renderOrder = 0.5;

			const spinGroup = new THREE.Group();
			spinGroup.add(frontMesh, backMesh, rimMesh);

			const pocketMesh = new THREE.Mesh(
				this.pocketGeometry,
				this.cavityMaterial,
			);
			pocketMesh.renderOrder = 0.2;
			pocketMesh.visible = false;

			const pivotGroup = new THREE.Group();
			pivotGroup.position.copy(built.origin);
			pivotGroup.quaternion.setFromRotationMatrix(built.basisMatrix);
			pivotGroup.add(pocketMesh, spinGroup);

			this.group.add(pivotGroup);
			this.hitTargets.push(frontMesh, backMesh);
			const initStep = this.reducedMotion || this.isRestingPanel(k) ? 1 : 0;
			this.tiles.push({
				index: k,
				arrowPhase: 0,
				arrowTarget: 0,
				pivotGroup,
				spinGroup,
				pocketMesh,
				frontMesh,
				backMesh,
				rimMesh,
				frontMaterial,
				backMaterial,
				targetStep: initStep,
				currentStep: initStep,
				stepVelocity: 0,
				triggerAt: NaN,
			});
		}

		// Continue the spacing past the last screen so the final trio slides out.
		const worldPerPx = faceHeight / RIBBON_HEIGHT_PX;
		const firstTrigger = SCROLL_CHOREO.firstArrowTriggerPanel - 1;
		for (let index = -SCROLL_CHOREO.exitLeadPanels; index < firstTrigger + PANEL.count + 3; index++) {
			const centerPx = DVD1_START_PX + PANEL.gapPx + index * PANEL.pitchPx + PANEL.blockWidthPx / 2;
			const sample = initialSampler.sampleAtOutwardArc(centerPx * worldPerPx);
			const center = sample.center.clone().addScaledVector(sample.U, radialThickness / 2 + 0.003);
			const halfWidth = new THREE.Vector3().crossVectors(sample.upDir, sample.U)
				.normalize().multiplyScalar(PANEL.blockWidthPx * worldPerPx / 2);
			const halfHeight = sample.upDir.clone().multiplyScalar(PANEL.heightPx * worldPerPx / 2);
			const bounds = new THREE.Box3();
			for (const x of [-1, 1]) {
				for (const y of [-1, 1]) {
					bounds.expandByPoint(center.clone().addScaledVector(halfWidth, x).addScaledVector(halfHeight, y));
				}
			}
			this.entryMarkers.push({
				face: new THREE.Plane().setFromNormalAndCoplanarPoint(sample.U, center),
				bounds,
			});
		}
		for (const tile of this.tiles) {
			this.applyTilePose(tile);
		}
	}

	private get baseDrift(): number {
		return this.reducedMotion ? 0 : PHYSICS.driftPxPerMs;
	}

	private isRestingPanel(index: number): boolean {
		return index >= this.restingFlippedFrom;
	}

	get isHeld(): boolean {
		return this.held;
	}

	isShown(inView: (mesh: THREE.Mesh) => boolean): boolean {
		for (const tile of this.tiles) {
			if (inView(tile.frontMesh)) return true;
		}
		return false;
	}

	private hitTest(
		clientX: number,
		clientY: number,
		canvas: HTMLCanvasElement,
		camera: THREE.Camera,
		occluders: THREE.Object3D[],
	): boolean {
		const rect = canvas.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) return false;

		this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
		this.ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
		this.raycaster.setFromCamera(this.ndc, camera);

		const [hit] = this.raycaster.intersectObjects(this.hitTargets, false);
		if (!hit) return false;

		const [occluder] = this.raycaster.intersectObjects(occluders, false);
		return !(occluder && occluder.distance < hit.distance - 0.72);
	}

	handleHover(
		clientX: number,
		clientY: number,
		canvas: HTMLCanvasElement,
		camera: THREE.Camera,
		occluders: THREE.Object3D[],
	): boolean {
		return this.hitTest(clientX, clientY, canvas, camera, occluders);
	}

	handlePointerDown(
		e: PointerEvent,
		canvas: HTMLCanvasElement,
		camera: THREE.Camera,
		occluders: THREE.Object3D[],
	): boolean {
		if (e.button !== 0 || this.disposed) return false;
		if (!this.hitTest(e.clientX, e.clientY, canvas, camera, occluders)) {
			return false;
		}
		e.preventDefault();
		try {
			canvas.setPointerCapture(e.pointerId);
		} catch {
			// Ignore capture errors on synthetic pointer events
		}
		this.held = true;
		this.pointerId = e.pointerId;
		this.target = this.phase;
		this.lastX = e.clientX;
		this.lastY = e.clientY;
		this.onUpdate?.();
		return true;
	}

	handlePointerDrag(e: PointerEvent): boolean {
		if (!this.held) return false;
		const dx = e.clientX - this.lastX;
		const dy = e.clientY - this.lastY;
		this.lastX = e.clientX;
		this.lastY = e.clientY;

		this.target += dx + dy;
		if (this.reducedMotion) {
			this.phase = this.target;
			this.syncPhaseUniforms();
		}
		this.onUpdate?.();
		return true;
	}

	handlePointerRelease(pointerId?: number, canvas?: HTMLCanvasElement): boolean {
		if (!this.held) return false;
		if (
			pointerId !== undefined &&
			this.pointerId !== null &&
			pointerId !== this.pointerId
		) {
			return false;
		}
		if (canvas && this.pointerId !== null) {
			try {
				if (canvas.hasPointerCapture(this.pointerId)) {
					canvas.releasePointerCapture(this.pointerId);
				}
			} catch {
				// Ignore release errors
			}
		}
		this.held = false;
		this.pointerId = null;
		this.onUpdate?.();
		return true;
	}

	private syncPhaseUniforms() {
		const wrapped =
			((this.phase % PANEL.tilePx) + PANEL.tilePx) % PANEL.tilePx;
		for (const tile of this.tiles) {
			tile.frontMaterial.uniforms.uPhase.value = wrapped;
			tile.backMaterial.uniforms.uPhase.value = wrapped;
		}
	}

	private applyTilePose(tile: FlipTile) {
		const step = tile.currentStep;
		const theta = step * Math.PI;
		const cosT = Math.cos(theta);
		const absCosT = Math.abs(cosT);
		const isFlipping = Math.abs(step - Math.round(step)) > 0.0015;
		const shade = 0.68 + 0.32 * Math.pow(absCosT, 0.45);

		tile.spinGroup.rotation.x = 0;
		tile.spinGroup.rotation.y = theta;
		tile.spinGroup.position.z = 0;
		tile.frontMesh.visible = isFlipping || cosT >= 0;
		tile.backMesh.visible = isFlipping || cosT < 0;
		tile.rimMesh.visible = isFlipping;
		tile.pocketMesh.visible = isFlipping;
		this.slotOpenFlags[tile.index] = isFlipping ? 1 : 0;
		tile.frontMaterial.uniforms.uShade.value = shade;
		tile.backMaterial.uniforms.uShade.value = shade;
	}

	setScrollAngle(scrollAngle: number, camera: THREE.Camera, scrollActive = false) {
		if (this.disposed) return;
		if (scrollAngle !== this.scrollAngle) this.scrollDirection = Math.sign(scrollAngle - this.scrollAngle);
		this.scrollAngle = scrollAngle;

		const nowMs = performance.now();
		const sinceMs = nowMs - this.lastScrollAt;
		if (Number.isNaN(this.lastScrollAngle) || sinceMs > 200) {
			this.lastScrollAngle = scrollAngle;
			this.lastScrollAt = nowMs;
		} else if (sinceMs >= 8) {
			const inst = Math.abs(scrollAngle - this.lastScrollAngle) / sinceMs * 1000;
			this.scrollSpeed += (inst - this.scrollSpeed) * 0.35;
			this.lastScrollAngle = scrollAngle;
			this.lastScrollAt = nowMs;
		}

		this.viewFrustum.setFromProjectionMatrix(
			this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
		);
		let firstVisiblePanel = Infinity;
		let lastVisiblePanel = -Infinity;
		for (let i = 0; i < this.entryMarkers.length; i++) {
			const marker = this.entryMarkers[i];
			if (marker.face.distanceToPoint(camera.position) > 0 && this.viewFrustum.intersectsBox(marker.bounds)) {
				const panelIndex = i - SCROLL_CHOREO.exitLeadPanels;
				firstVisiblePanel = Math.min(firstVisiblePanel, panelIndex);
				lastVisiblePanel = panelIndex;
			}
		}

		if (lastVisiblePanel >= firstVisiblePanel) {
			this.visiblePanels = Math.max(lastVisiblePanel - firstVisiblePanel + 1, 4);
		}
		const latestEntry = lastVisiblePanel - (SCROLL_CHOREO.firstArrowTriggerPanel - 1);
		let anyMoving = false;
		for (const tile of this.tiles) {
			// The far end of the spiral is in frame at rest, so only count entries once scroll has reached DVD1.
			const inArrowGroup = scrollAngle >= this.revealStartRad &&
				tile.index <= latestEntry && tile.index > latestEntry - 3;
			const pastExit = tile.index < firstVisiblePanel + SCROLL_CHOREO.exitLeadPanels;
			tile.arrowTarget = Number(scrollActive && inArrowGroup && !pastExit);
			const revealAt = this.revealStartRad + tile.index * SCROLL_CHOREO.revealStaggerRad;
			// Panels stay flipped to stripes once past DVD1 instead of returning to black.
			const unflipAt = RESTING_UNFLIP_RAD + (tile.index - this.restingFlippedFrom) * SCROLL_CHOREO.revealStaggerRad;
			const restingPanel = this.isRestingPanel(tile.index);
			const restingFlipped = restingPanel && scrollAngle < unflipAt;
			const face = Number(restingFlipped || scrollAngle >= revealAt || inArrowGroup);
			if (stepFace(tile.targetStep) !== face) {
				// Panels turn one way scrolling down and the other way scrolling up.
				const nextStep = this.scrollDirection < 0 ? Math.floor(tile.currentStep) : Math.ceil(tile.currentStep);
				tile.targetStep = stepFace(nextStep) === face ? nextStep : nextStep + this.scrollDirection;
				tile.triggerAt = inArrowGroup && scrollAngle < revealAt ? NaN
					: restingPanel && scrollAngle < revealAt ? unflipAt
					: revealAt;
				// On rapid retargets, keep the spring from overshooting the nearer face.
				const maxVelocity = this.tileOmega(tile) * (tile.targetStep - tile.currentStep);
				tile.stepVelocity = this.scrollDirection < 0
					? Math.max(tile.stepVelocity, maxVelocity)
					: Math.min(tile.stepVelocity, maxVelocity);
			}
			if (this.reducedMotion) {
				tile.arrowPhase = tile.arrowTarget;
				tile.backMaterial.uniforms.uArrowReveal.value = tile.arrowTarget;
				if (tile.currentStep !== tile.targetStep) {
					tile.currentStep = tile.targetStep;
					this.applyTilePose(tile);
				}
				continue;
			}
			if (tile.arrowPhase !== tile.arrowTarget) this.arrowsMoving = true;
			if (Math.abs(tile.targetStep - tile.currentStep) > 1e-4) {
				anyMoving = true;
			}
		}
		if (anyMoving) {
			this.flipActive = true;
		}
	}

	// Flip spring frequency, boosted while the user is scrolling fast.
	private flipOmega(): number {
		const { fastScrollRadPerSec: fast, veryFastScrollRadPerSec: veryFast } = SCROLL_CHOREO;
		const t = Math.min(1, this.scrollSpeed / fast);
		const u = THREE.MathUtils.clamp((this.scrollSpeed - fast) / (veryFast - fast), 0, 1);
		return SCROLL_CHOREO.revealSpringOmega * (1 + (SCROLL_CHOREO.revealMaxSpeedup - 1) * t +
			(SCROLL_CHOREO.veryFastMaxSpeedup - SCROLL_CHOREO.revealMaxSpeedup) * u);
	}

	// A panel left far behind its flip point by a fast scroll catches up; one near it keeps the scroll-speed pace.
	private tileOmega(tile: FlipTile): number {
		const omega = this.flipOmega();
		if (Number.isNaN(tile.triggerAt)) return omega;
		const lagView = Math.abs(this.scrollAngle - tile.triggerAt) / SCROLL_CHOREO.revealStaggerRad / this.visiblePanels;
		const t = THREE.MathUtils.clamp(
			(lagView - SCROLL_CHOREO.catchUpFreeView) /
				(SCROLL_CHOREO.catchUpFullView - SCROLL_CHOREO.catchUpFreeView),
			0, 1,
		);
		return Math.max(omega, SCROLL_CHOREO.revealSpringOmega * (1 + (SCROLL_CHOREO.catchUpMaxSpeedup - 1) * t));
	}

	needsAnimation(visible: boolean): boolean {
		if (this.disposed || this.reducedMotion) return false;
		if (this.held || this.flipActive || this.arrowsMoving) return true;
		if (Math.abs(this.velocity - this.baseDrift) > 0.003) return true;
		return visible;
	}

	update(now: number, visible: boolean): boolean {
		if (this.disposed || this.reducedMotion) return false;

		const coasting = Math.abs(this.velocity - this.baseDrift) > 0.003;
		if (!visible && !this.held && !coasting && !this.flipActive && !this.arrowsMoving) {
			this.lastNow = -Infinity;
			return false;
		}

		const dt =
			this.lastNow >= 0 ? Math.min(Math.max(0, now - this.lastNow), 34) : 0;
		this.lastNow = now;
		if (dt <= 0) return false;

		if (this.arrowsMoving) {
			this.arrowsMoving = false;
			// Arrows slide at their own pace, sped up only by fast scrolling so they still show before the group moves on.
			const arrowRate = this.flipOmega() / SCROLL_CHOREO.revealSpringOmega;
			for (const tile of this.tiles) {
				if (tile.arrowPhase === tile.arrowTarget) continue;
				// Always travel upward, even if scroll reverses mid-slide.
				const target = tile.arrowTarget < tile.arrowPhase ? tile.arrowTarget + 2 : tile.arrowTarget;
				tile.arrowPhase = Math.min(target, tile.arrowPhase + dt * arrowRate / SCROLL_CHOREO.arrowSlideMs) % 2;
				const leg = Math.floor(tile.arrowPhase);
				tile.backMaterial.uniforms.uArrowReveal.value =
					leg + THREE.MathUtils.smootherstep(tile.arrowPhase - leg, 0, 1);
				if (tile.arrowPhase !== tile.arrowTarget) this.arrowsMoving = true;
			}
		}

		// 1. Steady stripe drift + heavy grab-and-fling physics
		const base = this.baseDrift;
		if (this.held) {
			this.velocity +=
				(PHYSICS.pull * (this.target - this.phase) -
					PHYSICS.damp * this.velocity) *
				dt;
			this.velocity = Math.max(
				-PHYSICS.topSpeedPxPerMs,
				Math.min(PHYSICS.topSpeedPxPerMs, this.velocity),
			);
		} else if (coasting) {
			this.velocity =
				base + (this.velocity - base) * Math.exp(-dt / PHYSICS.coastMs);
			if (Math.abs(this.velocity - base) <= 0.003) {
				this.velocity = base;
			}
		} else {
			this.velocity = base;
		}

		this.phase += this.velocity * dt;
		if (!this.held && Math.abs(this.phase) > PANEL.tilePx * 100) {
			this.phase = ((this.phase % PANEL.tilePx) + PANEL.tilePx) % PANEL.tilePx;
		}
		this.syncPhaseUniforms();

		// 2. Slow, velvety critically-damped Black <-> Stripes reveal flip per panel
		// Speed estimate fades once scrolling stops, so flips settle back to the velvety pace.
		this.scrollSpeed *= Math.exp(-dt / 150);
		if (this.flipActive) {
			const dtSec = dt / 1000;
			let stillMoving = false;

			for (const tile of this.tiles) {
				const omega = this.tileOmega(tile);
				const exp = Math.exp(-omega * dtSec);
				const x0 = tile.currentStep - tile.targetStep;
				const v0 = tile.stepVelocity;
				if (Math.abs(x0) <= 0.0012 && Math.abs(v0) <= 0.004) {
					if (tile.currentStep !== tile.targetStep || tile.stepVelocity !== 0) {
						tile.currentStep = tile.targetStep;
						tile.stepVelocity = 0;
						this.applyTilePose(tile);
					}
					continue;
				}
				const c2 = v0 + omega * x0;
				tile.currentStep = tile.targetStep + (x0 + c2 * dtSec) * exp;
				tile.stepVelocity = (v0 - omega * c2 * dtSec) * exp;
				if (
					Math.abs(tile.currentStep - tile.targetStep) <= 0.0012 &&
					Math.abs(tile.stepVelocity) <= 0.004
				) {
					tile.currentStep = tile.targetStep;
					tile.stepVelocity = 0;
				} else {
					stillMoving = true;
				}
				this.applyTilePose(tile);
			}
			this.flipActive = stillMoving;
		}

		return true;
	}

	dispose() {
		this.disposed = true;
		this.held = false;
		this.pointerId = null;
		this.pocketGeometry.dispose();
		this.cavityMaterial.dispose();
		this.rimMaterial.dispose();
		for (const tile of this.tiles) {
			tile.frontMesh.geometry.dispose();
			tile.backMesh.geometry.dispose();
			tile.rimMesh.geometry.dispose();
			tile.frontMaterial.dispose();
			tile.backMaterial.dispose();
			this.group.remove(tile.pivotGroup);
		}
		this.tiles.length = 0;
		this.hitTargets.length = 0;
	}
}
