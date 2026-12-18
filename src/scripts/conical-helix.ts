import * as THREE from 'three';
import Lenis from 'lenis';
import ghostPencilPathsUrl from '../assets/ghost-pencil-paths.png?url';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import {
	HtmlRibbonRenderer,
	PH2_SECTION_PX,
	RIBBON_HEIGHT_PX,
	type OutwardSurfaceSampler,
} from './ribbon-content';
import { WordmarkWaveOverlay } from './wordmark-wave';
import { initWordmarkAbout } from './wordmark-about';
import { HEADLINE_PANEL_PX, HeadlineDotMatrixOverlay } from './headline-dotmatrix';
import { LED_DOT_MASK_GLSL, LED_GRID, TricolorMarqueeClock } from './dot-matrix';
import { ScrollHintOverlay } from './scroll-hint';
import { Ph2ArrowsOverlay } from './ph2-arrows';
import { SocialStickersOverlay } from './social-stickers';
import { PH3_CARDS_WIDTH_PX, PH3_SECTION_PX, Ph3CardsOverlay } from './ph3-cards';
import { Ph3PapersOverlay } from './ph3-papers';
import { FIXED_PROJECT_POPOVERS, PROJECT_FACE_ANGLE, type CardPopoverHover, type FixedProjectId } from './card-popover';
import { SECTION_HEADER_PX, SectionHeaderOverlay } from './work-header';
import { DVD1_SECTION_PX, DVD1_WINDOW_PX, StripeDividerOverlay } from './stripe-divider';
import {
	createProjectMaskUniforms,
	MOSAIC_DITHER_GLSL,
	PROJECT_MOSAIC_MASKS_GLSL,
	projectMaskUniform,
} from './horizons-mask';
import { PJ1_LEFT_PX, PJ1_WIDTH_PX, Pj1HorizonsOverlay } from './pj1-horizons';
import { PJ2_LEFT_PX, PJ2_WIDTH_PX, Pj2MidnightOverlay } from './pj2-midnight';
import { BLOOM_PROJECT, PJ3_LEFT_PX, PJ3_WIDTH_PX } from './pj3-bloom';
import { PJ4_LEFT_PX, PJ4_WIDTH_PX, WARP_PROJECT } from './pj4-warp';
import { RibbonProjectOverlay } from './ribbon-project-overlay';
import { BacksideOverlay } from './backside-overlay';
import { PH4_SECTION_PX, Ph4Overlay } from './ph4-bento';
import { PH4_FOOTER_PX, Ph4FooterOverlay } from './ph4-footer';
import { Ph4Popover } from './ph4-popover';
import { Ph4Portal } from './ph4-portal';
import { DVD2_HOLES_GLSL, DVD2_SECTION_PX, Dvd2FlipDotsOverlay } from './dvd2-flipdots';
import { PH5_INTRO_WIDTH_PX, PH5_SECTION_PX, Ph5Overlay } from './ph5';
import { PH6_ALBUM_FOCUS_PX, Ph6Overlay } from './ph6';
import { Ph7Overlay } from './ph7';
import { createDvd3, dvd3SectionPx } from './dvd3';
import { SectionNav } from './section-nav';
import { PostSpiralLabel } from './dot-pixel-label';
import { CHAR_LIFT, CHAR_SWIPE, DotPixelLabelAnimator } from './dot-pixel-label-animation';
import { CurvedBackground } from './curved-background';

// The section nav's "About" lands with this much of PH5 (its photo and bio) past the front of the coil.
const PH5_INTRO_FOCUS_PX = 650;
// Width of each PH3 card (Hack Club, Purdue Hackers), for the nav's jump to its center.
const PH3_CARD_WIDTH_PX = 656;

const COIL_CONFIG: HelixConfig = {
	turns: 3,
	height: 12,
	radius: 7.4,
	taper: 0,
	startAngle: 118,
	startUncurl: 1,
	reverse: true,
	radialThickness: 0.8,
	faceHeight: 1.35,
	segments: 400,
};

const EDGE_WIDTH = 2;
const GHOST_TURNS = 6;
const GHOST_FPS = 8;
/** The ghost's lines are drawn as square pixels this many CSS px across, on a fixed screen grid. */
const GHOST_PIXEL_PX = 5;
/** How thick the ghost's lines are, in those pixels; under 1, the line is mostly the quarter pixels. */
const GHOST_LINE_PIXELS = 0.70;
/** Grey of the ghost's pixels on the white page (1 = white). */
const GHOST_INK = 0.95;
/**
 * Shared by the ghost's marks and corner lines: the vertex shader passes down the stroke's centreline where the
 * fragment is (`vCenter`, `vNormal`) and its two ends with the way it runs there, all in device pixels. The fragment
 * shader draws a whole pixel when its centre sits on the line; one the line only clips splits into quarters and draws
 * just the quarters on the line (Figma PdAVebRef47ubEgGalRoZO 20:5309), so curves step in half pixels.
 */
const GHOST_PIXEL_VARYINGS = 'varying vec2 vCenter, vNormal, vStart, vStartDir, vEnd, vEndDir;';
const GHOST_PIXEL_VERTEX = /* glsl */ `
	uniform vec2 viewport;
	uniform float pixelRatio, pixelSize;
	${GHOST_PIXEL_VARYINGS}

	vec2 toPx(vec4 clip) {
		return (clip.xy / clip.w * 0.5 + 0.5) * viewport * pixelRatio;
	}

	vec2 safeNormalize(vec2 v) {
		return v / max(length(v), 0.000001);
	}

	// Places this vertex, widened past the line and its ends by a pixel-block so every block the line claims is
	// fully covered, and hands the fragment shader the line's centre, normal and ends.
	void placePixelStroke(vec4 clip, vec2 px, vec2 dir, vec2 startPx, vec2 startDir, vec2 endPx, vec2 endDir) {
		float block = pixelSize * pixelRatio;
		vCenter = px;
		vNormal = vec2(-dir.y, dir.x);
		vStart = startPx;
		vStartDir = startDir;
		vEnd = endPx;
		vEndDir = endDir;
		vec2 offset = vNormal * position.y * 1.5 * block + dir * block * (step(0.999, position.x) - step(position.x, 0.001));
		gl_Position = clip;
		gl_Position.xy += offset / (viewport * pixelRatio) * 2.0 * clip.w;
	}
`;
const GHOST_PIXEL_FRAGMENT = /* glsl */ `
	uniform float ink, opacity, pixelRatio, pixelSize, lineThickness;
	${GHOST_PIXEL_VARYINGS}

	void main() {
		float block = pixelSize * pixelRatio;
		float halfWidth = 0.5 * lineThickness * block;
		vec2 c = (floor(gl_FragCoord.xy / block) + 0.5) * block;
		// Whole pixel when a quarter pixel's reach from its centre stays inside the line; otherwise quarters.
		if (abs(dot(c - vCenter, vNormal)) > halfWidth - 0.25 * block) {
			float quarter = 0.5 * block;
			c = (floor(gl_FragCoord.xy / quarter) + 0.5) * quarter;
			if (abs(dot(c - vCenter, vNormal)) > halfWidth) discard;
		}
		if (dot(c - vStart, vStartDir) < 0.0 || dot(c - vEnd, vEndDir) > 0.0) discard;
		gl_FragColor = vec4(vec3(ink), opacity);
	}
`;
/** How far the pencil lines travel per radian scrolled; they only move while the coil scrolls. */
const GHOST_SCROLL_SPEED = 1;
/**
 * The ghost's corner lines are pencil strokes laid end to end, each this many radians long. GHOST_EDGE_PAD is the
 * off-screen run-up a stroke wraps through, so it must exceed the longest stroke.
 */
const GHOST_EDGE_STROKE = [0.25, 0.5] as const;
const GHOST_EDGE_PAD = 0.6;
/** The coil draws at most this often (ms), and less often while another app has focus, so the tab doesn't hog the GPU. */
const FRAME_MS = 1000 / 60;
const UNFOCUSED_FRAME_MS = 1000 / 30;
/** Most device pixels the coil renders; a bigger window renders below its devicePixelRatio and is scaled up. */
const MAX_RENDER_PIXELS = 5_000_000;
const renderPixelRatio = (width: number, height: number) =>
	Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(MAX_RENDER_PIXELS / Math.max(1, width * height)));

const CAMERA_CONFIG = {
	perspective: 0.4,
	distance: 9.7,
	elevation: 10,
	offsetY: -2.25,
	startRot: 16,
	lockAxis: true,
} as const;

export interface HelixConfig {
	turns: number;
	height: number;
	radius: number;
	taper: number;
	startAngle: number;
	startUncurl: number;
	reverse: boolean;
	radialThickness: number;
	faceHeight: number;
	segments: number;
}

interface HelixMeshData {
	ghostGeometry: THREE.BufferGeometry;
	edgeGeometry: THREE.BufferGeometry;
	outwardGeometry: THREE.BufferGeometry;
	otherFacesGeometry: THREE.BufferGeometry;
	outwardSampler: OutwardSurfaceSampler;
	staticEdgePositions: number[];
	centerline: THREE.Vector3[];
	segmentCenterY: Float32Array;
	rings: THREE.Vector3[][];
	segmentRings: THREE.Vector3[][];
	quadNormals: THREE.Vector3[][];
	quadCenters: THREE.Vector3[][];
	segments: number;
}

function buildConicalHelixData(cfg: HelixConfig): HelixMeshData {
	const segments = Math.max(16, Math.round(cfg.segments));
	const {
		turns,
		height,
		radius,
		taper,
		startAngle,
		startUncurl,
		reverse,
		radialThickness,
		faceHeight,
	} = cfg;

	const topRadius = taper < 0 ? Math.max(0.15, radius * (1 + taper)) : radius;
	const bottomRadius =
		taper > 0 ? Math.max(0.15, radius * (1 - taper)) : radius;

	const startRad = (startAngle * Math.PI) / 180;
	const dir = reverse ? -1 : 1;
	const dTheta = dir * Math.PI * 2 * turns;
	const dr = bottomRadius - topRadius;
	const dy = -height;
	const halfA = radialThickness * 0.5;
	const halfB = faceHeight * 0.5;

	// Helper for the standard circular/tapered helix at parameter t in [0, 1]
	const evalHelixAtT = (t: number) => {
		const theta = startRad + dTheta * t;
		const cosT = Math.cos(theta);
		const sinT = Math.sin(theta);
		const r = topRadius + dr * t;
		const y = height * (0.5 - t);
		const center = new THREE.Vector3(r * cosT, y, r * sinT);
		const tangent = new THREE.Vector3(
			dr * cosT - r * dTheta * sinT,
			dy,
			dr * sinT + r * dTheta * cosT,
		).normalize();
		const radial = new THREE.Vector3(cosT, 0, sinT);
		const U = radial
			.clone()
			.addScaledVector(tangent, -radial.dot(tangent))
			.normalize();
		const V = new THREE.Vector3().crossVectors(tangent, U).normalize();
		return { center, tangent, U, V };
	};

	// Precompute smooth clothoid uncurl table for t in [0, tJoin] so the start edge
	// straightens outward to the left instead of curling back into -Z
	const uncurlAmt = THREE.MathUtils.clamp(startUncurl, 0, 1);
	const bendDeg = 10;
	const thetaJoinDeg = reverse ? 90 - bendDeg : 90 + bendDeg;
	const angleSpanDeg = reverse
		? startAngle - thetaJoinDeg
		: thetaJoinDeg - startAngle;
	const tJoin =
		uncurlAmt > 0.001 && angleSpanDeg > 2
			? THREE.MathUtils.clamp(angleSpanDeg / (360 * turns), 0, 0.25)
			: 0;

	interface CurveFrame {
		center: THREE.Vector3;
		tangent: THREE.Vector3;
		U: THREE.Vector3;
		V: THREE.Vector3;
	}

	const uncurlSamples = 120;
	const uncurlTable: CurveFrame[] = [];

	if (tJoin > 0) {
		const joinFrame = evalHelixAtT(tJoin);
		const rJoin = topRadius + dr * tJoin;
		const Ltotal = tJoin * Math.abs(dTheta) * rJoin;
		const Lbend = 3 * rJoin * ((bendDeg * Math.PI) / 180);
		const uBend = Math.min(1, Lbend / Math.max(0.001, Ltotal));
		const ds = Ltotal / uncurlSamples;

		const horizSpeed =
			Math.hypot(joinFrame.tangent.x, joinFrame.tangent.z) || 1;
		const psi0 = Math.atan2(joinFrame.tangent.z, joinFrame.tangent.x);
		const m0 = joinFrame.tangent.y / horizSpeed;

		const evalBendFactor = (u: number) =>
			u < uBend ? (1 - u / uBend) ** 2 : 0;
		const evalCurv = (u: number) =>
			(1 / rJoin) * (1 - uncurlAmt * (1 - evalBendFactor(u)));

		// Step backward from tJoin (u = 0) out to t = 0 (u = 1),
		// uncurling horizontally while preserving the helix's constant vertical rise (m0)
		const revFrames: CurveFrame[] = [joinFrame];
		const pos = joinFrame.center.clone();
		let psi = psi0;

		for (let i = 1; i <= uncurlSamples; i++) {
			const uMid = (i - 0.5) / uncurlSamples;
			const kMid = evalCurv(uMid);

			const psiMid = psi - dir * kMid * ds * 0.5;
			pos.x -= Math.cos(psiMid) * ds;
			pos.z -= Math.sin(psiMid) * ds;
			pos.y -= m0 * ds;
			psi -= dir * kMid * ds;

			const cosP = Math.cos(psi);
			const sinP = Math.sin(psi);
			const tangent = new THREE.Vector3(cosP, m0, sinP).normalize();
			const outwardHoriz = new THREE.Vector3(sinP * dir, 0, -cosP * dir);
			const U = outwardHoriz
				.clone()
				.addScaledVector(tangent, -outwardHoriz.dot(tangent))
				.normalize();
			const V = new THREE.Vector3().crossVectors(tangent, U).normalize();

			revFrames.push({ center: pos.clone(), tangent, U, V });
		}

		// Reverse so index 0 is t = 0 (outer straight start) and index uncurlSamples is t = tJoin
		for (let i = revFrames.length - 1; i >= 0; i--) {
			uncurlTable.push(revFrames[i]);
		}
	}

	const evalRawCurveAtT = (t: number): CurveFrame => {
		if (tJoin > 0 && t < tJoin) {
			const fIdx = (t / tJoin) * uncurlSamples;
			const i0 = Math.min(uncurlSamples - 1, Math.max(0, Math.floor(fIdx)));
			const frac = fIdx - i0;
			const a = uncurlTable[i0];
			const b = uncurlTable[i0 + 1];
			const center = a.center.clone().lerp(b.center, frac);
			const tangent = a.tangent.clone().lerp(b.tangent, frac).normalize();
			const U = a.U.clone().lerp(b.U, frac).normalize();
			const V = new THREE.Vector3().crossVectors(tangent, U).normalize();
			return { center, tangent, U, V };
		}
		return evalHelixAtT(t);
	};

	// Cross-section corner order per ring (right-handed T, U, V frame):
	// 0: outer (+a*U - b*V)
	// 1: outer (+a*U + b*V)
	// 2: inner (-a*U + b*V)
	// 3: inner (-a*U - b*V)
	const rings: THREE.Vector3[][] = [];
	const centerline: THREE.Vector3[] = [];
	const outwardMidPts: THREE.Vector3[] = [];
	const bounds = new THREE.Box3();

	for (let i = 0; i <= segments; i++) {
		const t = i / segments;
		const frame = evalRawCurveAtT(t);

		const aU = frame.U.clone().multiplyScalar(halfA);
		const bV = frame.V.clone().multiplyScalar(halfB);
		centerline.push(frame.center.clone());
		outwardMidPts.push(frame.center.clone().add(aU));

		const ring = [
			frame.center.clone().add(aU).sub(bV),
			frame.center.clone().add(aU).add(bV),
			frame.center.clone().sub(aU).add(bV),
			frame.center.clone().sub(aU).sub(bV),
		];
		for (const pt of ring) bounds.expandByPoint(pt);
		rings.push(ring);
	}

	// Center vertically only so the spiral's true symmetry axis stays strictly on (x=0, z=0)
	const boxCenter = bounds.getCenter(new THREE.Vector3());
	for (const pt of centerline) pt.y -= boxCenter.y;
	for (const ring of rings) {
		for (const pt of ring) pt.y -= boxCenter.y;
	}

	// Build outward-face arc-length table for exact 1:1 ribbon artwork mapping
	const outwardArcTable = new Float64Array(segments + 1);
	for (let i = 1; i <= segments; i++) {
		outwardArcTable[i] =
			outwardArcTable[i - 1] + outwardMidPts[i].distanceTo(outwardMidPts[i - 1]);
	}
	const totalOutwardLength = outwardArcTable[segments];
	const worldPerPx = faceHeight / RIBBON_HEIGHT_PX;

	const findTAtArc = (s: number) => {
		const clamped = THREE.MathUtils.clamp(s, 0, totalOutwardLength);
		let lo = 0;
		let hi = segments;
		while (lo < hi) {
			const mid = (lo + hi) >> 1;
			if (outwardArcTable[mid] < clamped) lo = mid + 1;
			else hi = mid;
		}
		const i1 = Math.max(1, lo);
		const i0 = i1 - 1;
		const span = outwardArcTable[i1] - outwardArcTable[i0] || 1;
		const frac = (clamped - outwardArcTable[i0]) / span;
		return (i0 + frac) / segments;
	};

	const outwardSampler: OutwardSurfaceSampler = {
		totalOutwardLength,
		sampleAtOutwardArc(s: number) {
			const t = findTAtArc(s);
			const frame = evalRawCurveAtT(t);
			const center = frame.center.clone();
			center.y -= boxCenter.y;
			const upDir = frame.V.y >= 0 ? frame.V : frame.V.clone().negate();
			const rightDir = new THREE.Vector3()
				.crossVectors(upDir, frame.U)
				.normalize();
			return {
				center,
				tangent: frame.tangent,
				U: frame.U,
				upDir,
				forwardIsRight: frame.tangent.dot(rightDir) >= 0,
			};
		},
	};

	// Build longitudinal helix spans so PH3 (Work), PJ1 (Projects/Horizons) and PH5 (About) step up into
	// 256px-tall spiral sections that carry their LED marquees directly on the black outward face.
	// The PH4 footer hangs below the ribbon the same way: that stretch of the spiral drops by its height.
	const extraTopWorld = SECTION_HEADER_PX.extraTop * worldPerPx;
	const extraBottomWorld = PH4_FOOTER_PX.extraBottom * worldPerPx;
	const raisedSections = [
		{ leftPx: PH3_SECTION_PX.left, rightPx: PH3_SECTION_PX.right },
		{ leftPx: PJ1_LEFT_PX, rightPx: PH4_SECTION_PX.left + PH4_SECTION_PX.width },
		// About: PH5's photo and bio, not the favourite things after them.
		{ leftPx: PH5_SECTION_PX.left, rightPx: PH5_SECTION_PX.left + PH5_INTRO_WIDTH_PX },
	];
	const loweredSections = [
		{ leftPx: PH4_FOOTER_PX.left, rightPx: PH4_FOOTER_PX.left + PH4_FOOTER_PX.width },
	];

	interface SpanRing {
		ring: THREE.Vector3[];
		sPx: number;
		centerY: number;
		topOuterIdx: number;
		topInnerIdx: number;
		botOuterIdx: number;
		botInnerIdx: number;
		tangent: THREE.Vector3;
	}

	const buildSpanRing = (t: number, sPx: number, raised: boolean, lowered: boolean): SpanRing => {
		const frame = evalRawCurveAtT(t);
		const aU = frame.U.clone().multiplyScalar(halfA);
		const bV = frame.V.clone().multiplyScalar(halfB);
		const upDir = frame.V.y >= 0 ? frame.V : frame.V.clone().negate();
		const topOuterIdx = frame.V.y >= 0 ? 1 : 0;
		const topInnerIdx = frame.V.y >= 0 ? 2 : 3;
		const botOuterIdx = frame.V.y >= 0 ? 0 : 1;
		const botInnerIdx = frame.V.y >= 0 ? 3 : 2;
		const centerY = frame.center.clone();
		centerY.y -= boxCenter.y;

		const ring = [
			centerY.clone().add(aU).sub(bV),
			centerY.clone().add(aU).add(bV),
			centerY.clone().sub(aU).add(bV),
			centerY.clone().sub(aU).sub(bV),
		];
		if (raised) {
			const raise = upDir.clone().multiplyScalar(extraTopWorld);
			ring[topOuterIdx].add(raise);
			ring[topInnerIdx].add(raise);
		}
		if (lowered) {
			const drop = upDir.clone().multiplyScalar(-extraBottomWorld);
			ring[botOuterIdx].add(drop);
			ring[botInnerIdx].add(drop);
		}
		return { ring, sPx, centerY: centerY.y, topOuterIdx, topInnerIdx, botOuterIdx, botInnerIdx, tangent: frame.tangent };
	};

	const collectSpanRings = (
		tA: number,
		tB: number,
		startArc: number,
		raised: boolean,
		lowered: boolean,
	): SpanRing[] => {
		const eps = 1e-6;
		const tList = [tA];
		for (let i = 0; i <= segments; i++) {
			const t = i / segments;
			if (t > tA + eps && t < tB - eps) {
				tList.push(t);
			}
		}
		tList.push(tB);

		const result: SpanRing[] = [];
		let prevPt: THREE.Vector3 | null = null;
		let arc = startArc;
		for (let idx = 0; idx < tList.length; idx++) {
			const t = tList[idx];
			const frame = evalRawCurveAtT(t);
			const midPt = frame.center.clone().addScaledVector(frame.U, halfA);
			if (idx > 0 && prevPt) {
				arc += midPt.distanceTo(prevPt);
			}
			prevPt = midPt;
			result.push(buildSpanRing(t, arc / worldPerPx, raised, lowered));
		}
		return result;
	};

	const spans: { rings: SpanRing[]; raised: boolean; lowered: boolean }[] = [];
	// Cut the spiral at every section edge; each stretch between two edges is raised, lowered, both or neither.
	const edgesPx = [...new Set([...raisedSections, ...loweredSections].flatMap(({ leftPx, rightPx }) => [leftPx, rightPx]))]
		.sort((a, b) => a - b);
	const within = (sections: typeof raisedSections, px: number) =>
		sections.some(({ leftPx, rightPx }) => px >= leftPx && px < rightPx);
	let cursorT = 0;
	let cursorArc = 0;
	for (let i = 0; i <= edgesPx.length; i++) {
		const startPx = i === 0 ? 0 : edgesPx[i - 1];
		const isLast = i === edgesPx.length;
		const endArc = isLast ? totalOutwardLength : Math.min(totalOutwardLength, edgesPx[i] * worldPerPx);
		const tEnd = isLast ? 1 : findTAtArc(endArc);
		if (tEnd <= cursorT + 1e-6) continue;
		const raised = within(raisedSections, startPx);
		const lowered = within(loweredSections, startPx);
		spans.push({ rings: collectSpanRings(cursorT, tEnd, cursorArc, raised, lowered), raised, lowered });
		cursorT = tEnd;
		cursorArc = endArc;
	}

	const outwardPos: number[] = [];
	const outwardUv: number[] = [];
	const otherPos: number[] = [];
	const segmentRings: THREE.Vector3[][] = [];
	const segmentCenterYList: number[] = [];
	const staticEdgePositions: number[] = [];
	const quadNormals: THREE.Vector3[][] = [[], [], [], []];
	const quadCenters: THREE.Vector3[][] = [[], [], [], []];
	const edge1 = new THREE.Vector3();
	const edge2 = new THREE.Vector3();

	const pushTri = (
		target: number[],
		a: THREE.Vector3,
		b: THREE.Vector3,
		c: THREE.Vector3,
	) => {
		target.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
	};

	const pushEdge = (a: THREE.Vector3, b: THREE.Vector3) => {
		staticEdgePositions.push(a.x, a.y, a.z, b.x, b.y, b.z);
	};

	const pushOrientedQuad = (
		a: THREE.Vector3,
		b: THREE.Vector3,
		c: THREE.Vector3,
		d: THREE.Vector3,
		wantNormal: THREE.Vector3,
	) => {
		edge1.subVectors(b, a);
		edge2.subVectors(c, a);
		if (new THREE.Vector3().crossVectors(edge1, edge2).dot(wantNormal) >= 0) {
			pushTri(otherPos, a, b, c);
			pushTri(otherPos, a, c, d);
		} else {
			pushTri(otherPos, a, c, b);
			pushTri(otherPos, a, d, c);
		}
	};

	// 4 longitudinal faces across each span
	for (const span of spans) {
		for (let i = 0; i < span.rings.length - 1; i++) {
			const sr0 = span.rings[i];
			const sr1 = span.rings[i + 1];
			const r0 = sr0.ring;
			const r1 = sr1.ring;
			segmentRings.push(r0);
			segmentCenterYList.push(sr0.centerY);

			for (let f = 0; f < 4; f++) {
				const k0 = f;
				const k1 = (f + 1) & 3;
				const target = f === 0 ? outwardPos : otherPos;

				const v00 = r0[k0];
				const v01 = r0[k1];
				const v11 = r1[k1];
				const v10 = r1[k0];

				pushTri(target, v00, v01, v11);
				pushTri(target, v00, v11, v10);

				if (f === 0) {
					const topRow = span.raised ? -SECTION_HEADER_PX.extraTop : 0;
					const botRow = RIBBON_HEIGHT_PX + (span.lowered ? PH4_FOOTER_PX.extraBottom : 0);
					const row0 = r0[0].y >= r0[1].y ? topRow : botRow;
					const row1 = r0[0].y >= r0[1].y ? botRow : topRow;
					outwardUv.push(
						sr0.sPx, row0, sr0.sPx, row1, sr1.sPx, row1,
						sr0.sPx, row0, sr1.sPx, row1, sr1.sPx, row0,
					);
				}

				edge1.subVectors(v01, v00);
				edge2.subVectors(v10, v00);
				const normal = new THREE.Vector3().crossVectors(edge1, edge2).normalize();
				const center = new THREE.Vector3()
					.add(v00)
					.add(v01)
					.add(v11)
					.add(v10)
					.multiplyScalar(0.25);

				quadNormals[f].push(normal);
				quadCenters[f].push(center);
			}

			for (let c = 0; c < 4; c++) {
				pushEdge(r0[c], r1[c]);
			}
		}
	}

	const pushStepCap = (from: SpanRing, to: SpanRing, wantNormal: THREE.Vector3, outerIdx: number, innerIdx: number) => {
		const a = from.ring[outerIdx];
		const b = to.ring[outerIdx];
		const c = to.ring[innerIdx];
		const d = from.ring[innerIdx];
		pushOrientedQuad(a, b, c, d, wantNormal);
		pushEdge(a, b);
		pushEdge(b, c);
		pushEdge(c, d);
		pushEdge(d, a);
	};

	// Step caps at every boundary where the top or the bottom of the spiral steps out or back in.
	for (let i = 0; i < spans.length - 1; i++) {
		const prev = spans[i];
		const next = spans[i + 1];
		const prevLast = prev.rings[prev.rings.length - 1];
		const nextFirst = next.rings[0];
		const facing = (steppingOut: boolean) => (steppingOut ? prevLast.tangent.clone().negate() : prevLast.tangent);
		if (prev.raised !== next.raised) {
			pushStepCap(prevLast, nextFirst, facing(next.raised), prevLast.topOuterIdx, prevLast.topInnerIdx);
		}
		if (prev.lowered !== next.lowered) {
			pushStepCap(prevLast, nextFirst, facing(next.lowered), prevLast.botOuterIdx, prevLast.botInnerIdx);
		}
	}

	// Start cap (t = 0, outward normal = -T) -> WHITE
	const startRing = spans[0].rings[0].ring;
	pushTri(otherPos, startRing[0], startRing[3], startRing[2]);
	pushTri(otherPos, startRing[0], startRing[2], startRing[1]);

	// End cap (t = 1, outward normal = +T) -> WHITE
	const lastSpan = spans[spans.length - 1];
	const endRing = lastSpan.rings[lastSpan.rings.length - 1].ring;
	pushTri(otherPos, endRing[0], endRing[1], endRing[2]);
	pushTri(otherPos, endRing[0], endRing[2], endRing[3]);

	for (let c = 0; c < 4; c++) {
		const next = (c + 1) & 3;
		pushEdge(startRing[c], startRing[next]);
		pushEdge(endRing[c], endRing[next]);
	}

	const outwardGeometry = new THREE.BufferGeometry();
	outwardGeometry.setAttribute(
		'position',
		new THREE.Float32BufferAttribute(outwardPos, 3),
	);
	outwardGeometry.setAttribute(
		'uv',
		new THREE.Float32BufferAttribute(outwardUv, 2),
	);
	outwardGeometry.computeVertexNormals();

	const otherFacesGeometry = new THREE.BufferGeometry();
	otherFacesGeometry.setAttribute(
		'position',
		new THREE.Float32BufferAttribute(otherPos, 3),
	);
	otherFacesGeometry.computeVertexNormals();
	const segmentCenterY = Float32Array.from(segmentCenterYList);

	// Each strip starts in the end-cap plane. The shader carries it down the coil by
	// rotating around Y and translating by the same pitch as the solid ribbon.
	const travel = GHOST_TURNS * 2 * Math.PI;
	const strokeStarts: number[] = [];
	const strokeAxes: number[] = [];
	const strokeMotions: number[] = [];
	const strokeGaps: number[] = [];
	// Every corner trails a pencil line (edgeGeometry below) pieced together from pencil strokes laid end to end.
	// Only the outward face (corners 0–1) carries loose marks through its interior.
	const edgeStarts: number[] = [];
	const edgeAxes: number[] = [];
	const edgeSpans: number[] = [];
	const edgeCycle = travel + GHOST_EDGE_PAD;
	for (let face = 0; face < 4; face++) {
		const start = endRing[face];
		const across = endRing[(face + 1) % 4].clone().sub(start);
		const previousSide = endRing[(face + 3) % 4].clone().sub(start).normalize();
		const nextSide = across.clone().normalize();
		// Stroke lengths fill one wrap cycle exactly, so the chain stays seamless as it scrolls round.
		const slots: number[] = [];
		let filled = 0;
		while (filled < edgeCycle) {
			const slot = THREE.MathUtils.randFloat(...GHOST_EDGE_STROKE);
			slots.push(slot);
			filled += slot;
		}
		let slotStart = 0;
		for (const slot of slots) {
			const scaled = slot * edgeCycle / filled;
			edgeStarts.push(start.x, start.y, start.z);
			edgeAxes.push(nextSide.x, nextSide.y, nextSide.z);
			// Where in the cycle it starts, its length (a hair over its slot, so the joins never gap), which of the
			// straight pencil paths it draws, and a seed that staggers its boil.
			edgeSpans.push(slotStart / edgeCycle, scaled * 1.02, Math.floor(Math.random() * 3), Math.floor(Math.random() * 2));
			slotStart += scaled;
		}
		const rows = face === 0 ? 9 : 1;
		for (let row = 1; row < rows; row++) {
			const point = start.clone().addScaledVector(across, row / rows);
			const radius = Math.hypot(point.x, point.z);
			const count = Math.ceil(travel * radius / (faceHeight * 4.7));
			const stride = travel / count;
			const phase = Math.random();
			const speed = THREE.MathUtils.randFloat(0.45, 1.25);
			for (let bar = 0; bar < count; bar++) {
				// Scatter in the ring's local coordinates so the loose bands follow the helix.
				const alongFace = THREE.MathUtils.randFloat(-1, 1) * faceHeight * 0.17;
				const inDepth = THREE.MathUtils.randFloat(-1, 1) * radialThickness * 0.16;
				const origin = point.clone()
					.addScaledVector(nextSide, alongFace)
					.addScaledVector(previousSide, inDepth);
				const offset = (bar + phase + THREE.MathUtils.randFloatSpread(0.6)) / count;
				const length = stride * THREE.MathUtils.randFloat(0.16, 0.42);
				strokeStarts.push(origin.x, origin.y, origin.z);
				strokeAxes.push(nextSide.x, nextSide.y, nextSide.z);
				strokeMotions.push(offset, speed, length, Math.floor(Math.random() * 10));
				// Each bar starts a little past the ribbon's end cap; sqrt skews the gaps long, so few marks start close.
				strokeGaps.push(faceHeight * (0.08 + 0.4 * Math.sqrt(Math.random())) / Math.hypot(origin.x, origin.z));
			}
		}
	}
	// A shared subdivided strip bends each bar around the coil in one instanced draw.
	const ghostGeometry = new THREE.InstancedBufferGeometry();
	const strip: number[] = [];
	const indices: number[] = [];
	for (let step = 0; step <= 32; step++) {
		strip.push(step / 32, -1, 0, step / 32, 1, 0);
		const n = step * 2;
		if (step > 0) indices.push(n - 2, n - 1, n, n, n - 1, n + 1);
	}
	ghostGeometry.setAttribute('position', new THREE.Float32BufferAttribute(strip, 3));
	ghostGeometry.setAttribute('strokeStart', new THREE.InstancedBufferAttribute(new Float32Array(strokeStarts), 3));
	ghostGeometry.setAttribute('strokeAxis', new THREE.InstancedBufferAttribute(new Float32Array(strokeAxes), 3));
	ghostGeometry.setAttribute('barMotion', new THREE.InstancedBufferAttribute(new Float32Array(strokeMotions), 4));
	ghostGeometry.setAttribute('strokeGap', new THREE.InstancedBufferAttribute(new Float32Array(strokeGaps), 1));
	ghostGeometry.setIndex(indices);
	ghostGeometry.instanceCount = strokeStarts.length / 3;
	const ghostDrop = height * GHOST_TURNS / turns;
	const boundRadius = bottomRadius + halfA + halfB;
	ghostGeometry.boundingBox = new THREE.Box3(
		new THREE.Vector3(-boundRadius, bounds.min.y - boxCenter.y - ghostDrop, -boundRadius),
		new THREE.Vector3(boundRadius, Math.max(...endRing.map(p => p.y)), boundRadius),
	);
	ghostGeometry.boundingSphere = ghostGeometry.boundingBox.getBoundingSphere(new THREE.Sphere());

	// One strip per corner stroke, stepped finely enough to keep its curve round.
	const edgeGeometry = new THREE.InstancedBufferGeometry();
	const edgeSteps = 47;
	const edgeStrip: number[] = [];
	const edgeIndices: number[] = [];
	for (let step = 0; step <= edgeSteps; step++) {
		edgeStrip.push(step / edgeSteps, -1, 0, step / edgeSteps, 1, 0);
		const n = step * 2;
		if (step > 0) edgeIndices.push(n - 2, n - 1, n, n, n - 1, n + 1);
	}
	edgeGeometry.setAttribute('position', new THREE.Float32BufferAttribute(edgeStrip, 3));
	edgeGeometry.setAttribute('strokeStart', new THREE.InstancedBufferAttribute(new Float32Array(edgeStarts), 3));
	edgeGeometry.setAttribute('strokeAxis', new THREE.InstancedBufferAttribute(new Float32Array(edgeAxes), 3));
	edgeGeometry.setAttribute('edgeSpan', new THREE.InstancedBufferAttribute(new Float32Array(edgeSpans), 4));
	edgeGeometry.setIndex(edgeIndices);
	edgeGeometry.instanceCount = edgeStarts.length / 3;
	edgeGeometry.boundingBox = ghostGeometry.boundingBox.clone();
	edgeGeometry.boundingSphere = ghostGeometry.boundingSphere.clone();

	return {
		ghostGeometry,
		edgeGeometry,
		outwardGeometry,
		otherFacesGeometry,
		outwardSampler,
		staticEdgePositions,
		centerline,
		segmentCenterY,
		rings,
		segmentRings,
		quadNormals,
		quadCenters,
		segments: segmentRings.length,
	};
}

export function mountConicalHelix(canvas: HTMLCanvasElement): () => void {
	const getViewportSize = () => ({
		width: Math.max(1, canvas.clientWidth || window.innerWidth),
		height: Math.max(1, canvas.clientHeight || window.innerHeight),
	});

	const initialSize = getViewportSize();

	const renderer = new THREE.WebGLRenderer({
		canvas,
		antialias: true,
		alpha: true,
	});
	renderer.setPixelRatio(renderPixelRatio(initialSize.width, initialSize.height));
	renderer.setSize(initialSize.width, initialSize.height, false);
	renderer.setClearColor(0xffffff, 1);

	const frontCanvas = document.getElementById('helix-front-canvas') as HTMLCanvasElement | null;
	const frontCtx = frontCanvas?.getContext('2d') ?? null;

	const scene = new THREE.Scene();
	const whiteBg = new THREE.Color(0xffffff);
	scene.background = whiteBg;

	const initialAspect = initialSize.width / initialSize.height;
	const camera = new THREE.PerspectiveCamera(66, initialAspect, 0.1, 100);

	const controls = new OrbitControls(camera, canvas);
	controls.enableDamping = true;
	controls.dampingFactor = 0.06;
	controls.enableRotate = false;
	controls.enableZoom = false;
	controls.enablePan = false;
	controls.autoRotate = false;

	let needsRender = true;
	let disposed = false;
	let rafId: number | null = null;
	function scheduleFrame() {
		if (rafId === null && !disposed && !document.hidden) {
			rafId = requestAnimationFrame(animate);
		}
	}
	const requestRender = () => {
		needsRender = true;
		scheduleFrame();
	};
	let targetScrollAngle = 0;
	let currentScrollAngle = 0;
	let lastWheelTime = -Infinity;
	let arrowsScrollActive = false;
	const projVec = new THREE.Vector3();

	const REF_FOV_TAN = Math.tan((66 * Math.PI) / 360);
	const perspToFov = (strength: number) => 1 + strength * 84;

	const getResponsiveDist = (distance: number) =>
		camera.aspect < 1.15
			? distance * (1.15 / Math.max(0.5, camera.aspect))
			: distance;

	const applyAxisLock = (locked: boolean, polarAngle?: number) => {
		if (locked) {
			const phi = polarAngle ?? controls.getPolarAngle();
			controls.minPolarAngle = phi;
			controls.maxPolarAngle = phi;
		} else {
			controls.minPolarAngle = 0;
			controls.maxPolarAngle = Math.PI;
		}
	};

	const computeTopTwoRingsTargetY = (
		horiz: number,
		dy: number,
		az: number,
		halfViewHeight: number,
		offsetY: number,
	) => {
		const targetMidNdc = halfViewHeight > 0 ? offsetY / halfViewHeight : 0;
		const focusFrac = Math.min(1, 2 / Math.max(0.5, COIL_CONFIG.turns));
		const maxIdx = Math.max(
			1,
			Math.min(
				data.rings.length - 1,
				Math.round(focusFrac * (data.rings.length - 1)),
			),
		);
		let targetY = 0;
		for (let iter = 0; iter < 3; iter++) {
			camera.position.set(
				horiz * Math.sin(az),
				dy + targetY,
				horiz * Math.cos(az),
			);
			camera.lookAt(0, targetY, 0);
			camera.updateMatrixWorld();

			let minY = Infinity;
			let maxY = -Infinity;
			const step = Math.max(1, Math.floor(maxIdx / 80));
			for (let i = 0; i <= maxIdx; i += step) {
				for (const pt of data.rings[i]) {
					projVec.copy(pt).project(camera);
					if (projVec.y < minY) minY = projVec.y;
					if (projVec.y > maxY) maxY = projVec.y;
				}
			}
			for (const pt of data.rings[maxIdx]) {
				projVec.copy(pt).project(camera);
				if (projVec.y < minY) minY = projVec.y;
				if (projVec.y > maxY) maxY = projVec.y;
			}
			targetY += ((minY + maxY) * 0.5 - targetMidNdc) * halfViewHeight;
		}
		return targetY;
	};

	const setCameraSpherical = (
		distance: number,
		elevationDeg: number,
		perspectiveStrength: number,
		offsetY: number,
		azimuthRad?: number,
	) => {
		const fovDeg = perspToFov(perspectiveStrength);
		const fovTan = Math.tan((fovDeg * Math.PI) / 360);
		const halfViewHeight = getResponsiveDist(distance) * REF_FOV_TAN;
		// Dolly-zoom: adjust actual distance with FOV so apparent coil size stays constant
		const actualDist = halfViewHeight / fovTan;

		camera.fov = fovDeg;
		camera.near = Math.max(0.1, actualDist - 25);
		camera.far = actualDist + 40;
		camera.updateProjectionMatrix();

		const elevRad = (elevationDeg * Math.PI) / 180;
		const az =
			azimuthRad !== undefined
				? azimuthRad
				: Math.atan2(
						camera.position.x - controls.target.x,
						camera.position.z - controls.target.z,
					);
		const horiz = actualDist * Math.cos(elevRad);
		const dy = actualDist * Math.sin(elevRad);

		const baseAz = (CAMERA_CONFIG.startRot * Math.PI) / 180;
		const baseTargetY = computeTopTwoRingsTargetY(
			horiz,
			dy,
			baseAz,
			halfViewHeight,
			offsetY,
		);
		const pitchPerRad =
			COIL_CONFIG.height / (Math.PI * 2 * Math.max(0.5, COIL_CONFIG.turns));
		const targetY = baseTargetY - currentScrollAngle * pitchPerRad;

		controls.minPolarAngle = 0;
		controls.maxPolarAngle = Math.PI;
		controls.target.set(0, targetY, 0);
		camera.position.set(
			horiz * Math.sin(az),
			dy + targetY,
			horiz * Math.cos(az),
		);
		camera.lookAt(controls.target);
		controls.update();
		applyAxisLock(CAMERA_CONFIG.lockAxis, Math.PI * 0.5 - elevRad);
		requestRender();
	};

	const data: HelixMeshData = buildConicalHelixData(COIL_CONFIG);
	const scrollDirSign = COIL_CONFIG.reverse ? 1 : -1;
	const RIBBON_PX_PER_RAD = COIL_CONFIG.radius * RIBBON_HEIGHT_PX / COIL_CONFIG.faceHeight;
	const wrappedRibbonAngle = (positionPx: number) => {
		const arc = positionPx * COIL_CONFIG.faceHeight / RIBBON_HEIGHT_PX;
		const { center } = data.outwardSampler.sampleAtOutwardArc(arc);
		const startAngle = THREE.MathUtils.degToRad(CAMERA_CONFIG.startRot);
		return (Math.atan2(center.x, center.z) - startAngle) * scrollDirSign;
	};
	const fullTurn = 2 * Math.PI;
	const firstProjectStartAngle = THREE.MathUtils.euclideanModulo(wrappedRibbonAngle(PJ1_LEFT_PX), fullTurn);
	const angleAtRibbonPosition = (positionPx: number) => {
		const angle = wrappedRibbonAngle(positionPx);
		// The azimuth wraps each turn. Use ribbon length from the first project to pick the turn.
		const estimate = firstProjectStartAngle + (positionPx - PJ1_LEFT_PX) / RIBBON_PX_PER_RAD;
		return angle + Math.round((estimate - angle) / fullTurn) * fullTurn;
	};

	setCameraSpherical(
		CAMERA_CONFIG.distance,
		CAMERA_CONFIG.elevation,
		CAMERA_CONFIG.perspective,
		CAMERA_CONFIG.offsetY,
		(CAMERA_CONFIG.startRot * Math.PI) / 180,
	);

	const helixGroup = new THREE.Group();
	scene.add(helixGroup);
	// Each texture row stores a sampled centerline from Figma 170:2854.
	const pencilPaths = new THREE.TextureLoader().load(ghostPencilPathsUrl, requestRender);
	pencilPaths.flipY = false;
	pencilPaths.generateMipmaps = false;
	pencilPaths.minFilter = THREE.LinearFilter;
	const ghostMaterial = new THREE.ShaderMaterial({
		side: THREE.DoubleSide,
		uniforms: {
			paths: { value: pencilPaths },
			ink: { value: GHOST_INK },
			opacity: { value: 1 },
			drawingFrame: { value: 0 },
			viewport: { value: new THREE.Vector2(initialSize.width, initialSize.height) },
			pixelRatio: { value: renderer.getPixelRatio() },
			pixelSize: { value: GHOST_PIXEL_PX },
			lineThickness: { value: GHOST_LINE_PIXELS },
			time: { value: 0 },
			travel: { value: GHOST_TURNS * 2 * Math.PI },
			wrapPadding: { value: 3 * COIL_CONFIG.faceHeight / (COIL_CONFIG.radius - COIL_CONFIG.radialThickness / 2) },
			direction: { value: COIL_CONFIG.reverse ? -1 : 1 },
			pitch: { value: COIL_CONFIG.height / (2 * Math.PI * COIL_CONFIG.turns) },
		},
		vertexShader: `
			attribute vec4 barMotion;
			attribute float strokeGap;
			attribute vec3 strokeStart, strokeAxis;
			uniform sampler2D paths;
			uniform float time, drawingFrame, travel, wrapPadding, direction, pitch;
			${GHOST_PIXEL_VERTEX}

			vec4 projectPoint(vec3 base, float along) {
				float c = cos(direction * along), s = sin(direction * along);
				vec3 p = vec3(c * base.x - s * base.z, base.y - pitch * along,
				              s * base.x + c * base.z);
				return projectionMatrix * modelViewMatrix * vec4(p, 1.0);
			}

			vec4 projectStroke(float u, float along, float path) {
				vec2 uv = vec2((0.5 + 47.0 * u) / 48.0, (0.5 + path) / 10.0);
				float bend = (texture2D(paths, uv).r - 0.5) * 0.16;
				return projectPoint(strokeStart + strokeAxis * bend * barMotion.z * length(strokeStart.xz), along);
			}

			// The point t (0–1) along the mark, and the way the mark runs there, in device pixels.
			void markAt(float t, float start, float path, out vec4 clip, out vec2 px, out vec2 dir) {
				float lengthRad = barMotion.z;
				float along = clamp(start + t * lengthRad, strokeGap, travel);
				float u = (along - start) / lengthRad;
				float du = u > 0.99 ? -0.01 : 0.01;
				clip = projectStroke(u, along, path);
				px = toPx(clip);
				dir = safeNormalize(toPx(projectStroke(u + du, along + du * lengthRad, path)) - px) * sign(du);
			}

			void main() {
				// A common wrap period preserves each row's spacing over time.
				float cycle = travel + wrapPadding;
				float start = mod(barMotion.x * cycle + time * barMotion.y, cycle) - wrapPadding;
				// Wholly outside the drawn run (squashed to nothing by the clamps): skip it.
				if (clamp(start + barMotion.z, strokeGap, travel) - clamp(start, strokeGap, travel) < 0.00001) {
					gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
					return;
				}
				float seed = fract((drawingFrame + barMotion.x) * 0.618034 + barMotion.y);
				float pick = floor(5.0 * fract(seed * (seed + 17.17)));
				float path = mod(drawingFrame + barMotion.w, 2.0) + 2.0 * pick;
				vec4 clip, ignored;
				vec2 px, dir, startPx, startDir, endPx, endDir;
				markAt(position.x, start, path, clip, px, dir);
				markAt(0.0, start, path, ignored, startPx, startDir);
				markAt(1.0, start, path, ignored, endPx, endDir);
				placePixelStroke(clip, px, dir, startPx, startDir, endPx, endDir);
			}`,
		fragmentShader: GHOST_PIXEL_FRAGMENT,
		transparent: true,
		depthWrite: false,
	});
	const ghost = new THREE.Mesh(data.ghostGeometry, ghostMaterial);
	helixGroup.add(ghost);
	// The four corner lines share the marks' uniforms (so they scroll and boil with them). Each is pencil strokes laid
	// end to end, drawn from only the near-straight paths in the texture (rows 0, 1 and 8), each straightened so it
	// starts and ends on the corner and the pieces join up into one continuous line.
	const ghostEdgeMaterial = new THREE.ShaderMaterial({
		side: THREE.DoubleSide,
		uniforms: {
			...ghostMaterial.uniforms,
			faceHeight: { value: COIL_CONFIG.faceHeight },
			edgeCycle: { value: GHOST_TURNS * 2 * Math.PI + GHOST_EDGE_PAD },
		},
		vertexShader: `
			attribute vec3 strokeStart, strokeAxis;
			attribute vec4 edgeSpan;
			uniform sampler2D paths;
			uniform float time, drawingFrame, travel, direction, pitch, faceHeight, edgeCycle;
			${GHOST_PIXEL_VERTEX}

			float pathAt(float u, float row) {
				return texture2D(paths, vec2((0.5 + 47.0 * u) / 48.0, (0.5 + row) / 10.0)).r;
			}

			vec4 projectEdge(float along, float u, float row) {
				// The path's chord is taken out so both ends sit on the corner, where the neighbouring strokes meet it.
				float bend = pathAt(u, row) - mix(pathAt(0.0, row), pathAt(1.0, row), u);
				vec3 base = strokeStart + strokeAxis * bend * 0.16 * edgeSpan.y * length(strokeStart.xz);
				float c = cos(direction * along), s = sin(direction * along);
				vec3 p = vec3(c * base.x - s * base.z, base.y - pitch * along, s * base.x + c * base.z);
				return projectionMatrix * modelViewMatrix * vec4(p, 1.0);
			}

			// The point t (0–1) along the stroke, and the way the stroke runs there, in device pixels.
			void strokeAt(float t, float start, float gap, float row, out vec4 clip, out vec2 px, out vec2 dir) {
				float along = clamp(start + t * edgeSpan.y, gap, travel);
				float u = (along - start) / edgeSpan.y;
				float du = u > 0.99 ? -0.01 : 0.01;
				clip = projectEdge(along, u, row);
				px = toPx(clip);
				dir = safeNormalize(toPx(projectEdge(along + du * edgeSpan.y, u + du, row)) - px) * sign(du);
			}

			void main() {
				float gap = 0.1 * faceHeight / length(strokeStart.xz);
				// The strokes ride down the coil as it scrolls, wrapping through an off-screen run-up before the end cap.
				float start = mod(edgeSpan.x * edgeCycle + time * 0.85, edgeCycle) - (edgeCycle - travel);
				// Wholly outside the drawn run (squashed to nothing by the clamps): skip it.
				if (clamp(start + edgeSpan.y, gap, travel) - clamp(start, gap, travel) < 0.00001) {
					gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
					return;
				}
				// Each drawing frame steps to the next straight path, so the line boils like the marks.
				float k = mod(edgeSpan.z + mod(drawingFrame + edgeSpan.w, 2.0), 3.0);
				float row = k < 0.5 ? 0.0 : k < 1.5 ? 1.0 : 8.0;
				vec4 clip, ignored;
				vec2 px, dir, startPx, startDir, endPx, endDir;
				strokeAt(position.x, start, gap, row, clip, px, dir);
				strokeAt(0.0, start, gap, row, ignored, startPx, startDir);
				strokeAt(1.0, start, gap, row, ignored, endPx, endDir);
				placePixelStroke(clip, px, dir, startPx, startDir, endPx, endDir);
			}`,
		fragmentShader: ghostMaterial.fragmentShader,
		transparent: true,
		depthWrite: false,
	});
	const ghostEdges = new THREE.Mesh(data.edgeGeometry, ghostEdgeMaterial);
	helixGroup.add(ghostEdges);
	let ghostVisible = false;
	let ghostClock = 0;
	const curvedBackground = new CurvedBackground();
	curvedBackground.syncCamera(camera, controls.target);
	scene.add(curvedBackground.mesh);

	// All visible project masks cut through the spiral and preserve its wireframe.
	const projectMaskUniforms = createProjectMaskUniforms();
	// The PH4 tile under the cursor morphs into a mini mosaic portal, like the PJ ones, using the last two masks.
	const ph4Portal = new Ph4Portal(renderer, helixGroup);
	const ph4Popover = new Ph4Popover(document.querySelector<HTMLElement>('#ph4-popover'));

	// Solid black outward face (opens a panel's 85px slot ONLY while that specific panel is mid-flip;
	// discards inside the screen-parallel Horizons mosaic mask so the spiral reads as a wireframe)
	const initialSlotFlags = new Float32Array(DVD1_WINDOW_PX.count);
	const outwardMaterial = new THREE.ShaderMaterial({
		vertexShader: /* glsl */ `
			varying vec2 vRibbonPx;
			void main() {
				vRibbonPx = uv;
				gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
			}
		`,
		fragmentShader: /* glsl */ `
			uniform vec4 uHoleRect;
			uniform vec2 uSlotMetrics;
			uniform float uSlotOpen[${DVD1_WINDOW_PX.count}];
			varying vec2 vRibbonPx;
			${PROJECT_MOSAIC_MASKS_GLSL}
			${DVD2_HOLES_GLSL}
			void main() {
				if (projectMosaicCoverage(gl_FragCoord.xy) > 0.5) {
					discard;
				}
				// DVD2's flip dots turn through openings in the face.
				if (inDvd2Hole(vRibbonPx)) discard;
				if (
					vRibbonPx.x > uHoleRect.x &&
					vRibbonPx.x < uHoleRect.y &&
					vRibbonPx.y > uHoleRect.z &&
					vRibbonPx.y < uHoleRect.w
				) {
					float relX = vRibbonPx.x - uHoleRect.x;
					float slotIdxF = floor(relX / uSlotMetrics.x);
					float inSlotX = relX - slotIdxF * uSlotMetrics.x;
					if (inSlotX < uSlotMetrics.y) {
						int idx = int(slotIdxF + 0.5);
						for (int i = 0; i < ${DVD1_WINDOW_PX.count}; i++) {
							if (i == idx && uSlotOpen[i] > 0.5) {
								discard;
							}
						}
					}
				}
				gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
			}
		`,
		uniforms: {
			uHoleRect: {
				value: new THREE.Vector4(
					DVD1_WINDOW_PX.minX,
					DVD1_WINDOW_PX.maxX,
					DVD1_WINDOW_PX.minY,
					DVD1_WINDOW_PX.maxY,
				),
			},
			uSlotMetrics: {
				value: new THREE.Vector2(DVD1_WINDOW_PX.pitchPx, DVD1_WINDOW_PX.widthPx),
			},
			uSlotOpen: { value: initialSlotFlags },
			uDvd2Holes: { value: new THREE.Vector4(0, 1, 0, 1) },
			uDvd2HoleCount: { value: new THREE.Vector3() },
			...projectMaskUniforms,
		},
		polygonOffset: true,
		polygonOffsetFactor: 2,
		polygonOffsetUnits: 2,
	});

	const otherFacesMaterial = new THREE.ShaderMaterial({
		vertexShader: /* glsl */ `
			void main() {
				gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
			}
		`,
		fragmentShader: /* glsl */ `
			${PROJECT_MOSAIC_MASKS_GLSL}
			void main() {
				if (projectMosaicCoverage(gl_FragCoord.xy) > 0.5) {
					discard;
				}
				gl_FragColor = vec4(1.0, 1.0, 1.0, 1.0);
			}
		`,
		uniforms: {
			...projectMaskUniforms,
		},
		polygonOffset: true,
		polygonOffsetFactor: 2,
		polygonOffsetUnits: 2,
	});

	// Crisp constant-pixel-width black edges (transparent: true so renderOrder=1 draws after portalBgMesh=0.52)
	const edgeMaterial = new LineMaterial({
		color: 0x000000,
		linewidth: EDGE_WIDTH,
		worldUnits: false,
		alphaToCoverage: false,
		transparent: true,
		depthTest: true,
		depthWrite: false,
	});
	edgeMaterial.resolution.set(initialSize.width, initialSize.height);
	// Edges inside a project mask flip to white when that project's header is light (PJ4 Warp).
	edgeMaterial.uniforms.uProjectMasks = projectMaskUniforms.uProjectMasks;
	edgeMaterial.uniforms.uPh4AxisDepth = { value: 1 };
	edgeMaterial.fragmentShader = edgeMaterial.fragmentShader
		.replace('void main() {', `${PROJECT_MOSAIC_MASKS_GLSL}\nuniform float uPh4AxisDepth;\nvoid main() {`)
		.replace(
			'gl_FragColor = vec4( diffuseColor.rgb, alpha );',
			`// Inside a PH4 portal only the near half of the spiral keeps its wireframe.
			if (projectMosaicPh4Covered(gl_FragCoord.xy) && gl_FragCoord.z > uPh4AxisDepth) discard;
			vec3 maskTone = projectMosaicHeaderColor(gl_FragCoord.xy, diffuseColor.rgb);
			vec3 edgeRgb = dot(maskTone, vec3(0.299, 0.587, 0.114)) > 0.5 ? vec3(1.0) : diffuseColor.rgb;
			gl_FragColor = vec4( edgeRgb, alpha * projectMosaicEdgeOpacity(gl_FragCoord.xy) );`,
		);
	edgeMaterial.needsUpdate = true;

	const outwardMesh = new THREE.Mesh(data.outwardGeometry, outwardMaterial);
	const otherFacesMesh = new THREE.Mesh(
		data.otherFacesGeometry,
		otherFacesMaterial,
	);

	// Depth-only hidden-line occluder inside the project mosaic masks: writes front-coil depth
	// (no color) right after portalBgMesh (0.52) so hidden inner/back edges of the prism are
	// cleanly removed just like on the opaque parts of the spiral.
	const wireframeDepthMaterial = new THREE.ShaderMaterial({
		vertexShader: /* glsl */ `
			void main() {
				gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
			}
		`,
		fragmentShader: /* glsl */ `
			${PROJECT_MOSAIC_MASKS_GLSL}
			void main() {
				if (projectMosaicCoverage(gl_FragCoord.xy) < 0.5) {
					discard;
				}
				gl_FragColor = vec4(0.0);
			}
		`,
		uniforms: {
			...projectMaskUniforms,
		},
		transparent: true,
		colorWrite: false,
		depthTest: true,
		depthWrite: true,
		polygonOffset: true,
		polygonOffsetFactor: 2,
		polygonOffsetUnits: 2,
	});
	const outwardDepthMesh = new THREE.Mesh(
		data.outwardGeometry,
		wireframeDepthMaterial,
	);
	const otherFacesDepthMesh = new THREE.Mesh(
		data.otherFacesGeometry,
		wireframeDepthMaterial,
	);
	outwardDepthMesh.renderOrder = 0.54;
	otherFacesDepthMesh.renderOrder = 0.54;

	const staticEdgeGeo = new LineSegmentsGeometry();
	staticEdgeGeo.setPositions(data.staticEdgePositions);
	const staticEdges = new LineSegments2(staticEdgeGeo, edgeMaterial);
	staticEdges.renderOrder = 1;
	helixGroup.add(
		outwardMesh,
		otherFacesMesh,
		outwardDepthMesh,
		otherFacesDepthMesh,
		staticEdges,
	);

	// Static black-on-white backside artwork on the inner (-U) face (Figma 49:5222 / 49:5240 / 49:5259 / 49:5272)
	const backsideOverlay = new BacksideOverlay(
		renderer,
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
		projectMaskUniforms,
		requestRender,
	);
	helixGroup.add(backsideOverlay.group);

	// HTML/CSS band rasterized onto the curved outward face with raycasted hover & click
	const bandSourceEl = document.getElementById('band-source');
	const bandStyleEl = document.getElementById('band-styles');
	const htmlRibbon =
		bandSourceEl instanceof HTMLElement
			? new HtmlRibbonRenderer(
					renderer,
					bandSourceEl,
					bandStyleEl instanceof HTMLStyleElement ? bandStyleEl : null,
					data.outwardSampler,
					COIL_CONFIG.radialThickness,
					COIL_CONFIG.faceHeight,
					requestRender,
				)
			: null;
	if (htmlRibbon) {
		helixGroup.add(htmlRibbon.group);
	}

	// Dot-matrix LED display for the headline (Figma 17:557) sliding in from the left as the banner retracts
	const headlineDotMatrix = new HeadlineDotMatrixOverlay(
		renderer,
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
		requestRender,
	);
	helixGroup.add(headlineDotMatrix.mesh);

	// Scroll hint bar (Figma 17:683) dropping out below the wordmark once the banner morph finishes
	const scrollHint = new ScrollHintOverlay(
		renderer,
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
		requestRender,
	);
	helixGroup.add(scrollHint.group);

	// Moving tricolor chevron marquee shared across PH1 dot matrix & PH2
	const marqueeClock = new TricolorMarqueeClock();
	const ph2Arrows = new Ph2ArrowsOverlay(
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
	);
	helixGroup.add(ph2Arrows.mesh);

	// Die-cut social stickers (Figma 17:635, PH2: Are.na, GitHub, X, LinkedIn) floating above the arrows
	const socialStickers = new SocialStickersOverlay(
		renderer,
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
		requestRender,
	);
	helixGroup.add(socialStickers.group);

	// Experience cards (Figma 18:837, PH3: Hack Club, Purdue Hackers) after the stripe divider
	const ph3Cards = new Ph3CardsOverlay(
		renderer,
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
		requestRender,
	);
	helixGroup.add(ph3Cards.group);
	const ph3Papers = new Ph3PapersOverlay(
		renderer,
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
		requestRender,
	);
	helixGroup.add(ph3Papers.group);

	// Work marquee across the full width of the raised PH3 spiral section.
	const workHeader = new SectionHeaderOverlay(
		{
			label: 'WORK',
			leftPx: PH3_SECTION_PX.left,
			widthPx: PH3_SECTION_PX.right - PH3_SECTION_PX.left,
		},
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
		requestRender,
	);
	helixGroup.add(workHeader.mesh);

	// Thin 3D panels flipping around center Y between Projects and Work (Figma 22:2299, DVD1A)
	const stripeDivider = new StripeDividerOverlay(
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
		angleAtRibbonPosition(DVD1_SECTION_PX.left),
		requestRender,
	);
	outwardMaterial.uniforms.uSlotOpen.value = stripeDivider.slotOpenFlags;
	helixGroup.add(stripeDivider.group);

	// Project artwork across the raised Projects section.
	const pj1Horizons = new Pj1HorizonsOverlay(
		renderer,
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
		requestRender,
	);
	helixGroup.add(pj1Horizons.group);
	const pj2Midnight = new Pj2MidnightOverlay(
		renderer,
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
		requestRender,
	);
	helixGroup.add(pj2Midnight.group);
	const pj3Bloom = new RibbonProjectOverlay(
		renderer,
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
		BLOOM_PROJECT,
		requestRender,
	);
	helixGroup.add(pj3Bloom.group);
	const pj4Warp = new RibbonProjectOverlay(
		renderer,
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
		WARP_PROJECT,
		requestRender,
	);
	helixGroup.add(pj4Warp.group);
	const dvd2 = new Ph4Overlay(
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
		projectMaskUniforms,
		requestRender,
	);
	helixGroup.add(dvd2.mesh);
	const flipDots = new Dvd2FlipDotsOverlay(
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
		projectMaskUniforms,
		requestRender,
	);
	outwardMaterial.uniforms.uDvd2Holes.value = flipDots.faceHoles.grid;
	outwardMaterial.uniforms.uDvd2HoleCount.value = flipDots.faceHoles.count;
	helixGroup.add(flipDots.group);
	const ph5 = new Ph5Overlay(
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
		projectMaskUniforms,
		requestRender,
	);
	const ph6 = new Ph6Overlay(
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
		projectMaskUniforms,
		ph5.mesh,
		requestRender,
	);
	const ph7 = new Ph7Overlay(
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
		projectMaskUniforms,
		requestRender,
	);
	const dvd3 = createDvd3(data.outwardSampler, COIL_CONFIG.radialThickness, COIL_CONFIG.faceHeight, projectMaskUniforms, requestRender);
	ph6.setDvd3Source({ uDrift: dvd3.material.uniforms.uDrift, uPalette: dvd3.material.uniforms.uPalette });
	helixGroup.add(ph5.mesh, ph6.group, ph7.group, dvd3);
	const projectsHeader = new SectionHeaderOverlay(
		{
			label: 'PROJECTS',
			leftPx: PJ1_LEFT_PX,
			widthPx: PH4_SECTION_PX.left + PH4_SECTION_PX.width - PJ1_LEFT_PX,
			invertMask: projectMaskUniforms,
		},
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
		requestRender,
	);
	helixGroup.add(projectsHeader.mesh);
	// About marquee (Figma 58:8218) over PH5 alone (the photo and bio), not the favourite things after it.
	const aboutHeader = new SectionHeaderOverlay(
		{
			label: 'ABOUT',
			leftPx: PH5_SECTION_PX.left,
			widthPx: PH5_INTRO_WIDTH_PX,
		},
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
		requestRender,
	);
	helixGroup.add(aboutHeader.mesh);
	const moreProjectsLink = document.querySelector<HTMLElement>('#more-projects');
	const projectsViewEl = document.getElementById('projects-view');
	const projectsBackEl = document.getElementById('projects-back');
	const projectsShelfEl = document.getElementById('projects-shelf');
	const projectsShelfContentEl = document.getElementById('projects-shelf-content');
	const projectsShelfBackEl = document.getElementById('projects-shelf-back');
	const ph4Footer = moreProjectsLink
		? new Ph4FooterOverlay(
			data.outwardSampler,
			COIL_CONFIG.radialThickness,
			COIL_CONFIG.faceHeight,
			projectMaskUniforms,
			moreProjectsLink,
			requestRender,
		)
		: null;
	if (ph4Footer) helixGroup.add(ph4Footer.mesh);

	// Sample animated hand rendered as a monochrome black/gray LED matrix (light-to-dark gray shading,
	// crisp black 1-dot outer silhouette & finger creases), sliding up on a fixed dot grid and scrubbing strictly with scroll.
	// movie3: 0..33 turn the hand from side-on to facing you and tighten the pinch, 34 is the snap, 35..47 settle
	// (every 2nd source frame), 48..59 the hand drops out of the bottom of the shot (every source frame), 60 is
	// empty (cells 61..63 of the 8x8 sheet are unused).
	const HAND_FRAMES = 61;
	const HAND_SHEET_COLS = 8;
	const HAND_SHEET_ROWS = 8;
	const HAND_SETTLE_END_FRAME = 47;
	const HAND_PRE_SNAP_END_FRAME = 28; // frames 0..28: the turn (22 at the spiral's end); 29..33 close in on the snap
	// Dot pitch 1.75x PH2's LED grid on screen (~7 device px apart at 1440x900, DPR 2). Rows keep the cells
	// square on the 10.4 x 11.94 plane (and the sheet's 360:414 frames).
	const HAND_GRID_COLS = 165;
	const HAND_GRID_ROWS = 189;
	const handCutoutTex = new THREE.TextureLoader().load('/images/hand-cutout-sheet.png', () => {
		requestRender();
	});
	// Keep raw sRGB values (NoColorSpace) so ShaderMaterial samples perceptual brightness directly without x^2.2 crushing.
	handCutoutTex.minFilter = THREE.LinearFilter;
	handCutoutTex.magFilter = THREE.LinearFilter;
	handCutoutTex.wrapS = THREE.ClampToEdgeWrapping;
	handCutoutTex.wrapT = THREE.ClampToEdgeWrapping;
	const HAND_WIDTH = 10.4;
	const HAND_HEIGHT = 11.94;
	const handGeo = new THREE.PlaneGeometry(HAND_WIDTH, HAND_HEIGHT);
	// Sampling the hand's sheet: two neighbouring frames blended.
	const HAND_SAMPLE_GLSL = /* glsl */ `
		uniform sampler2D uCutoutMap;
		uniform float uFrameA;
		uniform float uFrameB;
		uniform float uFrameMix;
		uniform vec2 uSheetGrid;

		vec2 frameUv(vec2 cellUv, float frame) {
			float col = mod(frame, uSheetGrid.x);
			float row = floor(frame / uSheetGrid.x);
			float u = (col + clamp(cellUv.x, 0.001, 0.999)) / uSheetGrid.x;
			float v = ((uSheetGrid.y - 1.0 - row) + clamp(cellUv.y, 0.001, 0.999)) / uSheetGrid.y;
			return vec2(u, v);
		}

		// Blend of the two current frames. Colour is alpha-weighted so the transparent (black) surround
		// of one frame never darkens the other's edge while the silhouette moves between them.
		vec4 sampleHand(vec2 cellUv) {
			vec4 a = texture2D(uCutoutMap, frameUv(cellUv, uFrameA));
			vec4 b = texture2D(uCutoutMap, frameUv(cellUv, uFrameB));
			float wa = a.a * (1.0 - uFrameMix);
			float wb = b.a * uFrameMix;
			float alpha = wa + wb;
			vec3 rgb = (a.rgb * wa + b.rgb * wb) / max(alpha, 1e-4);
			return vec4(rgb, alpha);
		}
	`;
	// The snap wave is the projects' pixel mask (horizons-mask.ts) drawn on the hand's dot grid: an organic
	// value-noise blob whose edge is Bayer-dithered into square pixels on the hand's dot grid.
	// Its noise drifts while it grows, so the blob keeps shifting shape. Shared by the hand and the wave, so a
	// hand dot turns white exactly when the pixel behind it turns black.
	const SNAP_BLOB_WOBBLE = 0.8; // lobes reach up to half this fraction of the radius in or out
	const SNAP_BLOB_FEATHER_CELLS = 13; // width of the dithered edge, in hand cells
	const SNAP_PIXELS_PER_CELL = 1; // mask pixels per hand cell along each side (an integer keeps them on its grid)
	const SNAP_PIXEL_GLSL = /* glsl */ `
		${MOSAIC_DITHER_GLSL}
		uniform float uWaveRadius; // hand-plane units; negative when no wave
		uniform float uWaveFeather; // hand-plane units
		uniform float uWaveScale; // size of the noise's features, hand-plane units
		uniform float uWaveTime; // seconds into the wave, for the drift
		uniform vec2 uSnapOrigin;

		// pixelIdx: the mask pixel's index on the subdivided grid; pixelPos: its centre, hand-plane units.
		float snapPixelOn(vec2 pixelIdx, vec2 pixelPos) {
			if (uWaveRadius <= 0.0) return 0.0;
			vec2 rel = pixelPos - uSnapOrigin;
			vec2 n = rel / uWaveScale;
			vec2 drift = vec2(1.7, -1.1) * uWaveTime;
			float n1 = horizonsValueNoise(n * 3.2 + vec2(3.7, 1.9) + drift) - 0.5;
			float n2 = horizonsValueNoise(n * 7.5 + vec2(8.1, 5.3) - drift * 1.6) - 0.5;
			float wobble = (n1 * 0.72 + n2 * 0.28) * uWaveRadius * ${SNAP_BLOB_WOBBLE.toFixed(3)};
			float sdf = length(rel) + wobble - uWaveRadius;
			float coverage = 1.0 - smoothstep(-uWaveFeather * 0.65, uWaveFeather * 0.55, sdf);
			if (coverage <= 0.001) return 0.0;
			if (coverage >= 0.999) return 1.0;
			return step(horizonsBayer4(pixelIdx), coverage);
		}
	`;
	const handMat = new THREE.ShaderMaterial({
		transparent: true,
		side: THREE.DoubleSide,
		depthTest: true,
		depthWrite: false,
		uniforms: {
			uCutoutMap: { value: handCutoutTex },
			uPixelRatio: ghostMaterial.uniforms.pixelRatio,
			// Two neighbouring sheet frames and the blend between them, so scrubbing glides instead of stepping.
			uFrameA: { value: 0 },
			uFrameB: { value: 0 },
			uFrameMix: { value: 0 },
			// The snap wave, in the hand plane's local units (shared with snapWaveMat).
			uWaveRadius: { value: -1 },
			uWaveFeather: { value: 1 },
			uWaveScale: { value: 1 },
			uWaveTime: { value: 0 },
			uSnapOrigin: { value: new THREE.Vector2() },
			uUnderWave: { value: 0 }, // 1 while un-snapping: the black covers the hand instead of inverting it
			uHandSize: { value: new THREE.Vector2(HAND_WIDTH, HAND_HEIGHT) },
			uSheetGrid: { value: new THREE.Vector2(HAND_SHEET_COLS, HAND_SHEET_ROWS) },
			uGrid: { value: new THREE.Vector2(HAND_GRID_COLS, HAND_GRID_ROWS) },
			uMaxRadius: { value: LED_GRID.dotRadius },
		},
		vertexShader: /* glsl */ `
			varying vec2 vUv;
			void main() {
				vUv = uv;
				gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
			}
		`,
		fragmentShader: /* glsl */ `
			uniform vec2 uHandSize;
			uniform vec2 uGrid;
			uniform float uMaxRadius;
			uniform float uUnderWave;
			varying vec2 vUv;
			${LED_DOT_MASK_GLSL}

			${HAND_SAMPLE_GLSL}
			${SNAP_PIXEL_GLSL}

			uniform float uPixelRatio;

			float silhouette(vec2 uv) {
				return smoothstep(0.32, 0.62, sampleHand(uv).a);
			}

			void main() {
				vec2 gridPos = vUv * uGrid;
				vec2 cellCenter = (floor(gridPos) + 0.5) / uGrid;
				float dotMask = ledDotMask(gridPos, uMaxRadius);

				// Trace the continuous cutout between dots. Expand it by 2 CSS pixels in screen space.
				vec2 dx = dFdx(vUv) * (2.0 * uPixelRatio);
				vec2 dy = dFdy(vUv) * (2.0 * uPixelRatio);
				float fill = silhouette(vUv);
				float outer = fill;
				if (fill < 1.0) {
					vec2 diagA = (dx + dy) * 0.70710678;
					vec2 diagB = (dx - dy) * 0.70710678;
					outer = max(outer, max(silhouette(vUv + dx), silhouette(vUv - dx)));
					outer = max(outer, max(silhouette(vUv + dy), silhouette(vUv - dy)));
					outer = max(outer, max(silhouette(vUv + diagA), silhouette(vUv - diagA)));
					outer = max(outer, max(silhouette(vUv + diagB), silhouette(vUv - diagB)));
				}
				vec4 cutout = sampleHand(cellCenter);
				float coverage = smoothstep(0.32, 0.62, cutout.a);
				float dotAlpha = dotMask * coverage;
				if (dotAlpha < 0.05) dotAlpha = 0.0;
				if (outer == 0.0 && dotAlpha == 0.0) discard;

				// White once the wave's pixel under this dot's centre has turned black.
				float pixelsPerCell = ${SNAP_PIXELS_PER_CELL.toFixed(1)};
				vec2 pixelIdx = floor((floor(gridPos) + 0.5) * pixelsPerCell);
				vec2 pixelPos = ((pixelIdx + 0.5) / pixelsPerCell / uGrid - 0.5) * uHandSize;
				float invertAmt = snapPixelOn(pixelIdx, pixelPos);
				// Un-snapping: the hand lies under the black, so the wave's black shows here instead.
				if (uUnderWave > 0.5 && invertAmt > 0.5) discard;

				// Perceptual sRGB luminance (un-linearized): creases ~0.15-0.25, skin midtones ~0.35-0.5, highlights ~0.6-0.8.
				float lum = dot(cutout.rgb, vec3(0.299, 0.587, 0.114));
				float bright = smoothstep(0.12, 0.72, lum);
				// Pre-snap (white bg): the whole hand stays a solid charcoal-to-mid-gray mass, so lit skin never
				// dissolves into the page and the silhouette reads as one shape.
				// Post-snap (black bg): silver-to-white hand popping out of black.
				float darkBgLightness = mix(0.26, 0.98, bright);
				float lightBgLightness = mix(0.04, 0.6, bright);
				float lightness = mix(lightBgLightness, darkBgLightness, invertAmt);

				// Subtle 1-dot outer rim so the hand stays crisp against both white and black backgrounds.
				vec2 oneCell = 1.0 / uGrid;
				float minNeighborA = min(
					min(
						sampleHand(cellCenter + vec2(oneCell.x, 0.0)).a,
						sampleHand(cellCenter - vec2(oneCell.x, 0.0)).a
					),
					min(
						sampleHand(cellCenter + vec2(0.0, oneCell.y)).a,
						sampleHand(cellCenter - vec2(0.0, oneCell.y)).a
					)
				);
				float isRim = 1.0 - smoothstep(0.25, 0.48, minNeighborA);
				float rimTarget = mix(0.08, 0.85, invertAmt);
				lightness = mix(lightness, rimTarget, isRim * 0.5);

				// Composite complete edge dots over the backing, even where they overhang it.
				float alpha = dotAlpha + outer * (1.0 - dotAlpha);
				gl_FragColor = vec4(vec3(mix(1.0 - invertAmt, lightness, dotAlpha / alpha)), alpha);
			}
		`,
	});
	// Pixel-mask blob that sweeps OVER the spiral + ghost (depthTest: false, renderOrder: 50), leaving only the
	// inverted white hand (renderOrder: 100) on top of the blacked-out screen. It lies in the hand's own plane (same
	// transform, much larger) and its pixels are the hand's dot cells (or an even split of them), on the hand's grid.
	const SNAP_WAVE_PLANE_SIZE = 400;
	const HAND_DOT_PITCH = new THREE.Vector2(HAND_WIDTH / HAND_GRID_COLS, HAND_HEIGHT / HAND_GRID_ROWS);
	// Where the middle finger came off the thumb in frame 34 (~65% across, ~38% down), in the hand's local units.
	// The sheet's frames are centred on the wrist, so the hand's axis is the plane's centre line.
	const SNAP_ORIGIN_LOCAL = new THREE.Vector2(HAND_WIDTH * 0.15, HAND_HEIGHT * 0.12);
	const snapWaveGeo = new THREE.PlaneGeometry(SNAP_WAVE_PLANE_SIZE, SNAP_WAVE_PLANE_SIZE);
	const snapWaveMat = new THREE.ShaderMaterial({
		transparent: true,
		side: THREE.DoubleSide,
		depthTest: false,
		depthWrite: false,
		uniforms: {
			// The hand's own uniform objects, so both always see the same blob.
			uWaveRadius: handMat.uniforms.uWaveRadius,
			uWaveFeather: handMat.uniforms.uWaveFeather,
			uWaveScale: handMat.uniforms.uWaveScale,
			uWaveTime: handMat.uniforms.uWaveTime,
			uSnapOrigin: handMat.uniforms.uSnapOrigin,
			uPitch: { value: HAND_DOT_PITCH },
			uGrid: { value: new THREE.Vector2(HAND_GRID_COLS, HAND_GRID_ROWS) },
		},
		vertexShader: /* glsl */ `
			varying vec2 vLocal;
			void main() {
				vLocal = position.xy;
				gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
			}
		`,
		fragmentShader: /* glsl */ `
			uniform vec2 uPitch;
			uniform vec2 uGrid;
			varying vec2 vLocal;
			${SNAP_PIXEL_GLSL}
			void main() {
				// Same lattice as the hand (its gridPos is uv * grid, i.e. local / pitch + grid / 2), subdivided.
				float pixelsPerCell = ${SNAP_PIXELS_PER_CELL.toFixed(1)};
				vec2 pixelIdx = floor((vLocal / uPitch + uGrid * 0.5) * pixelsPerCell);
				vec2 pixelPos = ((pixelIdx + 0.5) / pixelsPerCell - uGrid * 0.5) * uPitch;
				if (snapPixelOn(pixelIdx, pixelPos) < 0.5) discard;
				gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
			}
		`,
	});
	const snapWaveMesh = new THREE.Mesh(snapWaveGeo, snapWaveMat);
	snapWaveMesh.frustumCulled = false;
	snapWaveMesh.renderOrder = 50;
	snapWaveMesh.visible = false;
	scene.add(snapWaveMesh);
	handMat.uniforms.uSnapOrigin.value.copy(SNAP_ORIGIN_LOCAL);
	// Screen corners cast onto the hand plane: how far the wave's front must travel to clear the screen.
	const snapRay = new THREE.Raycaster();
	const snapPlane = new THREE.Plane();
	const snapPlaneNormal = new THREE.Vector3();
	const snapCornerNdc = new THREE.Vector2();
	const snapCornerHit = new THREE.Vector3();

	// Placed in scene (on the coil's x=0, z=0 axis) rather than helixGroup so its bottom edge stays anchored to the
	// bottom of the viewport regardless of coil scroll height, while still depth-testing inside the 3D coil turns.
	const handMesh = new THREE.Mesh(handGeo, handMat);
	handMesh.position.set(0, -20, 0);
	handMesh.visible = false;
	handMesh.renderOrder = 100;
	scene.add(handMesh);
	let lastHandFrame = -1;
	const HAND_SNAP_TRIGGER_FRAME = 34; // exact frame where the finger snap hits
	const SNAP_WAVE_MS = 800;
	// Scrolling back up un-snaps quicker, so the page comes back without a wait.
	const SNAP_UNWAVE_MS = 300;
	const SNAP_FOLLOW_MS = 960; // auto-play the settle, frames 34 -> 47, at the footage's own speed
	// then the drop, 47 -> 60, at the footage's 30 fps. It moves too fast to blend frames (two hands would ghost),
	// so it steps through them whole.
	const SNAP_DROP_MS = ((HAND_FRAMES - 1 - HAND_SETTLE_END_FRAME) * 1000) / 30;
	// Top of the hand in each frame from the snap on (34 -> 60), as a fraction of the frame's height down from its top
	// (measured from hand-cutout-sheet.png's alpha: first row with any coverage). Frame 60 is empty: the hand has
	// dropped out of the shot.
	const HAND_TOP_FROM_SNAP = [
		0.155, 0.15, 0.143, 0.135, 0.13, 0.128, 0.128, 0.126, 0.126, 0.126, 0.123, 0.123, 0.126, 0.128, 0.135, 0.145, 0.159,
		0.181, 0.213, 0.249, 0.302, 0.355, 0.425, 0.522, 0.628, 0.754, 1,
	];
	let handSnapped = false;
	let snapOutroStartMs: number | null = null;
	let snapOutroActive = false;
	let snapWaveProgress = 0; // 0 = white bg, 1 = full black bg
	let snapWaveFrom = 0;
	let snapWaveTarget = 0;
	let snapWaveStartMs: number | null = null;
	let snapWaveActive = false;
	let snapWaveDriftS = 0; // running clock for the blob's noise drift, so its shape shifts steadily both ways
	const setSnapDarkMode = (snapped: boolean, nowMs: number) => {
		if (handSnapped === snapped) return;
		handSnapped = snapped;
		// Un-snapping, the hand goes straight back to its pre-snap pose, under the black, which shrinks away off it.
		handMat.uniforms.uUnderWave.value = snapped ? 0 : 1;
		if (marqueeClock.reducedMotion) {
			snapWaveProgress = snapped ? 1 : 0;
			snapWaveTarget = snapWaveProgress;
			snapWaveStartMs = null;
			snapWaveActive = false;
			snapOutroStartMs = null;
			snapOutroActive = false;
		} else {
			snapWaveFrom = snapWaveProgress;
			snapWaveTarget = snapped ? 1 : 0;
			snapWaveStartMs = nowMs;
			snapWaveActive = true;
			if (snapped) {
				snapOutroStartMs = nowMs;
				snapOutroActive = true;
			} else {
				snapOutroStartMs = null;
				snapOutroActive = false;
			}
		}
		needsRender = true;
	};

	// As the dropping hand's fingertips pass below it, "this is manitej dot com" sweeps in, centred, in white on the black
	// page: the saved LED line (dot-pixel-label.ts), each letter gliding in from the left 25 ms after the last.
	const ENDING_TEXT = 'this is manitej dot com';
	// Figma lLPGIMZ7pCCwwsWLF4vL7p 210:249, scaled from its 1498 x 895 frame: the 839px-wide line, and 82px below its
	// top the note and contact icons (#ending-contact, 211:490), 143.38px from the line's top to the note's bottom,
	// centred as one.
	const endingScale = (width: number, height: number) => Math.min(height / 895, Math.max(1, width - 32) / 839);
	const endingBlockTop = (height: number, scale: number) => (height - 143.38 * scale) / 2;
	const endingContact = document.getElementById('ending-contact')!;
	const placeEndingLabel = () => {
		const cols = endingLabel.columns;
		if (cols === 0) return;
		const { width, height } = getViewportSize();
		const scale = endingScale(width, height);
		const pitch = 839 * scale / cols;
		const left = (width - cols * pitch) / 2;
		const top = endingBlockTop(height, scale);
		endingContact.style.top = `${top + 82 * scale}px`;
		endingContact.style.setProperty('--contact-scale', String(scale));
		endingLabel.place(
			left,
			top,
			pitch,
			width,
			height,
			renderer.getPixelRatio(),
		);
	};
	const endingLabel = new PostSpiralLabel(
		{
			text: ENDING_TEXT,
			pitchX: 1,
			pitchY: 1,
			dotRadius: LED_GRID.dotRadius, // the hand's dots
			reachCols: CHAR_SWIPE,
			reachRows: CHAR_LIFT,
			ink: 'white',
		},
		() => {
			// The font has loaded: now the line's width is known.
			placeEndingLabel();
			requestRender();
		},
	);
	endingLabel.mesh.renderOrder = 200; // over the snap's black wave and the hand
	scene.add(endingLabel.mesh);
	const endingAnim = new DotPixelLabelAnimator(endingLabel, Array.from(ENDING_TEXT).length);
	// Whether the hand, as it stands now, is wholly below the line (with a few dots to spare), so the two never touch.
	const handTipScratch = new THREE.Vector3();
	const handClearOfEndingLabel = () => {
		const frameA = Math.floor(lastHandFrame);
		if (frameA < HAND_SNAP_TRIGGER_FRAME) return false;
		const at = (frame: number) => HAND_TOP_FROM_SNAP[Math.min(frame, HAND_FRAMES - 1) - HAND_SNAP_TRIGGER_FRAME];
		// While two frames blend, the higher of the two counts.
		const top = lastHandFrame > frameA ? Math.min(at(frameA), at(frameA + 1)) : at(frameA);
		if (top >= 1) return true;
		const { width, height } = getViewportSize();
		handMesh.updateMatrixWorld();
		handTipScratch.set(0, HAND_HEIGHT * (0.5 - top), 0).applyMatrix4(handMesh.matrixWorld).project(camera);
		const tipY = ((1 - handTipScratch.y) * height) / 2;
		const scale = endingScale(width, height);
		const pitch = 839 * scale / Math.max(1, endingLabel.columns);
		const labelBottomY = endingBlockTop(height, scale) + PostSpiralLabel.rows * pitch;
		return tipY >= labelBottomY + 4 * pitch;
	};
	let endingWasWanted = false;

	const projectPortals = ([
		{ id: 'horizons', label: 'Horizons', portal: pj1Horizons, leftPx: PJ1_LEFT_PX, widthPx: PJ1_WIDTH_PX },
		{ id: 'midnight', label: 'Midnight', portal: pj2Midnight, leftPx: PJ2_LEFT_PX, widthPx: PJ2_WIDTH_PX },
		{ id: 'bloom', label: 'Bloom', portal: pj3Bloom, leftPx: PJ3_LEFT_PX, widthPx: PJ3_WIDTH_PX },
		{ id: 'warp', label: 'WARP', portal: pj4Warp, leftPx: PJ4_LEFT_PX, widthPx: PJ4_WIDTH_PX },
	] as const).map(({ id, label, portal, leftPx, widthPx }) => ({
		id,
		label,
		portal,
		centerAngle: angleAtRibbonPosition(leftPx + widthPx * 0.5),
	}));
	const firstProjectAngle = projectPortals[0].centerAngle;
	const lastProjectAngle = projectPortals[projectPortals.length - 1].centerAngle;
	const dvd2CenterAngle = angleAtRibbonPosition(PH4_SECTION_PX.left + PH4_SECTION_PX.width / 2);
	const flipDotsCenterAngle = angleAtRibbonPosition(DVD2_SECTION_PX.left + DVD2_SECTION_PX.width / 2);
	const flipDotsSectionSpan = DVD2_SECTION_PX.width / RIBBON_PX_PER_RAD;
	const flipDotsSectionStartAngle = flipDotsCenterAngle - flipDotsSectionSpan / 2;
	// Center the extended fade on DVD2 so it begins and ends 15% beyond the section.
	const flipDotsBlackoutSpan = 1.3 * flipDotsSectionSpan;
	const flipDotsBlackoutStartAngle = flipDotsCenterAngle - flipDotsBlackoutSpan / 2;
	const ph5CenterAngle = angleAtRibbonPosition(PH5_SECTION_PX.left + PH5_SECTION_PX.width / 2);
	const ph5CenterPx = PH5_SECTION_PX.left + PH5_SECTION_PX.width / 2;
	// The bars show the album cover while the stretch from their second half to the album panel faces the camera.
	const ph6AlbumFocusAngles = [PH6_ALBUM_FOCUS_PX.from, PH6_ALBUM_FOCUS_PX.to].map((px) => angleAtRibbonPosition(PH5_SECTION_PX.left + px));
	// Scroll angle at which the very end of the ribbon faces the camera.
	const ribbonEndAngle = ph5CenterAngle +
		(data.outwardSampler.totalOutwardLength * RIBBON_HEIGHT_PX / COIL_CONFIG.faceHeight - ph5CenterPx) / RIBBON_PX_PER_RAD;
	const morphScrollAngle = firstProjectAngle - firstProjectStartAngle;
	const morphProgress = (startAngle: number) =>
		THREE.MathUtils.clamp((currentScrollAngle - startAngle) / morphScrollAngle, 0, 1);
	const handoffProgress = (outgoingAngle: number, incomingAngle: number) =>
		morphProgress((outgoingAngle + incomingAngle - morphScrollAngle) * 0.5);
	projectMaskUniforms.uProjectMasks.value = [
		...projectPortals.map(({ portal }) => projectMaskUniform(portal.maskUniforms)),
		...ph4Portal.maskUniforms.map(projectMaskUniform),
	];
	let spiralStretch = 0;
	let spiralGapOpen = false;
	const syncProjectPortals = (): FixedProjectId | null => {
		let active = projectPortals[0];
		const portalsSuppressed = spiralGapOpen || spiralStretch > 1e-3;
		const betweenProjects = !portalsSuppressed && currentScrollAngle >= firstProjectAngle && currentScrollAngle <= lastProjectAngle;
		const focused = projectPortals.reduce((nearest, project) =>
			Math.abs(project.centerAngle - currentScrollAngle) <=
			Math.abs(nearest.centerAngle - currentScrollAngle) ? project : nearest,
		);
		for (const [index, project] of projectPortals.entries()) {
			const previous = projectPortals[index - 1];
			const next = projectPortals[index + 1];
			let transitionReveal = 0;
			if (!portalsSuppressed) {
				if (betweenProjects) {
					if (currentScrollAngle <= project.centerAngle && previous) {
						transitionReveal = handoffProgress(previous.centerAngle, project.centerAngle);
					} else if (currentScrollAngle >= project.centerAngle && next) {
						transitionReveal = 1 - handoffProgress(project.centerAngle, next.centerAngle);
					}
				} else if (index === 0 && currentScrollAngle < firstProjectAngle) {
					transitionReveal = morphProgress(firstProjectStartAngle);
				}
			}
			project.portal.syncCamera(
				camera,
				renderer,
				transitionReveal,
				// Past either end, a turn on, the nearest window faces the camera again but is not the one in focus.
				!portalsSuppressed && project === focused && Math.abs(project.centerAngle - currentScrollAngle) < Math.PI,
			);
			if (
				project.portal.maskUniforms.uMaskReveal.value >
				active.portal.maskUniforms.uMaskReveal.value
			) {
				active = project;
			}
		}
		if (portalsSuppressed) return null;
		if (betweenProjects) {
			return focused.id;
		}
		return active.portal.isPortalInView ? active.id : null;
	};
	syncProjectPortals();
	stripeDivider.setScrollAngle(currentScrollAngle, camera);

	const siteWordmarkEl = document.getElementById('site-wordmark');
	const sectionNavEl = document.getElementById('section-nav');
	// Each time the corner wordmark opens into its about card, a lift sweeps across the letters left to right, as if
	// a cursor glided across at a steady speed: each starts by its centre's place along the name (data-sweep-at, 0-1),
	// crossing it in ~1s (83ms a letter on average), and stays lifted for 200ms, so a few overlap. Opening again while a
	// sweep is still running is ignored, so one sweep always plays out whole.
	const WORDMARK_SWEEP = { perLetterMs: 83, hoverMs: 200 } as const;
	const wordmarkSweepTimers: number[] = [];
	let wordmarkSweepEndsAt = 0;
	const playWordmarkSweep = () => {
		if (!siteWordmarkEl || performance.now() < wordmarkSweepEndsAt) return;
		const letters = [...siteWordmarkEl.querySelectorAll<HTMLElement>('.site-wordmark-letter')];
		// The card's white copy of the name (wordmark-about) lifts letter for letter with the black one under it.
		const inkLetters = [...document.querySelectorAll<HTMLElement>('.site-wordmark-ink .site-wordmark-letter')];
		const crossMs = (letters.length - 1) * WORDMARK_SWEEP.perLetterMs;
		wordmarkSweepEndsAt = performance.now() + crossMs + WORDMARK_SWEEP.hoverMs;
		wordmarkSweepTimers.length = 0;
		letters.forEach((letter, i) =>
			wordmarkSweepTimers.push(
				window.setTimeout(() => {
					letter.classList.add('is-swept');
					inkLetters[i]?.classList.add('is-swept');
					wordmarkSweepTimers.push(
						window.setTimeout(() => {
							letter.classList.remove('is-swept');
							inkLetters[i]?.classList.remove('is-swept');
						}, WORDMARK_SWEEP.hoverMs),
					);
				}, Number(letter.dataset.sweepAt ?? i / (letters.length - 1)) * crossMs),
			),
		);
	};
	const sweepWordmark = !matchMedia('(prefers-reduced-motion: reduce)').matches;
	const siteWordmarkCornerEl = document.getElementById('site-wordmark-corner');
	const wordmarkAbout =
		siteWordmarkCornerEl && siteWordmarkEl
			? initWordmarkAbout(siteWordmarkCornerEl, siteWordmarkEl, sweepWordmark ? playWordmarkSweep : undefined)
			: null;
	// The corner wordmark and section nav fade in from halfway through the banner's shrink, wherever the coil is scrolled.
	const showSiteChrome = () => {
		if (siteWordmarkEl) {
			siteWordmarkEl.dataset.visible = 'true';
			siteWordmarkEl.setAttribute('aria-hidden', 'false');
			siteWordmarkEl.tabIndex = 0;
		}
		if (sectionNavEl) sectionNavEl.dataset.visible = 'true';
	};

	// Morphing white banner (Figma 14:434 -> 17:541) with shader-animated wordmark & dot color cycle
	const wordmarkWave = new WordmarkWaveOverlay(
		renderer,
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
		(now) => headlineDotMatrix.start(now),
		(now) => scrollHint.start(now),
		showSiteChrome,
	);
	helixGroup.add(wordmarkWave.mesh);

	const WORDMARK_LED_GAP_PX = 19;
	const syncWordmarkClip = () => {
		const clipLeftPx = wordmarkWave.cardRightPx + WORDMARK_LED_GAP_PX;
		const wordmarkEdgeCol = Math.max(
			0,
			(clipLeftPx - HEADLINE_PANEL_PX.left) / LED_GRID.pitchX,
		);
		const arrowWindowStartCol = Math.max(
			headlineDotMatrix.arrowRevealCol,
			wordmarkEdgeCol,
		);
		headlineDotMatrix.setWordmarkClip(wordmarkEdgeCol, arrowWindowStartCol);
		const colorState = wordmarkWave.colorTransition;
		headlineDotMatrix.setAccentTransition(
			colorState.prev,
			colorState.next,
			colorState.progress,
		);
		ph2Arrows.setArrowWindowStart(arrowWindowStartCol);
	};
	syncWordmarkClip();

	// Reusable pre-allocated buffer for dynamic silhouette edges (zero per-frame GPU allocations)
	const MAX_SIL_SEGMENTS = 128;
	const silPositions = new Float32Array(MAX_SIL_SEGMENTS * 6);
	const silGeo = new LineSegmentsGeometry();
	silGeo.setPositions(silPositions);
	silGeo.instanceCount = 0;
	const silBuffer = (
		silGeo.getAttribute('instanceStart') as THREE.InterleavedBufferAttribute
	).data;
	const silhouetteEdges = new LineSegments2(silGeo, edgeMaterial);
	silhouetteEdges.renderOrder = 1;
	silhouetteEdges.frustumCulled = false;
	silhouetteEdges.visible = false;
	helixGroup.add(silhouetteEdges);

	let lastSilHash = -1;
	const lastSilCamPos = new THREE.Vector3(Infinity, Infinity, Infinity);
	const viewVec = new THREE.Vector3();

	// Uniform slinky stretch across the entire coil: scales every turn's centerline Y by (1 + stretch) while keeping
	// the ribbon's face height and section arc lengths unchanged, so the vertical gap between every turn grows equally.
	const centerline = data.centerline;
	const topCenterY = centerline[0].y;
	const endCapCenterY = centerline[centerline.length - 1].y;
	const nearestCenterlineY = (x: number, y: number, z: number): number => {
		let bestDistSq = Infinity;
		let bestY = y;
		for (let i = 0; i < centerline.length - 1; i++) {
			const a = centerline[i];
			const b = centerline[i + 1];
			// Consecutive turns are 4 units apart in Y; skip far turns to keep init fast.
			if (Math.abs(a.y - y) > 2.8 && Math.abs(b.y - y) > 2.8) continue;
			const abx = b.x - a.x;
			const aby = b.y - a.y;
			const abz = b.z - a.z;
			const lenSq = abx * abx + aby * aby + abz * abz;
			const t = lenSq > 1e-12
				? THREE.MathUtils.clamp(((x - a.x) * abx + (y - a.y) * aby + (z - a.z) * abz) / lenSq, 0, 1)
				: 0;
			const px = a.x + abx * t;
			const py = a.y + aby * t;
			const pz = a.z + abz * t;
			const dx = x - px;
			const dy = y - py;
			const dz = z - pz;
			const dSq = dx * dx + dy * dy + dz * dz;
			if (dSq < bestDistSq) {
				bestDistSq = dSq;
				bestY = py;
			}
		}
		return bestY;
	};

	interface StretchGeoEntry {
		geometry: THREE.BufferGeometry;
		posAttr: THREE.BufferAttribute;
		baseY: Float32Array;
		centerY: Float32Array;
	}
	interface StretchInstancedEntry {
		mesh: THREE.InstancedMesh;
		baseY: Float32Array;
		centerY: Float32Array;
	}
	interface StretchNodeEntry {
		obj: THREE.Object3D;
		baseY: number;
		centerY: number;
	}
	const stretchGeos: StretchGeoEntry[] = [];
	const stretchInstanced: StretchInstancedEntry[] = [];
	const stretchNodes: StretchNodeEntry[] = [];
	const seenGeos = new Set<THREE.BufferGeometry>();
	const seenStretchNodes = new WeakSet<THREE.Object3D>();
	const tmpMat4 = new THREE.Matrix4();
	const tmpVec3 = new THREE.Vector3();
	const skipStretchObjs = new Set<THREE.Object3D>([ghost, ghostEdges, silhouetteEdges, staticEdges]);

	const collectStretchables = (node: THREE.Object3D) => {
		if (skipStretchObjs.has(node)) return;
		if (seenStretchNodes.has(node)) {
			// Still traverse children of identity-positioned groups in case async overlays (like ph3Papers) added new meshes.
			if (node === helixGroup || node.position.lengthSq() <= 1e-6) {
				for (const child of node.children) collectStretchables(child);
			}
			return;
		}
		if (node instanceof THREE.InstancedMesh) {
			seenStretchNodes.add(node);
			const count = node.count;
			const baseY = new Float32Array(count);
			const centerY = new Float32Array(count);
			for (let i = 0; i < count; i++) {
				node.getMatrixAt(i, tmpMat4);
				const x = tmpMat4.elements[12];
				const y = tmpMat4.elements[13];
				const z = tmpMat4.elements[14];
				baseY[i] = y;
				centerY[i] = nearestCenterlineY(x, y, z);
			}
			stretchInstanced.push({ mesh: node, baseY, centerY });
			return;
		}
		if (node !== helixGroup && node.position.lengthSq() > 1e-6) {
			seenStretchNodes.add(node);
			tmpVec3.setFromMatrixPosition(node.matrixWorld);
			helixGroup.worldToLocal(tmpVec3);
			stretchNodes.push({
				obj: node,
				baseY: node.position.y,
				centerY: nearestCenterlineY(tmpVec3.x, tmpVec3.y, tmpVec3.z),
			});
			// Don't recurse into positioned sub-groups (sticky notes, flipping panels, paper tabs) so their
			// local animations stay completely intact.
			return;
		}
		seenStretchNodes.add(node);
		if (node instanceof THREE.Mesh) {
			const geo = node.geometry;
			const posAttr = geo.getAttribute('position');
			if (posAttr instanceof THREE.BufferAttribute && !seenGeos.has(geo)) {
				seenGeos.add(geo);
				const count = posAttr.count;
				const baseY = new Float32Array(count);
				const centerY = new Float32Array(count);
				for (let i = 0; i < count; i++) {
					const x = posAttr.getX(i);
					const y = posAttr.getY(i);
					const z = posAttr.getZ(i);
					baseY[i] = y;
					centerY[i] = nearestCenterlineY(x, y, z);
				}
				stretchGeos.push({ geometry: geo, posAttr, baseY, centerY });
			}
		}
		for (const child of node.children) {
			collectStretchables(child);
		}
	};
	helixGroup.updateMatrixWorld(true);
	collectStretchables(helixGroup);

	const staticEdgeBuf = (staticEdgeGeo.getAttribute('instanceStart') as THREE.InterleavedBufferAttribute).data;
	const baseStaticEdgeArr = Float32Array.from(staticEdgeBuf.array);
	const staticEdgeCenterY = new Float32Array(baseStaticEdgeArr.length / 3);
	for (let i = 0, p = 0; i < baseStaticEdgeArr.length; i += 3, p++) {
		staticEdgeCenterY[p] = nearestCenterlineY(
			baseStaticEdgeArr[i],
			baseStaticEdgeArr[i + 1],
			baseStaticEdgeArr[i + 2],
		);
	}

	const silE1 = new THREE.Vector3();
	const silE2 = new THREE.Vector3();
	const silNorm = new THREE.Vector3();
	const silCamLocal = new THREE.Vector3();
	const updateSilhouetteEdges = () => {
		// The camera in the coil's own frame, which the All Projects turn moves.
		helixGroup.updateWorldMatrix(true, false);
		const camPos = helixGroup.worldToLocal(silCamLocal.copy(camera.position));
		if (camPos.distanceToSquared(lastSilCamPos) < 1e-8 && lastSilHash !== -1) {
			return;
		}
		lastSilCamPos.copy(camPos);

		let segCount = 0;
		let hash = 17;
		const segCenterY = data.segmentCenterY;
		const stretched = spiralStretch > 1e-5;

		for (let f = 0; f < 4; f++) {
			const normals = data.quadNormals[f];
			const centers = data.quadCenters[f];
			const k0 = f;
			const k1 = (f + 1) & 3;

			const faceNormal = (i: number) => {
				if (!stretched || i + 1 >= data.segments) return normals[i];
				const r0 = data.segmentRings[i];
				const r1 = data.segmentRings[i + 1];
				const ddy = stretchOffsetY(segCenterY[i + 1], spiralStretch) - stretchOffsetY(segCenterY[i], spiralStretch);
				silE1.subVectors(r0[k1], r0[k0]);
				silE2.subVectors(r1[k0], r0[k0]);
				silE2.y += ddy;
				return silNorm.crossVectors(silE1, silE2);
			};

			viewVec.subVectors(camPos, centers[0]);
			viewVec.y -= stretchOffsetY(segCenterY[0], spiralStretch);
			let prevFront = viewVec.dot(faceNormal(0)) > 0;

			for (let i = 1; i < data.segments; i++) {
				const dy = stretchOffsetY(segCenterY[i], spiralStretch);
				viewVec.subVectors(camPos, centers[i]);
				viewVec.y -= dy;
				const currFront = viewVec.dot(faceNormal(i)) > 0;
				if (currFront !== prevFront) {
					hash = (hash * 31 + (f << 12) + i) | 0;
					if (segCount < MAX_SIL_SEGMENTS) {
						const a = data.segmentRings[i][k0];
						const b = data.segmentRings[i][k1];
						const off = segCount * 6;
						silPositions[off] = a.x;
						silPositions[off + 1] = a.y + dy;
						silPositions[off + 2] = a.z;
						silPositions[off + 3] = b.x;
						silPositions[off + 4] = b.y + dy;
						silPositions[off + 5] = b.z;
						segCount++;
					}
				}
				prevFront = currFront;
			}
		}

		if (hash === lastSilHash) return;
		lastSilHash = hash;

		silGeo.instanceCount = segCount;
		silhouetteEdges.visible = segCount > 0;
		if (segCount > 0) {
			silBuffer.needsUpdate = true;
		}
	};

	const Y_AXIS = new THREE.Vector3(0, 1, 0);
	// Scroll slightly past the end of the spiral so the hand finishes its full snap right at the end.
	const spiralEndAngle = Math.max(Math.max(0, COIL_CONFIG.turns - 1) * Math.PI * 2, ribbonEndAngle);
	const POST_SPIRAL_SCROLL = 1.8;
	const maxScrollAngle = spiralEndAngle + POST_SPIRAL_SCROLL;
	// Begin sliding up right as DVD2 enters view so fingertips rise immediately over the bottom edge.
	const handSlideStartAngle = flipDotsSectionStartAngle - 0.6;
	const handSnapStartAngle = spiralEndAngle - 0.25;
	const handSlideEndAngle = handSnapStartAngle;
	// Leave the upper rows for the first quarter of the scroll after the spiral.
	const dotClearEndAngle = spiralEndAngle + POST_SPIRAL_SCROLL * 0.25;
	const dotClearAtAngle = (angle: number) => {
		const rise = THREE.MathUtils.clamp(THREE.MathUtils.inverseLerp(handSlideStartAngle, spiralEndAngle, angle), 0, 1);
		const tail = THREE.MathUtils.clamp(THREE.MathUtils.inverseLerp(spiralEndAngle, dotClearEndAngle, angle), 0, 1);
		return 0.8 * rise * (1.5 - 0.5 * rise) + 0.2 * tail;
	};
	// Scroll angle -> hand frame, linear between these keys. The turn runs almost to the spiral's end: the hand comes
	// round to face you, two fingers up and apart (frame 22), just before it; the rest of it and the close-in on the
	// snap (28 -> 34) play out past the spiral.
	const HAND_FRAME_AT_SPIRAL_END = 22;
	const HAND_FACING_BEFORE_SPIRAL_END = 0.25; // scroll angle, rad
	const HAND_CLOSE_IN_SCROLL = 1.0;
	const handFrameKeys: ReadonlyArray<readonly [angle: number, frame: number]> = [
		[handSlideStartAngle, 0],
		[spiralEndAngle - HAND_FACING_BEFORE_SPIRAL_END, HAND_FRAME_AT_SPIRAL_END],
		[maxScrollAngle - HAND_CLOSE_IN_SCROLL, HAND_PRE_SNAP_END_FRAME],
		[maxScrollAngle, HAND_SNAP_TRIGGER_FRAME],
	];
	const handFrameAtAngle = (angle: number) => {
		if (angle <= handFrameKeys[0][0]) return 0;
		for (let i = 1; i < handFrameKeys.length; i++) {
			const [a1, f1] = handFrameKeys[i];
			if (angle > a1) continue;
			const [a0, f0] = handFrameKeys[i - 1];
			return f0 + ((angle - a0) / Math.max(0.001, a1 - a0)) * (f1 - f0);
		}
		return HAND_SNAP_TRIGGER_FRAME;
	};
	const pitchPerRad =
		COIL_CONFIG.height / (Math.PI * 2 * Math.max(0.5, COIL_CONFIG.turns));

	const onResize = () => {
		const { width, height } = getViewportSize();
		camera.aspect = width / height;
		camera.updateProjectionMatrix();
		renderer.setPixelRatio(renderPixelRatio(width, height));
		renderer.setSize(width, height, false);
		edgeMaterial.resolution.set(width, height);
		ghostMaterial.uniforms.viewport.value.set(width, height);
		ghostMaterial.uniforms.pixelRatio.value = renderer.getPixelRatio();
		setCameraSpherical(
			CAMERA_CONFIG.distance,
			CAMERA_CONFIG.elevation,
			CAMERA_CONFIG.perspective,
			CAMERA_CONFIG.offsetY,
		);
		camera.updateMatrixWorld();
		projectsShelfLenis?.resize();
		syncProjectPortals();
		stripeDivider.setScrollAngle(currentScrollAngle, camera, arrowsScrollActive);
		placeEndingLabel();
		requestRender();
	};
	window.addEventListener('resize', onResize);
	const resizeObserver = new ResizeObserver(onResize);
	resizeObserver.observe(canvas);

	const scrollOffset = new THREE.Vector3();

	/** The All Projects view keeps the nav's highlight on it wherever the coil was scrolled. */
	let allProjectsOpen = false;

	const scrollToAngle = (angle: number) => {
		targetScrollAngle = THREE.MathUtils.clamp(angle, 0, maxScrollAngle);
		lastWheelTime = performance.now();
		scrollHint.acknowledgeScroll(lastWheelTime);
		scheduleFrame();
	};
	// A span of the ribbon, in pixels from its start, as the scroll angles over which it faces the camera.
	const ribbonSpan = (leftPx: number, widthPx: number) => ({
		start: angleAtRibbonPosition(leftPx),
		end: angleAtRibbonPosition(leftPx + widthPx),
	});
	// At the two reference views the near end of DVD3 is about 245 ribbon px from centre.
	const dvd3Section = dvd3SectionPx(data.outwardSampler, COIL_CONFIG.faceHeight);
	const dvd3LeadPx = 245;
	const dvd3Span = ribbonSpan(dvd3Section.left - dvd3LeadPx, dvd3Section.width + 2 * dvd3LeadPx);
	const dvd3RecolorEnd = angleAtRibbonPosition(dvd3Section.left + 120);
	const ph3Card = (id: string, leftInPh3: number) => ({
		id,
		angle: angleAtRibbonPosition(PH3_SECTION_PX.left + leftInPh3 + PH3_CARD_WIDTH_PX / 2),
		...ribbonSpan(PH3_SECTION_PX.left + leftInPh3, PH3_CARD_WIDTH_PX),
	});
	const hackClubNav = ph3Card('hackclub', 8);
	const purdueHackersNav = ph3Card('purduehackers', 684);
	const projectSpans = { horizons: [PJ1_LEFT_PX, PJ1_WIDTH_PX], midnight: [PJ2_LEFT_PX, PJ2_WIDTH_PX], bloom: [PJ3_LEFT_PX, PJ3_WIDTH_PX], warp: [PJ4_LEFT_PX, PJ4_WIDTH_PX] } as const;
	const sectionNav = new SectionNav(
		sectionNavEl,
		[
			// Home is the banner (PH1) alone: PH2's social links are the divider between Home and Projects.
			{ id: 'home', angle: 0, ...ribbonSpan(0, PH2_SECTION_PX.left), items: [] },
			{
				id: 'projects',
				angle: firstProjectAngle,
				...ribbonSpan(PJ1_LEFT_PX, PH4_SECTION_PX.left + PH4_SECTION_PX.width - PJ1_LEFT_PX),
				items: [
					...projectPortals.map(({ id, centerAngle }) => ({ id, angle: centerAngle, ...ribbonSpan(...projectSpans[id]) })),
					// PH4 is the "View all projects" strip, so the All Projects link lights while it faces the camera.
					{ id: 'more', ...ribbonSpan(PH4_SECTION_PX.left, PH4_SECTION_PX.width) },
				],
			},
			{
				id: 'work',
				angle: angleAtRibbonPosition(PH3_SECTION_PX.left + PH3_CARDS_WIDTH_PX / 2),
				...ribbonSpan(PH3_SECTION_PX.left, PH3_SECTION_PX.right - PH3_SECTION_PX.left),
				items: [hackClubNav, purdueHackersNav],
			},
			{
				id: 'personal',
				// Land on PH5's intro (photo and bio), not the middle of the long strip.
				angle: angleAtRibbonPosition(PH5_SECTION_PX.left + PH5_INTRO_FOCUS_PX),
				...ribbonSpan(PH5_SECTION_PX.left, PH5_SECTION_PX.width),
				items: [],
			},
		],
		scrollToAngle,
		maxScrollAngle,
		{
			onAllProjects: () => {
				if (projectsViewEl) openAllProjects();
				else setSpiralGapOpen(!spiralGapOpen);
			},
			beforeJump: () => {
				closeAllProjects();
				setSpiralGapOpen(false, false);
			},
		},
	);
	const updateSectionNav = () => sectionNav.update(currentScrollAngle);
	updateSectionNav();
	// The corner wordmark is a link home: a plain click scrolls the coil back to the banner like the nav's Home (closing
	// All Projects first); a modified click (new tab, etc.) follows the href.
	const onWordmarkClick = (e: MouseEvent) => {
		if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
		e.preventDefault();
		sectionNav.go('home');
	};
	siteWordmarkEl?.addEventListener('click', onWordmarkClick);

	const onWheel = (e: WheelEvent) => {
		// The All Projects views scroll on their own (Lenis handles the shelf); the coil isn't there to turn.
		if (allProjectsOpen) return;
		if (spiralGapOpen) {
			scheduleFrame();
			return;
		}
		e.preventDefault();
		let delta = e.deltaY;
		if (e.deltaMode === WheelEvent.DOM_DELTA_LINE) delta *= 16;
		else if (e.deltaMode === WheelEvent.DOM_DELTA_PAGE)
			delta *= window.innerHeight;
		// Clamp between 0 (top 2 rings) and maxScrollAngle (bottom ring rises into frame)
		const nextAngle = THREE.MathUtils.clamp(
			targetScrollAngle + delta * 0.00375,
			0,
			maxScrollAngle,
		);
		if (nextAngle !== targetScrollAngle) {
			lastWheelTime = performance.now();
			scrollHint.acknowledgeScroll(lastWheelTime);
			sectionNav.cancelJump();
			if (spiralGapTween) spiralGapTween.toAngle = null;
		}
		targetScrollAngle = nextAngle;
		scheduleFrame();
	};
	window.addEventListener('wheel', onWheel, { passive: false });

	const occluders: THREE.Object3D[] = [outwardMesh, otherFacesMesh];

	let pointerDownPos: { x: number; y: number } | null = null;
	let lastPointerPos: { x: number; y: number } | null = null;
	let suppressHoverUntilMove: { x: number; y: number } | null = null;

	const cursorPillEl = document.getElementById('cursor-pill');
	const cursorBadgeEl =
		cursorPillEl?.querySelector<HTMLElement>('.cursor-pill-badge') ?? null;
	let activeCursorLabel: string | null = null;
	let copiedUntil = 0;

	const cardPopoverEl = document.getElementById('card-popover');
	const cardPopoverSurfaceEl =
		cardPopoverEl?.querySelector<HTMLElement>('.card-popover-surface') ?? null;
	const cardPopoverTitleEl =
		cardPopoverEl?.querySelector<HTMLElement>('.card-popover-title') ?? null;
	const cardPopoverDescEl =
		cardPopoverEl?.querySelector<HTMLElement>('.card-popover-desc') ?? null;
	const cardPopoverBadgeEl =
		cardPopoverEl?.querySelector<HTMLImageElement>('.card-popover-badge img') ??
		null;
	const cardPopoverLinkEl =
		cardPopoverEl?.querySelector<HTMLElement>('.card-popover-link u') ?? null;
	const projectPopoverEl = document.getElementById('project-popover');
	const projectPopoverPanels = projectPopoverEl?.querySelectorAll<HTMLElement>('.card-popover-panel');
	const projectPopoverMedia = projectPopoverEl?.querySelector<HTMLElement>('.project-popover-media');
	const projectPrisms = projectPopoverMedia?.querySelectorAll<HTMLElement>('.project-popover-prism');
	const projectStills = projectPopoverMedia?.querySelectorAll<HTMLImageElement>('.project-popover-still');
	const projectPopoverIds = Object.keys(FIXED_PROJECT_POPOVERS);
	const reducedMotion =
		typeof matchMedia === 'function' &&
		matchMedia('(prefers-reduced-motion: reduce)').matches;
	let fixedProjectId: FixedProjectId | null = null;
	type PrismFlip = {
		animation: Animation;
		fromAngle: number;
		toAngle: number;
	};
	let projectFlipAnimations: PrismFlip[] = [];
	let activePopoverId: CardPopoverHover['id'] | null = null;
	let popoverVisible = false;
	let popoverHideTimer: number | null = null;
	let popoverCurrentX = 0;
	let popoverCurrentY = 0;
	let popoverTargetX = 0;
	let popoverTargetY = 0;
	let popoverGliding = false;

	// Originally designed for an XL monitor (1920x1080+); scale down proportionally on smaller screens.
	const CURSOR_PILL_DESIGN_VIEWPORT = { width: 1920, height: 1080 } as const;
	const CURSOR_PILL_MIN_SCALE = 0.6;
	const cursorPillScale = () => {
		const raw = Math.min(
			window.innerWidth / CURSOR_PILL_DESIGN_VIEWPORT.width,
			window.innerHeight / CURSOR_PILL_DESIGN_VIEWPORT.height,
		);
		return Math.min(1, Math.max(CURSOR_PILL_MIN_SCALE, raw));
	};

	const updateCursorPill = (
		label: string | null,
		clientX: number,
		clientY: number,
	) => {
		if (!cursorPillEl || !cursorBadgeEl) return;
		if (label) {
			if (label !== activeCursorLabel) {
				cursorBadgeEl.textContent = label;
				activeCursorLabel = label;
			}
			const scale = cursorPillScale();
			const pad = 8;
			const pillW = (cursorBadgeEl.offsetWidth || 106) * scale;
			const pillH = (cursorBadgeEl.offsetHeight || 36) * scale;
			const x = Math.min(clientX + 14, Math.max(pad, window.innerWidth - pillW - pad));
			const y = Math.min(clientY + 16, Math.max(pad, window.innerHeight - pillH - pad));
			cursorPillEl.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${scale})`;
			cursorPillEl.dataset.visible = 'true';
		} else if (activeCursorLabel !== null) {
			activeCursorLabel = null;
			cursorPillEl.dataset.visible = 'false';
		}
	};

	// The ending's contact icons are HTML over the canvas, so they show PH2's sticker pill ("X ↗") themselves.
	const endingIcons = endingContact.querySelectorAll<HTMLElement>('.ending-icon');
	let endingIconHovered = false;
	const onEndingIconMove = (e: PointerEvent) => {
		endingIconHovered = true;
		updateCursorPill(`${(e.currentTarget as HTMLElement).dataset.label} ↗`, e.clientX, e.clientY);
	};
	const onEndingIconLeave = () => {
		endingIconHovered = false;
		updateCursorPill(null, 0, 0);
	};
	for (const icon of endingIcons) {
		icon.addEventListener('pointerenter', onEndingIconMove);
		icon.addEventListener('pointermove', onEndingIconMove);
		icon.addEventListener('pointerleave', onEndingIconLeave);
	}

	ph3Papers.onCopy = () => {
		copiedUntil = performance.now() + 1400;
		updateCursorPill('Copied ✓', lastPointerPos?.x ?? 0, lastPointerPos?.y ?? 0);
		window.setTimeout(() => {
			if (activeCursorLabel === 'Copied ✓') updateCursorPill(null, 0, 0);
		}, 1400);
	};

	const clearPopoverHideTimer = () => {
		if (popoverHideTimer !== null) {
			window.clearTimeout(popoverHideTimer);
			popoverHideTimer = null;
		}
	};

	const updateCardPopover = (
		card: CardPopoverHover | null,
		immediateHide = false,
	) => {
		if (!cardPopoverEl || !cardPopoverSurfaceEl) return;
		if (card) {
			clearPopoverHideTimer();
			const wasVisible = popoverVisible;
			const switchedCard =
				wasVisible && activePopoverId !== null && card.id !== activePopoverId;

			if (card.id !== activePopoverId) {
				if (cardPopoverTitleEl) {
					cardPopoverTitleEl.textContent = card.popover.title;
				}
				if (cardPopoverDescEl) {
				cardPopoverDescEl.textContent = card.popover.description ?? '';
				}
				if (cardPopoverBadgeEl && card.popover.badgeSrc) {
					cardPopoverBadgeEl.src = card.popover.badgeSrc;
				}
				if (cardPopoverLinkEl) {
					cardPopoverLinkEl.textContent = card.popover.linkLabel ?? '';
				}
				if (switchedCard && !reducedMotion) {
					cardPopoverSurfaceEl.classList.remove('is-swapping');
					void cardPopoverSurfaceEl.offsetWidth;
					cardPopoverSurfaceEl.classList.add('is-swapping');
				}
				activePopoverId = card.id;
			}

			popoverVisible = true;
			cardPopoverEl.dataset.visible = 'true';
			cardPopoverEl.setAttribute('aria-hidden', 'false');

			const pad = 12;
			const popW = cardPopoverSurfaceEl.offsetWidth;
			const popH = cardPopoverSurfaceEl.offsetHeight;
			const x = THREE.MathUtils.clamp(
				Math.round(card.anchorX - popW * 0.5),
				pad,
				Math.max(pad, window.innerWidth - popW - pad),
			);
			const y = THREE.MathUtils.clamp(
				Math.round(card.anchorY + 2),
				pad,
				Math.max(pad, window.innerHeight - popH - pad),
			);

			popoverTargetX = x;
			popoverTargetY = y;

			if (!wasVisible || reducedMotion) {
				popoverCurrentX = x;
				popoverCurrentY = y;
				popoverGliding = false;
				cardPopoverEl.style.transform = `translate3d(${x}px, ${y}px, 0)`;
			} else if (switchedCard || popoverGliding) {
				popoverGliding = true;
				scheduleFrame();
			} else {
				popoverCurrentX = x;
				popoverCurrentY = y;
				cardPopoverEl.style.transform = `translate3d(${x}px, ${y}px, 0)`;
			}
		} else if (immediateHide) {
			clearPopoverHideTimer();
			if (popoverVisible || activePopoverId !== null) {
				popoverVisible = false;
				popoverGliding = false;
				activePopoverId = null;
				cardPopoverEl.dataset.visible = 'false';
				cardPopoverEl.setAttribute('aria-hidden', 'true');
				cardPopoverSurfaceEl.classList.remove('is-swapping');
			}
		} else if (popoverVisible && popoverHideTimer === null) {
			// Short grace window so moving across the 20px gap between Hack Club & Purdue Hackers
			// glides the popover smoothly from one card to the other instead of disappearing
			popoverHideTimer = window.setTimeout(() => {
				popoverHideTimer = null;
				popoverVisible = false;
				popoverGliding = false;
				activePopoverId = null;
				cardPopoverEl.dataset.visible = 'false';
				cardPopoverEl.setAttribute('aria-hidden', 'true');
				cardPopoverSurfaceEl.classList.remove('is-swapping');
			}, 160);
		}
	};

	const currentPrismAngle = ({ animation, fromAngle, toAngle }: PrismFlip): number => {
		const timing = animation.effect?.getComputedTiming();
		const progress = timing?.progress;
		if (typeof progress === 'number') {
			return fromAngle + (toAngle - fromAngle) * progress;
		}
		const localTime = Number(timing?.localTime ?? 0);
		const endTime = Number(timing?.endTime ?? Infinity);
		return localTime >= endTime ? toAngle : fromAngle;
	};

	const updateFixedProjectPopover = (projectId: FixedProjectId | null) => {
		if (projectId === fixedProjectId || !projectPopoverEl || !projectPopoverPanels) return;
		const previousFlips = projectFlipAnimations;
		const currentAngles = previousFlips.map(currentPrismAngle);
		for (const { animation } of previousFlips) animation.cancel();
		projectFlipAnimations = [];
		projectPopoverMedia?.removeAttribute('data-flipping');
		if (projectId) {
			if (!fixedProjectId) {
				updateCardPopover(null, true);
				dvd2?.clearHover();
				ph4Portal.setHover(null);
				ph4Footer?.setHover(false);
			}
			for (const still of projectStills ?? []) still.hidden = still.dataset.card !== projectId;
			const next = projectPopoverIds.indexOf(projectId);
			const previous = fixedProjectId ? projectPopoverIds.indexOf(fixedProjectId) : -1;
			if (projectPrisms && previous >= 0 && !reducedMotion) {
				const targetAngle = -next * PROJECT_FACE_ANGLE;
				const wasFlipping = currentAngles.length === projectPrisms.length;
				const direction = next > previous ? 1 : -1;
				const flips: PrismFlip[] = Array.from(projectPrisms, (prism, column) => {
					const order = direction > 0 ? column : projectPrisms.length - 1 - column;
					const fromAngle = wasFlipping ? currentAngles[column] : -previous * PROJECT_FACE_ANGLE;
					const delta = Math.abs(targetAngle - fromAngle);
					const baseDuration = wasFlipping
						? Math.max(180, Math.min(420, (delta / PROJECT_FACE_ANGLE) * 280))
						: Math.min(700, 520 + Math.max(0, Math.abs(next - previous) - 1) * 90);
					const duration = wasFlipping ? baseDuration + order * 12 : baseDuration;
					const delay = wasFlipping ? 0 : order * 8;
					const animation = prism.animate(
						[
							{ transform: `rotateY(${fromAngle}deg)` },
							{ transform: `rotateY(${targetAngle}deg)` },
						],
						{
							duration,
							delay,
							easing: wasFlipping ? 'cubic-bezier(0.22, 0.61, 0.36, 1)' : 'cubic-bezier(0.4, 0, 0.2, 1)',
							fill: 'both',
						},
					);
					return { animation, fromAngle, toAngle: targetAngle };
				});
				projectFlipAnimations = flips;
				projectPopoverMedia?.setAttribute('data-flipping', '');
				void Promise.allSettled(flips.map(({ animation }) => animation.finished)).then(() => {
					if (projectFlipAnimations !== flips) return;
					projectPopoverMedia?.removeAttribute('data-flipping');
					for (const { animation } of flips) animation.cancel();
					projectFlipAnimations = [];
				});
			}
			projectPopoverMedia?.setAttribute('aria-label', FIXED_PROJECT_POPOVERS[projectId].imageAlt);
			for (const panel of projectPopoverPanels) {
				const active = panel.dataset.card === projectId;
				panel.dataset.active = String(active);
				panel.setAttribute('aria-hidden', String(!active));
			}
		}
		fixedProjectId = projectId;
		projectPopoverEl.dataset.visible = String(projectId !== null);
		projectPopoverEl.setAttribute('aria-hidden', String(projectId === null));
	};

	const onPointerDown = (e: PointerEvent) => {
		if (
			stripeDivider.handlePointerDown(e, canvas, camera, occluders)
		) {
			updateCursorPill(null, 0, 0);
			updateCardPopover(null, true);
			canvas.style.cursor = 'grabbing';
			pointerDownPos = null;
			return;
		}
		if (flipDots.handlePointerDown(e, canvas, camera, occluders)) {
			pointerDownPos = null;
			scheduleFrame();
			return;
		}
		if (ph6.handlePointerDown(e, canvas, camera, occluders)) {
			canvas.style.cursor = 'grabbing';
			pointerDownPos = null;
			return;
		}
		pointerDownPos = { x: e.clientX, y: e.clientY };
	};

	let pendingHover: { x: number; y: number } | null = null;
	const onPointerMove = (e: PointerEvent) => {
		if (stripeDivider.handlePointerDrag(e)) {
			lastPointerPos = { x: e.clientX, y: e.clientY };
			canvas.style.cursor = 'grabbing';
			return;
		}
		if (flipDots.handlePointerDrag(e, canvas, camera, occluders)) {
			scheduleFrame();
			return;
		}
		if (ph6.handlePointerDrag(e)) {
			canvas.style.cursor = 'grabbing';
			return;
		}
		if (e.buttons === 0) {
			if (suppressHoverUntilMove) {
				if (Number.isNaN(suppressHoverUntilMove.x)) {
					suppressHoverUntilMove = { x: e.clientX, y: e.clientY };
					return;
				}
				if (Math.hypot(e.clientX - suppressHoverUntilMove.x, e.clientY - suppressHoverUntilMove.y) <= 4) {
					return;
				}
				suppressHoverUntilMove = null;
			}
			endingAnim.hover(e.clientX, e.clientY);
			lastPointerPos = { x: e.clientX, y: e.clientY };
			pendingHover = lastPointerPos;
			if (activeCursorLabel !== null) {
				updateCursorPill(activeCursorLabel, e.clientX, e.clientY);
			}
			ph4Popover.move(e.clientX, e.clientY);
			scheduleFrame();
		}
	};

	const onPointerUp = (e: PointerEvent) => {
		if (flipDots.handlePointerRelease(e.pointerId, canvas)) return;
		if (ph6.handlePointerRelease(e.pointerId, canvas)) {
			pendingHover = { x: e.clientX, y: e.clientY };
			scheduleFrame();
			return;
		}
		if (stripeDivider.handlePointerRelease(e.pointerId, canvas)) {
			lastPointerPos = { x: e.clientX, y: e.clientY };
			pendingHover = lastPointerPos;
			scheduleFrame();
			return;
		}
		if (!pointerDownPos) return;
		const dist = Math.hypot(
			e.clientX - pointerDownPos.x,
			e.clientY - pointerDownPos.y,
		);
		pointerDownPos = null;
		if (dist < 5) {
			const clickArgs = [e.clientX, e.clientY, canvas, camera, occluders] as const;
			if (e.button === 0 && fixedProjectId === null && ph4Footer?.hitTest(...clickArgs)) {
				if (projectsViewEl) openAllProjects();
				else setSpiralGapOpen(!spiralGapOpen);
				return;
			}
			if (spiralGapOpen || spiralStretch > 1e-3) return;
			if (
				!socialStickers.handleClick(...clickArgs) &&
				!projectPortals.some(({ portal }) => portal.handleClick(...clickArgs)) &&
				(e.button !== 0 || !ph3Papers.handleClick(...clickArgs)) &&
				!ph3Cards.handleClick(...clickArgs)
			) {
				htmlRibbon?.handleClick(...clickArgs);
			}
		}
	};

	const onPointerCancel = (e: PointerEvent) => {
		stripeDivider.handlePointerRelease(e.pointerId, canvas);
		flipDots.handlePointerRelease(e.pointerId, canvas);
		ph6.handlePointerRelease(e.pointerId, canvas);
		pointerDownPos = null;
		canvas.style.cursor = '';
	};

	const onPointerLeave = () => {
		if (stripeDivider.isHeld || ph6.isBlockHeld) return;
		pendingHover = null;
		lastPointerPos = null;
		endingAnim.clearHover();
		ph6.clearHover();
		wordmarkWave.clearHover();
		needsRender = true;
		ph3Papers.clearHover();
		updateCursorPill(null, 0, 0);
		updateCardPopover(null, true);
		ph4Portal.setHover(null);
		dvd2?.clearHover();
		ph4Footer?.setHover(false);
		htmlRibbon?.handlePointerLeave();
		canvas.style.cursor = '';
	};

	canvas.addEventListener('pointerdown', onPointerDown);
	canvas.addEventListener('pointermove', onPointerMove);
	canvas.addEventListener('pointerup', onPointerUp);
	canvas.addEventListener('pointercancel', onPointerCancel);
	canvas.addEventListener('pointerleave', onPointerLeave);

	const frustum = new THREE.Frustum();
	const projScreenMatrix = new THREE.Matrix4();

	const onVisibilityChange = () => {
		if (document.hidden) {
			if (rafId !== null) cancelAnimationFrame(rafId);
			rafId = null;
			lastFrameTime = null;
		} else {
			requestRender();
		}
	};
	document.addEventListener('visibilitychange', onVisibilityChange);

	let lastFrameTime: number | null = null;
	let lastPapersScrollAngle = currentScrollAngle;
	let waveVisible = true;
	let headlineVisible = true;
	let arrowsVisible = true;
	let workVisible = false;
	let projectsVisible = false;
	let aboutVisible = false;
	let footerVisible = false;
	let stripesVisible = false;
	let dvd2Visible = false;
	let flipDotsVisible = false;
	let ph5OnScreen = false;
	let dvd3Visible = false;
	// "View all projects" turns the coil the way scrolling forward does until its last turn has climbed out of the top of
	// the screen; then the All Projects list (Figma 125:2) fades in. Scrolling orbits the camera and lowers it along the
	// thread; here the coil itself turns and rises by the same pitch, so the spiral holds its shape while its ribbon runs
	// along it and off the top. Back turns it back down into place on its own, slower curve with a long settle.
	// The turn is longer from higher up the coil (up to ~4 turns from the top, ~2 from the end), so its length grows with
	// the distance to keep the spin unhurried: ms = base + per-radian, clamped. Back gets a touch more for its settle.
	const screwOutMs = (turn: number) => THREE.MathUtils.clamp(1300 + turn * 45, 1750, 2500);
	const screwInMs = (turn: number) => screwOutMs(turn) + 250;
	/** How far past the point where the coil clears the screen the turn carries on (its ease-out finishes off screen). */
	const SCREW_OVERSHOOT = 1.04;
	const easeInOutCubic = (u: number) => u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2;
	const easeOutCubic = (u: number) => 1 - (1 - u) ** 3;
	// CSS cubic-bezier(0.32, 0, 0.18, 1): eases off the mark, then spends its back half slowing into place so the coil
	// glides to rest rather than braking.
	const easeSettle = (u: number) => {
		const [x1, y1, x2, y2] = [0.32, 0, 0.18, 1];
		const bez = (t: number, a: number, b: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t ** 2 * (1 - t) + t ** 3;
		let lo = 0;
		let hi = 1;
		for (let i = 0; i < 24; i++) {
			const mid = (lo + hi) / 2;
			if (bez(mid, x1, x2) < u) lo = mid;
			else hi = mid;
		}
		return bez((lo + hi) / 2, y1, y2);
	};
	/** Scroll angle the turn covers by the end (radians, forward like scrolling down), set on each open. */
	let screwTurn = 0;
	// The ribbon's far end is the coil's lowest point (padded for strips hung off the face). The camera looks down, so the
	// far side of the last turn sits higher on screen than the end itself: the coil has left once every point along that
	// turn is past the top of the screen.
	const RIBBON_TURN_ARC = 2 * Math.PI * COIL_CONFIG.radius * 1.2;
	const RIBBON_EDGE_SAMPLES = 24;
	const ribbonEndTurn = Array.from({ length: RIBBON_EDGE_SAMPLES }, (_, i) => {
		const along = (i / (RIBBON_EDGE_SAMPLES - 1)) * RIBBON_TURN_ARC;
		const point = data.outwardSampler.sampleAtOutwardArc(data.outwardSampler.totalOutwardLength - along).center;
		point.y -= COIL_CONFIG.faceHeight;
		return point;
	});
	// Whole additional turns end at the same azimuth, displaced by their pitch.
	for (const point of ribbonEndTurn) point.y -= GHOST_TURNS * COIL_CONFIG.height / COIL_CONFIG.turns;
	const ribbonEndY = Math.min(...ribbonEndTurn.map((point) => point.y));
	const ribbonEdgeOnScreen = new THREE.Vector3();
	// Just short of the edge: the list's fade covers the last sliver on its way out. A point that has risen behind the
	// camera counts as gone too (projected, it would flip to the bottom of the screen).
	const coilOffScreen = () => ribbonEndTurn.every((point) => {
		ribbonEdgeOnScreen.copy(point).applyMatrix4(helixGroup.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
		if (ribbonEdgeOnScreen.z >= 0) return true;
		return ribbonEdgeOnScreen.applyMatrix4(camera.projectionMatrix).y > 0.92;
	});
	/** Scroll angle the coil is turned by right now (0 at rest). */
	let screwAngle = 0;
	/** The turn under way: from one angle to another over a duration on its own easing; null when still. */
	let screwTween: { from: number; to: number; start: number; ms: number; ease: (u: number) => number } | null = null;
	const coilAway = () => screwAngle !== 0 || screwTween !== null || spiralGapOpen || spiralStretch > 1e-3;
	const SPIRAL_STRETCH_OPEN = 1.16;
	const SPIRAL_LIFT_TURNS = 1.02;
	const SPIRAL_ANGLE_OFFSET = -0.40;
	const SPIRAL_DOWN_BEND = 1.88;
	const SPIRAL_GAP_MS = 650;
	const turnPitch = COIL_CONFIG.height / COIL_CONFIG.turns;
	const ph4BendStartY = topCenterY - (dvd2CenterAngle + SPIRAL_ANGLE_OFFSET) * pitchPerRad;
	function stretchOffsetY(cy: number, stretch: number) {
		if (stretch === 0) return 0;
		const downTurns = Math.max(0, (ph4BendStartY - cy) / turnPitch);
		return stretch * (cy - SPIRAL_DOWN_BEND * downTurns * downTurns);
	}
	function syncHelixY() {
		const focusCenterY = topCenterY - currentScrollAngle * pitchPerRad;
		// Lift as the coil stretches so the opened gap between the front turns sits centered in the viewport.
		helixGroup.position.y = screwAngle * pitchPerRad - spiralStretch * (focusCenterY - turnPitch * SPIRAL_LIFT_TURNS);
		helixGroup.updateMatrixWorld();
	}
	function setScrewAngle(angle: number) {
		screwAngle = angle;
		// The inverse of a camera scroll step: the camera turns by +angle about the axis and drops by angle * pitch, so the
		// coil turns by -angle and rises.
		helixGroup.rotation.y = -angle * scrollDirSign;
		syncHelixY();
	}
	/** The smallest forward turn that takes the coil's last turn off the top of the screen, found by bisection. */
	function exitAngle() {
		// Measured from the scroll's own camera.
		camera.updateMatrixWorld();
		const resting = screwAngle;
		const viewHalfHeight = camera.position.distanceTo(controls.target) * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
		let lo = 0;
		let hi = (controls.target.y + viewHalfHeight * 2 - ribbonEndY) / pitchPerRad;
		for (let i = 0; i < 20; i++) {
			const mid = (lo + hi) / 2;
			setScrewAngle(mid);
			if (coilOffScreen()) hi = mid;
			else lo = mid;
		}
		setScrewAngle(resting);
		return hi;
	}
	function startScrewTween(to: number, ms: number, ease: (u: number) => number) {
		if (reducedMotion) {
			setScrewAngle(to);
			screwTween = null;
			return;
		}
		screwTween = { from: screwAngle, to, start: performance.now(), ms, ease };
	}
	function setProjectsViewOpen(open: boolean) {
		if (!projectsViewEl) return;
		if ((projectsViewEl.dataset.open === 'true') === open) return;
		projectsViewEl.dataset.open = open ? 'true' : 'false';
		projectsViewEl.inert = !open;
		if (open) projectsViewEl.scrollTop = 0;
		if (projectsBackEl) {
			projectsBackEl.dataset.visible = open ? 'true' : 'false';
			projectsBackEl.tabIndex = open ? 0 : -1;
		}
	}
	function openAllProjects() {
		if (!projectsViewEl || allProjectsOpen) return;
		// Just past where the coil clears the screen, so almost the whole turn is on screen and the list opens as it
		// leaves (`coilOffScreen`), with only the easing's last moment playing out behind the fade.
		if (screwAngle === 0) screwTurn = exitAngle() * SCREW_OVERSHOOT;
		startScrewTween(screwTurn, screwOutMs(screwTurn) * (1 - screwAngle / screwTurn), easeInOutCubic);
		allProjectsOpen = true;
		// Reduced motion skips the turn, so there is no frame to open the list from.
		if (!screwTween) setProjectsViewOpen(true);
		// Popovers hang off the coil, so they go when it does.
		updateCardPopover(null, true);
		ph4Portal.setHover(null);
		sectionNav.hold('projects', 'more');
		updateSectionNav();
		requestRender();
	}
	function closeAllProjects() {
		if (!allProjectsOpen) return;
		startScrewTween(0, screwInMs(screwTurn) * Math.min(1, screwAngle / screwTurn), easeSettle);
		allProjectsOpen = false;
		setProjectsViewOpen(false);
		sectionNav.release();
		updateSectionNav();
		requestRender();
	}
	// Clicking "All Projects" while the in-page All Projects view is disabled stretches the entire coil's height
	// uniformly (keeping ribbon height and length unchanged), widening the vertical gap between every turn equally.
	let spiralGapTween: {
		from: number;
		to: number;
		fromAngle: number;
		toAngle: number | null;
		start: number;
		ms: number;
		ease: (u: number) => number;
	} | null = null;
	function stepScrollAngleDirect(nextAngle: number) {
		const step = nextAngle - currentScrollAngle;
		if (Math.abs(step) <= 1e-7) return;
		currentScrollAngle = nextAngle;
		targetScrollAngle = nextAngle;
		ghostClock += step * GHOST_SCROLL_SPEED;
		const dyScroll = -step * pitchPerRad;
		scrollOffset.subVectors(camera.position, controls.target);
		scrollOffset.applyAxisAngle(Y_AXIS, step * scrollDirSign);
		controls.target.y += dyScroll;
		camera.position.copy(controls.target).add(scrollOffset);
		camera.lookAt(controls.target);
		updateSectionNav();
		const workCardMorph = (center: number) => THREE.MathUtils.smoothstep(currentScrollAngle, center - 0.9, center + 0.06);
		wordmarkWave.setScrollAngle(currentScrollAngle);
		headlineDotMatrix.setScrollAngle(currentScrollAngle);
		ph2Arrows.setJoinProgress(headlineDotMatrix.joinProgress);
		if (headlineDotMatrix.showsArrows) {
			headlineDotMatrix.syncMarquee(marqueeClock);
		}
		ph3Cards.setMorphs(workCardMorph(hackClubNav.angle), workCardMorph(purdueHackersNav.angle));
	}
	function setSpiralStretch(stretch: number) {
		spiralStretch = stretch;
		helixGroup.updateMatrixWorld(true);
		collectStretchables(helixGroup);
		for (const entry of stretchGeos) {
			const { posAttr, baseY, centerY, geometry } = entry;
			for (let i = 0; i < baseY.length; i++) {
				posAttr.setY(i, baseY[i] + stretchOffsetY(centerY[i], stretch));
			}
			posAttr.needsUpdate = true;
			geometry.computeBoundingSphere();
		}
		for (const entry of stretchInstanced) {
			const { mesh, baseY, centerY } = entry;
			const matArr = mesh.instanceMatrix.array as Float32Array;
			for (let i = 0; i < baseY.length; i++) {
				matArr[i * 16 + 13] = baseY[i] + stretchOffsetY(centerY[i], stretch);
			}
			mesh.instanceMatrix.needsUpdate = true;
		}
		for (const entry of stretchNodes) {
			entry.obj.position.y = entry.baseY + stretchOffsetY(entry.centerY, stretch);
		}
		const flapTip = ph3Papers.getFlapTipPosition();
		if (flapTip) {
			ph3Papers.setFlapYOffset(stretchOffsetY(nearestCenterlineY(flapTip.x, flapTip.y, flapTip.z), stretch));
		}
		const edgeArr = staticEdgeBuf.array as Float32Array;
		for (let i = 0, p = 0; i < edgeArr.length; i += 3, p++) {
			edgeArr[i + 1] = baseStaticEdgeArr[i + 1] + stretchOffsetY(staticEdgeCenterY[p], stretch);
		}
		staticEdgeBuf.needsUpdate = true;
		const endDownTurns = Math.max(0, (ph4BendStartY - endCapCenterY) / turnPitch);
		const endSlopeScale = 1 + stretch * (1 + (2 * SPIRAL_DOWN_BEND * endDownTurns) / turnPitch);
		ghostMaterial.uniforms.pitch.value = pitchPerRad * endSlopeScale;
		const endOffsetY = stretchOffsetY(endCapCenterY, stretch);
		ghost.position.y = endOffsetY;
		ghostEdges.position.y = endOffsetY;
		syncHelixY();
		lastSilHash = -1;
	}
	let spiralReturnAngle: number | null = null;
	const projectsShelfLenis =
		projectsShelfEl && projectsShelfContentEl && !reducedMotion
			? new Lenis({
				wrapper: projectsShelfEl,
				content: projectsShelfContentEl,
				lerp: 0.16,
				smoothWheel: true,
				wheelMultiplier: 0.9,
				autoRaf: false,
			})
			: null;
	projectsShelfLenis?.stop();
	function setSpiralGapOpen(open: boolean, restoreAngle = true) {
		if (spiralGapOpen === open) return;
		spiralGapOpen = open;
		const target = open ? SPIRAL_STRETCH_OPEN : 0;
		let targetAngle: number | null = null;
		if (open) {
			spiralReturnAngle = currentScrollAngle;
			targetAngle = THREE.MathUtils.clamp(dvd2CenterAngle + SPIRAL_ANGLE_OFFSET, 0, maxScrollAngle);
			targetScrollAngle = currentScrollAngle;
		} else if (restoreAngle && spiralReturnAngle !== null) {
			targetAngle = spiralReturnAngle;
			spiralReturnAngle = null;
			targetScrollAngle = currentScrollAngle;
		} else {
			spiralReturnAngle = null;
		}
		const angleDelta = targetAngle !== null ? Math.abs(targetAngle - currentScrollAngle) : 0;
		const durationMs = THREE.MathUtils.clamp(SPIRAL_GAP_MS + angleDelta * 140, SPIRAL_GAP_MS, 1400);
		if (reducedMotion) {
			if (targetAngle !== null) stepScrollAngleDirect(targetAngle);
			setSpiralStretch(target);
			spiralGapTween = null;
		} else {
			spiralGapTween = {
				from: spiralStretch,
				to: target,
				fromAngle: currentScrollAngle,
				toAngle: targetAngle,
				start: performance.now(),
				ms: open ? durationMs : durationMs * 1.2,
				ease: open ? easeSettle : easeOutCubic,
			};
		}
		if (open) {
			suppressHoverUntilMove = null;
			updateCardPopover(null, true);
			updateFixedProjectPopover(null);
			ph4Portal.setHover(null);
			updateCursorPill(null, 0, 0);
			dvd2?.clearHover();
			ph3Papers.clearHover();
			ph6.clearHover();
			ph4Footer?.setHover(false);
			sectionNav.hold('projects', 'more');
		} else {
			// Require actual pointer movement before triggering bento/wordmark hovers after closing All Projects.
			suppressHoverUntilMove = lastPointerPos ? { ...lastPointerPos } : { x: NaN, y: NaN };
			pendingHover = null;
			ph4Portal.setHover(null);
			dvd2?.clearHover();
			wordmarkWave.clearHover();
			ph4Footer?.setHover(false);
			updateCardPopover(null, true);
			updateCursorPill(null, 0, 0);
			sectionNav.release();
		}
		if (projectsShelfEl) {
			projectsShelfEl.dataset.open = open ? 'true' : 'false';
			projectsShelfEl.inert = !open;
			if (open) {
				projectsShelfEl.scrollTop = 0;
				projectsShelfLenis?.resize();
				projectsShelfLenis?.scrollTo(0, { immediate: true });
				projectsShelfLenis?.start();
			} else {
				projectsShelfLenis?.stop();
			}
		}
		ph4Footer?.setViewing(open);
		updateSectionNav();
		requestRender();
	}
	function updateSpiralGap(now: number) {
		if (!spiralGapTween) return false;
		const { from, to, fromAngle, toAngle, start, ms, ease } = spiralGapTween;
		const u = ms > 0 ? THREE.MathUtils.clamp((now - start) / ms, 0, 1) : 1;
		const eased = u >= 1 ? 1 : ease(u);
		if (toAngle !== null) {
			stepScrollAngleDirect(u >= 1 ? toAngle : fromAngle + (toAngle - fromAngle) * eased);
		}
		setSpiralStretch(u >= 1 ? to : from + (to - from) * eased);
		if (lastPointerPos && !suppressHoverUntilMove) pendingHover = lastPointerPos;
		if (u >= 1) spiralGapTween = null;
		return true;
	}
	const onMoreProjectsClick = () => {
		if (projectsViewEl) openAllProjects();
		else setSpiralGapOpen(!spiralGapOpen);
	};
	if (projectsViewEl) {
		projectsBackEl?.addEventListener('click', closeAllProjects);
	}
	const onProjectsShelfBackClick = (e: MouseEvent) => {
		lastPointerPos = { x: e.clientX, y: e.clientY };
		setSpiralGapOpen(false);
	};
	projectsShelfBackEl?.addEventListener('click', onProjectsShelfBackClick);
	moreProjectsLink?.addEventListener('click', onMoreProjectsClick);
	const onProjectsKey = (e: KeyboardEvent) => {
		if (e.key === 'Escape') {
			if (allProjectsOpen) closeAllProjects();
			if (spiralGapOpen) setSpiralGapOpen(false);
		}
	};
	window.addEventListener('keydown', onProjectsKey);
	function updateCoilScrew(now: number) {
		if (!screwTween) return false;
		const { from, to, start, ms, ease } = screwTween;
		const u = ms > 0 ? THREE.MathUtils.clamp((now - start) / ms, 0, 1) : 1;
		// Land exactly on the target: an easing that ends a hair short would leave the coil "mid-turn", and the next open
		// would reuse this turn's distance instead of measuring its own.
		setScrewAngle(u >= 1 ? to : from + (to - from) * ease(u));
		if (u >= 1) screwTween = null;
		if (allProjectsOpen && (!screwTween || coilOffScreen())) setProjectsViewOpen(true);
		return true;
	}

	function animate(now: number) {
		rafId = null;
		// Everything steps by elapsed time, so skipping frames only lowers the frame rate, not the motion.
		if (lastFrameTime !== null && now - lastFrameTime < (document.hasFocus() ? FRAME_MS : UNFOCUSED_FRAME_MS) - 1) {
			scheduleFrame();
			return;
		}
		const elapsedSeconds = lastFrameTime === null ? 1 / 60 : (now - lastFrameTime) / 1000;
		const dt = Math.min(elapsedSeconds, 0.05);
		lastFrameTime = now;
		const diff = spiralGapTween?.toAngle !== null && spiralGapTween !== null ? 0 : targetScrollAngle - currentScrollAngle;
		let scrolledThisFrame = false;
		let scrollRadPerSec = 0;
		if (Math.abs(diff) > 1e-6) {
			scrolledThisFrame = true;
			const step = Math.abs(diff) > 1e-4 ? diff * (1 - Math.pow(0.88, dt * 60)) : diff;
			currentScrollAngle += step;
			scrollRadPerSec = step / dt;
			ghostClock += step * GHOST_SCROLL_SPEED;
			updateSectionNav();
			// Each Work card fills in as it approaches the camera.
			const workCardMorph = (center: number) => THREE.MathUtils.smoothstep(currentScrollAngle, center - 0.9, center + 0.06);
			wordmarkWave.setScrollAngle(currentScrollAngle);
			headlineDotMatrix.setScrollAngle(currentScrollAngle);
			ph2Arrows.setJoinProgress(headlineDotMatrix.joinProgress);
			if (headlineDotMatrix.showsArrows) {
				headlineDotMatrix.syncMarquee(marqueeClock);
			}
			ph3Cards.setMorphs(workCardMorph(hackClubNav.angle), workCardMorph(purdueHackersNav.angle));
			const dyScroll = -step * pitchPerRad;

			scrollOffset.subVectors(camera.position, controls.target);
			scrollOffset.applyAxisAngle(Y_AXIS, step * scrollDirSign);
			controls.target.y += dyScroll;
			camera.position.copy(controls.target).add(scrollOffset);
			camera.lookAt(controls.target);
			if (spiralStretch > 0) syncHelixY();
			if (lastPointerPos) {
				pendingHover = lastPointerPos;
			}
			needsRender = true;
		}

		if (controls.autoRotate) {
			controls.update(dt);
			needsRender = true;
		}
		if (updateCoilScrew(now)) needsRender = true;
		if (updateSpiralGap(now)) needsRender = true;
		if (spiralGapOpen && projectsShelfLenis) {
			projectsShelfLenis.raf(now);
		}

		if (needsRender) {
			camera.updateMatrixWorld();
			const projectId = syncProjectPortals();
			// Once the coil is unscrewing it no longer sits where the scroll says, so no project faces the camera.
			updateFixedProjectPopover(coilAway() ? null : projectId);
			projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
			frustum.setFromProjectionMatrix(projScreenMatrix);
			ghostVisible = frustum.intersectsObject(ghost);
			waveVisible = frustum.intersectsObject(wordmarkWave.mesh);
			headlineVisible = frustum.intersectsObject(headlineDotMatrix.mesh);
			arrowsVisible = frustum.intersectsObject(ph2Arrows.mesh);
			workVisible = frustum.intersectsObject(workHeader.mesh);
			projectsVisible = frustum.intersectsObject(projectsHeader.mesh);
			aboutVisible = frustum.intersectsObject(aboutHeader.mesh);
			footerVisible = ph4Footer !== null && frustum.intersectsObject(ph4Footer.mesh);
			stripesVisible = stripeDivider.isInFrustum(frustum);
			// The wall shows from higher up the coil too, so its blobs drift whenever any of it is on screen.
			// PH4 also shows on the coil turns above and below, so only its azimuth has to face the camera.
			const dvd2Azimuth = THREE.MathUtils.euclideanModulo(currentScrollAngle - dvd2CenterAngle + Math.PI, 2 * Math.PI) - Math.PI;
			dvd2Visible = dvd2 !== null && frustum.intersectsObject(dvd2.mesh) &&
				Math.abs(dvd2Azimuth) < Math.PI / 2 + PH4_SECTION_PX.width / 2 / RIBBON_PX_PER_RAD;
			// The reveal plays once the dots' middle turns toward the camera, but they only rearm once every dot has
			// turned out of sight: rearming parks the discs flat, which would show as a snap while any are on screen.
			const flipDotsInFrustum = frustum.intersectsObject(flipDots.mesh);
			const flipDotsFromFront = Math.abs(currentScrollAngle - flipDotsCenterAngle);
			if (!flipDotsVisible && flipDotsInFrustum && flipDotsFromFront < Math.PI / 2) {
				flipDotsVisible = true;
				flipDots.reveal();
			} else if (flipDotsVisible && (!flipDotsInFrustum || flipDotsFromFront > Math.PI / 2 + DVD2_SECTION_PX.width / 2 / RIBBON_PX_PER_RAD)) {
				flipDotsVisible = false;
				if (currentScrollAngle < flipDotsCenterAngle) flipDots.rearm();
			}
			dvd3Visible = frustum.intersectsObject(dvd3);
			ph5OnScreen = frustum.intersectsObject(ph5.mesh)
				&& Math.abs(currentScrollAngle - ph5CenterAngle) < Math.PI / 2 + PH5_SECTION_PX.width / 2 / RIBBON_PX_PER_RAD;
		}
		// A sliding column the pointer is over finishes its slide once the portal covers it, so the jump stays hidden.
		const jumpKey = dvd2?.pendingJumpKey;
		if (jumpKey && ph4Portal.revealFor(jumpKey) >= 0.98) dvd2?.completeJump();
		if (dvd2) edgeMaterial.uniforms.uPh4AxisDepth.value = dvd2.axisDepth(camera);
		if (ph4Portal.update(dt, (key) => dvd2?.tileBounds(key, canvas, camera) ?? null, (key) => dvd2?.tileIsSliding(key) ?? false)) needsRender = true;
		const animateGhost = ghostVisible && !reducedMotion;
		const ghostFrame = Math.floor(ghostClock * GHOST_FPS);
		if (animateGhost && ghostMaterial.uniforms.time.value !== ghostFrame / GHOST_FPS) {
			ghostMaterial.uniforms.time.value = ghostFrame / GHOST_FPS;
			ghostMaterial.uniforms.drawingFrame.value = THREE.MathUtils.euclideanModulo(ghostFrame, 65536);
			needsRender = true;
		}
		const animateDvd2Button = dvd2Visible && !reducedMotion;
		if (animateDvd2Button && dvd2?.update(dt)) needsRender = true;
		flipDots.setLooping(flipDotsVisible);
		flipDots.setBlackout((currentScrollAngle - flipDotsBlackoutStartAngle) / flipDotsBlackoutSpan);
		if (flipDots.update()) needsRender = true;
		ph6.setOnScreen(ph5OnScreen);
		ph6.setAlbumFocus(currentScrollAngle >= ph6AlbumFocusAngles[0] && currentScrollAngle <= ph6AlbumFocusAngles[1]);
		ph6.setScroll((currentScrollAngle - ph5CenterAngle) * RIBBON_PX_PER_RAD);
		ph6.setAlbumScroll((currentScrollAngle - (ph6AlbumFocusAngles[0] + ph6AlbumFocusAngles[1]) / 2) * RIBBON_PX_PER_RAD);
		ph6.setWind(scrollRadPerSec);
		ph6.setDvd3Mix(THREE.MathUtils.smoothstep(currentScrollAngle, dvd3Span.start, dvd3RecolorEnd));
		if (ph6.update(dt)) needsRender = true;
		const animateDvd3 = dvd3Visible && !reducedMotion;
		if (animateDvd3) {
			const { uDrift, uCycle, uScrollProgress } = dvd3.material.uniforms;
			// The chevron depth follows the visible position and holds when scrolling stops.
			uScrollProgress.value = THREE.MathUtils.smoothstep(currentScrollAngle, dvd3Span.start, dvd3Span.end);
			// Six single-arrow shifts realign the gradient and three colors.
			uDrift.value = (uDrift.value + elapsedSeconds * (2.40625 / 15)) % 9;
			uCycle.value = (uCycle.value + elapsedSeconds / 4.5) % 6;
			needsRender = true;
		}
		ph7.setOnScreen(ph5OnScreen);
		if (ph7.update(dt)) needsRender = true;
		if (wordmarkWave.update(now, waveVisible)) needsRender = true;
		if (curvedBackground.update(dt)) needsRender = true;
		syncWordmarkClip();

		const scrollActive = scrolledThisFrame && now - lastWheelTime < 150;
		if (scrolledThisFrame || scrollActive !== arrowsScrollActive) {
			stripeDivider.setScrollAngle(currentScrollAngle, camera, scrollActive);
			arrowsScrollActive = scrollActive;
			needsRender = true;
		}
		if (pendingHover && !stripeDivider.isHeld && !ph6.isBlockHeld) {
			const hoverArgs = [pendingHover.x, pendingHover.y, canvas, camera, occluders] as const;
			if (spiralGapOpen || spiralStretch > 1e-3) {
				const footerHovered = ph4Footer?.hitTest(...hoverArgs) === true;
				ph4Footer?.setHover(footerHovered);
				updateCursorPill(null, pendingHover.x, pendingHover.y);
				canvas.style.cursor = footerHovered ? 'pointer' : '';
				pendingHover = null;
			} else {
			const stickerLabel = socialStickers.handlePointerMove(...hoverArgs);
			const hoveredProject = stickerLabel === null
				? projectPortals.find(({ portal }) => portal.hitTest(...hoverArgs)) ?? null
				: null;
			const projectHovered = hoveredProject !== null;
			const projectLabel = hoveredProject ? `${hoveredProject.label} ↗` : null;
			const cardHover = stickerLabel === null && !projectHovered
				? ph3Cards.handlePointerMove(...hoverArgs)
				: null;
			const dvd2LowerRung = dvd2CenterAngle - currentScrollAngle > Math.PI;
			const dvd2Surface = fixedProjectId === null && !dvd2LowerRung ? dvd2?.hitTest(...hoverArgs) : null;
			if (fixedProjectId !== null || dvd2LowerRung) dvd2?.clearHover();
			ph6.hover(...hoverArgs);
			const footerHovered = fixedProjectId === null && ph4Footer?.hitTest(...hoverArgs) === true;
			wordmarkWave.hover(...hoverArgs);
			ph4Footer?.setHover(footerHovered);
			const overlayHovered = stickerLabel !== null || projectHovered || cardHover !== null ||
				Boolean(dvd2Surface) || footerHovered || flipDots.hitTest(...hoverArgs) !== null || ph3Papers.hitTest(...hoverArgs);
			// DVD1's stripes and PH6's striped block can both be grabbed.
			const blockHovered = ph6.blockHovered(...hoverArgs);
			const stripesHovered =
				!overlayHovered && (stripeDivider.handleHover(...hoverArgs) || blockHovered);
			const ribbonHovered =
				!overlayHovered && !stripesHovered && htmlRibbon
					? htmlRibbon.handlePointerMove(...hoverArgs)
					: false;
			if (overlayHovered || stripesHovered) {
				htmlRibbon?.handlePointerLeave();
			}
			// The corner's about-card trigger only takes coil space the coil has no use for.
			wordmarkAbout?.coilHover(pendingHover.x, pendingHover.y, overlayHovered || stripesHovered || ribbonHovered);
			const paperHoverLabel = ph3Papers.hover(...hoverArgs);
			const paperLabel = stickerLabel === null && !projectHovered && cardHover === null
				? paperHoverLabel
				: null;
			const footerLabel = footerHovered && moreProjectsLink?.dataset.label
				? `${moreProjectsLink.dataset.label} ↗`
				: null;
			updateCursorPill(
				performance.now() < copiedUntil
					? 'Copied ✓'
					: (stickerLabel ?? projectLabel ?? footerLabel ?? paperLabel),
				pendingHover.x,
				pendingHover.y,
			);
			ph4Portal.setHover(dvd2Surface === 'tile' && dvd2 ? dvd2.hoveredTileBounds(canvas, camera) : null, dvd2?.hoveredMedia, dvd2?.hoveredTileKey);
			if (!fixedProjectId) {
				updateCardPopover(
					cardHover,
					stickerLabel !== null || stripesHovered,
				);
			}
			canvas.style.cursor = stripesHovered
				? 'grab'
				: (overlayHovered && dvd2Surface !== 'tile' && dvd2Surface !== 'static') || ribbonHovered
					? 'pointer'
					: '';
			pendingHover = null;
			}
		}
		ph4Popover.update(coilAway() ? null : ph4Portal.openWindow(), lastPointerPos);
		if (popoverGliding && popoverVisible && cardPopoverEl) {
			const dx = popoverTargetX - popoverCurrentX;
			const dy = popoverTargetY - popoverCurrentY;
			if (Math.hypot(dx, dy) <= 0.4) {
				popoverCurrentX = popoverTargetX;
				popoverCurrentY = popoverTargetY;
				popoverGliding = false;
			} else {
				const blend = 1 - Math.exp(-16 * dt);
				popoverCurrentX += dx * blend;
				popoverCurrentY += dy * blend;
			}
			cardPopoverEl.style.transform = `translate3d(${popoverCurrentX}px, ${popoverCurrentY}px, 0)`;
		}
		const marqueeActive = arrowsVisible || (headlineVisible && headlineDotMatrix.showsArrows);
		if (headlineDotMatrix.update(now)) needsRender = true;
		if (scrollHint.update(now, waveVisible)) needsRender = true;
		if (marqueeClock.update(now, marqueeActive)) {
			headlineDotMatrix.syncMarquee(marqueeClock);
			ph2Arrows.syncMarquee(marqueeClock);
			needsRender = true;
		}
		if (workHeader.update(now, workVisible)) needsRender = true;
		ph3Papers.setScrollSpeed((currentScrollAngle - lastPapersScrollAngle) / dt);
		lastPapersScrollAngle = currentScrollAngle;
		if (ph3Papers.update(now, workVisible)) needsRender = true;
		if (projectsHeader.update(now, projectsVisible)) needsRender = true;
		if (aboutHeader.update(now, aboutVisible)) needsRender = true;
		if (ph4Footer?.update(now, footerVisible)) needsRender = true;
		if (stripeDivider.update(now, stripesVisible)) needsRender = true;
		if (pj1Horizons.update(now)) needsRender = true;
		// Slide the hand up from below the screen as we approach About, and scrub its snap to the end of scroll.
		const slideRaw = THREE.MathUtils.clamp(
			(currentScrollAngle - handSlideStartAngle) / Math.max(0.001, handSlideEndAngle - handSlideStartAngle),
			0,
			1,
		);
		const handShown = slideRaw > 0.001;
		if (handMesh.visible !== handShown) {
			handMesh.visible = handShown;
			needsRender = true;
		}
		if (handShown) {
			// Linear-start ease-out so the fingertips visibly rise above the bottom edge the instant DVD2 is reached.
			const slideEase = 1 - Math.pow(1 - slideRaw, 1.8);
			// Compute the exact world-space Y of the bottom of the screen at the coil's center plane (x=0, z=0)
			// so the forearm stays flush with the bottom edge of the viewport at all scroll positions & window sizes.
			const camDist = camera.position.distanceTo(controls.target);
			const halfFrustumH = camDist * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
			const screenBottomY = controls.target.y - halfFrustumH;
			// Account for the ~12% transparent headroom above frame 0's fingertips so hiddenY starts right at the bottom edge.
			const hiddenY = screenBottomY - HAND_HEIGHT * 0.378;
			const connectedY = screenBottomY + HAND_HEIGHT * 0.44;
			// Snap vertical slide to whole LED dot-grid rows so the physical dot lattice never drifts.
			const dotPitchY = HAND_HEIGHT / HAND_GRID_ROWS;
			const rawSlideOffset = THREE.MathUtils.lerp(hiddenY - connectedY, 0, slideEase);
			const nextY = connectedY + Math.round(rawSlideOffset / dotPitchY) * dotPitchY;
			if (Math.abs(handMesh.position.y - nextY) > 1e-4) {
				handMesh.position.y = nextY;
				needsRender = true;
			}
			// Scroll-driven up to the frame before the snap; once the snap triggers, auto-play the settle and drop (34 -> 60)
			// and hold the last one. Scrolling back above the trigger returns to the scrubbed pre-snap frames.
			const exactHandFrame = handFrameAtAngle(currentScrollAngle);
			// The snap fires where the old rounded frame reached the snap frame (halfway from 33 to 34).
			setSnapDarkMode(exactHandFrame >= HAND_SNAP_TRIGGER_FRAME - 0.5, now);

			// Fractional frame: blended between neighbours in the shader. Pre-snap it never blends into the
			// snapped pose (frame 34), which would ghost two very different hands on top of each other.
			let nextHandFrame = THREE.MathUtils.clamp(exactHandFrame, 0, HAND_SNAP_TRIGGER_FRAME - 1);
			if (handSnapped) {
				nextHandFrame = HAND_FRAMES - 1;
				if (snapOutroStartMs !== null) {
					const elapsed = now - snapOutroStartMs;
					if (elapsed < SNAP_FOLLOW_MS) {
						nextHandFrame =
							HAND_SNAP_TRIGGER_FRAME +
							(elapsed / SNAP_FOLLOW_MS) * (HAND_SETTLE_END_FRAME - HAND_SNAP_TRIGGER_FRAME);
						needsRender = true;
					} else if (elapsed < SNAP_FOLLOW_MS + SNAP_DROP_MS) {
						nextHandFrame =
							HAND_SETTLE_END_FRAME +
							Math.floor(((elapsed - SNAP_FOLLOW_MS) / SNAP_DROP_MS) * (HAND_FRAMES - 1 - HAND_SETTLE_END_FRAME));
						needsRender = true;
					} else {
						snapOutroActive = false;
					}
				}
			}

			if (Math.abs(nextHandFrame - lastHandFrame) > 1e-3) {
				lastHandFrame = nextHandFrame;
				const frameA = Math.floor(nextHandFrame);
				handMat.uniforms.uFrameA.value = frameA;
				handMat.uniforms.uFrameB.value = Math.min(frameA + 1, HAND_FRAMES - 1);
				handMat.uniforms.uFrameMix.value = nextHandFrame - frameA;
				needsRender = true;
			}
		} else if (handSnapped) {
			setSnapDarkMode(false, now);
		}
		sectionNav.setFooter(handSnapped);
		// The ending line comes in during the drop, as soon as the hand has fallen clear below it (straight away with
		// reduced motion), and fades as soon as the snap is undone. Once in, it stays: the hand only falls further.
		const endingWanted =
			handSnapped &&
			(endingWasWanted ||
				snapOutroStartMs === null ||
				now - snapOutroStartMs >= SNAP_FOLLOW_MS + SNAP_DROP_MS ||
				handClearOfEndingLabel());
		if (endingWanted && !endingWasWanted) placeEndingLabel();
		endingWasWanted = endingWanted;
		endingAnim.setShown(endingWanted);
		if (endingAnim.step(marqueeClock.reducedMotion ? 10 : dt)) needsRender = true;

		const showContact = endingLabel.columns > 0 && endingAnim.entranceComplete;
		if (endingContact.inert === showContact) {
			endingContact.inert = !showContact;
			endingContact.dataset.visible = String(showContact);
			if (!showContact && endingIconHovered) onEndingIconLeave();
		}

		// Advance the snap's pixel-mask blob. Progress is its radius, as a fraction of the full one. Either way it
		// eases out: the blob bursts from the snap, and on the way back starts shrinking at once rather than
		// lingering at full size. The way back is shorter, and shorter still from a half-grown blob.
		if (snapWaveActive && snapWaveStartMs !== null) {
			const durationMs =
				snapWaveTarget > snapWaveFrom
					? SNAP_WAVE_MS
					: Math.max(1, SNAP_UNWAVE_MS * Math.abs(snapWaveFrom - snapWaveTarget));
			const rawT = THREE.MathUtils.clamp((now - snapWaveStartMs) / durationMs, 0, 1);
			const easeT = 1 - Math.pow(1 - rawT, 3);
			snapWaveProgress = THREE.MathUtils.lerp(snapWaveFrom, snapWaveTarget, easeT);
			snapWaveDriftS += dt;
			if (rawT >= 1) {
				snapWaveProgress = snapWaveTarget;
				snapWaveActive = false;
				snapWaveStartMs = null;
			}
			needsRender = true;
		}

		if (needsRender) {
			needsRender = false;
			if (handMesh.visible) {
				handMesh.rotation.y = Math.atan2(camera.position.x, camera.position.z);
			}
			// The wave lies in the hand's plane, on its dot lattice, spreading from the snapping fingertips.
			const waveVisible = snapWaveProgress > 0.001;
			if (snapWaveMesh.visible !== waveVisible) {
				document.body.toggleAttribute('data-footer-wave', waveVisible);
			}
			snapWaveMesh.visible = waveVisible;
			if (waveVisible) {
				handMesh.updateMatrixWorld();
				snapWaveMesh.position.copy(handMesh.position);
				snapWaveMesh.quaternion.copy(handMesh.quaternion);
				snapPlaneNormal.set(0, 0, 1).applyQuaternion(handMesh.quaternion);
				snapPlane.setFromNormalAndCoplanarPoint(snapPlaneNormal, handMesh.position);
				let farthestCorner = 0;
				for (const [cx, cy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
					snapRay.setFromCamera(snapCornerNdc.set(cx, cy), camera);
					if (!snapRay.ray.intersectPlane(snapPlane, snapCornerHit)) continue;
					handMesh.worldToLocal(snapCornerHit);
					farthestCorner = Math.max(
						farthestCorner,
						Math.hypot(snapCornerHit.x - SNAP_ORIGIN_LOCAL.x, snapCornerHit.y - SNAP_ORIGIN_LOCAL.y),
					);
				}
				// Full size is reached once even the blob's most inward-wobbling edge, dithered band included, is past
				// the farthest corner.
				const feather = SNAP_BLOB_FEATHER_CELLS * HAND_DOT_PITCH.y;
				const endRadius = (farthestCorner + feather) / (1 - SNAP_BLOB_WOBBLE * 0.5);
				handMat.uniforms.uWaveRadius.value = Math.max(1e-3, snapWaveProgress * endRadius);
				handMat.uniforms.uWaveFeather.value = feather;
				handMat.uniforms.uWaveScale.value = Math.max(farthestCorner, 1e-3);
				handMat.uniforms.uWaveTime.value = snapWaveDriftS;
				handMat.depthTest = false;
				document.body.style.backgroundColor = snapWaveProgress >= 0.999 ? '#000000' : '';
			} else {
				handMat.uniforms.uWaveRadius.value = -1;
				handMat.depthTest = true;
				document.body.style.backgroundColor = '';
			}
			updateSilhouetteEdges();
			curvedBackground.syncCamera(
				camera,
				controls.target,
				currentScrollAngle / Math.max(0.001, spiralEndAngle),
				dotClearAtAngle(currentScrollAngle),
				wordmarkWave.activePaletteIndex,
			);
			if (frontCanvas && frontCtx && (spiralGapOpen || spiralStretch > 1e-3)) {
				// Render only the near/front half of the coil (closer than the cylinder axis) onto the overlay canvas
				// so the All Projects cards scroll inside the spiral: in front of the back half, behind the front half.
				if (frontCanvas.width !== canvas.width || frontCanvas.height !== canvas.height) {
					frontCanvas.width = canvas.width;
					frontCanvas.height = canvas.height;
				}
				if (frontCanvas.style.display !== 'block') frontCanvas.style.display = 'block';
				const savedFar = camera.far;
				const savedBg = scene.background;
				const savedCurvedBgVisible = curvedBackground.mesh.visible;
				camera.far = Math.max(camera.near + 0.5, camera.position.distanceTo(controls.target) - 0.5);
				camera.updateProjectionMatrix();
				scene.background = null;
				curvedBackground.mesh.visible = false;
				renderer.setClearColor(0x000000, 0);
				renderer.render(scene, camera);
				frontCtx.clearRect(0, 0, frontCanvas.width, frontCanvas.height);
				frontCtx.drawImage(canvas, 0, 0);
				camera.far = savedFar;
				camera.updateProjectionMatrix();
				scene.background = savedBg;
				curvedBackground.mesh.visible = savedCurvedBgVisible;
				renderer.setClearColor(0xffffff, 1);
			} else if (frontCanvas && frontCanvas.style.display !== 'none') {
				frontCanvas.style.display = 'none';
			}
			renderer.render(scene, camera);
		}
		if (
			controls.autoRotate ||
			screwTween !== null ||
			spiralGapTween !== null ||
			(spiralGapOpen && projectsShelfLenis !== null && (projectsShelfLenis.isScrolling || Math.abs(projectsShelfLenis.velocity) > 0.01)) ||
			arrowsScrollActive ||
			Math.abs(targetScrollAngle - currentScrollAngle) > 1e-6 ||
			popoverGliding ||
			ph6.isAnimating ||
			ph7.isAnimating ||
			animateDvd3 ||
			wordmarkWave.needsAnimation(waveVisible) ||
			headlineDotMatrix.isAnimating ||
			scrollHint.needsAnimation(waveVisible) ||
			(!marqueeClock.reducedMotion && marqueeActive) ||
			snapWaveActive ||
			snapOutroActive ||
			endingAnim.isAnimating ||
			workHeader.needsAnimation(workVisible) ||
			ph3Papers.needsAnimation(workVisible) ||
			projectsHeader.needsAnimation(projectsVisible) ||
			aboutHeader.needsAnimation(aboutVisible) ||
			ph4Footer?.needsAnimation(footerVisible) ||
			stripeDivider.needsAnimation(stripesVisible) ||
			animateDvd2Button ||
			flipDots.isAnimating ||
			pj1Horizons.needsAnimation() ||
			curvedBackground.isAnimating
		) {
			scheduleFrame();
		} else {
			lastFrameTime = null;
		}
	}
	scheduleFrame();

	return () => {
		disposed = true;
		if (rafId !== null) cancelAnimationFrame(rafId);
		document.removeEventListener('visibilitychange', onVisibilityChange);
		window.removeEventListener('wheel', onWheel);
		window.removeEventListener('keydown', onProjectsKey);
		window.removeEventListener('resize', onResize);
		canvas.removeEventListener('pointerdown', onPointerDown);
		canvas.removeEventListener('pointermove', onPointerMove);
		canvas.removeEventListener('pointerup', onPointerUp);
		canvas.removeEventListener('pointercancel', onPointerCancel);
		canvas.removeEventListener('pointerleave', onPointerLeave);
		updateCursorPill(null, 0, 0);
		updateCardPopover(null, true);
		updateFixedProjectPopover(null);
		wordmarkAbout?.dispose();
		siteWordmarkEl?.removeEventListener('click', onWordmarkClick);
		wordmarkSweepTimers.forEach((t) => window.clearTimeout(t));
		if (siteWordmarkEl) {
			siteWordmarkEl.dataset.visible = 'false';
			siteWordmarkEl.setAttribute('aria-hidden', 'true');
			siteWordmarkEl.tabIndex = -1;
		}
		endingContact.inert = true;
		for (const icon of endingIcons) {
			icon.removeEventListener('pointerenter', onEndingIconMove);
			icon.removeEventListener('pointermove', onEndingIconMove);
			icon.removeEventListener('pointerleave', onEndingIconLeave);
		}
		endingLabel.dispose();
		delete endingContact.dataset.visible;
		if (sectionNavEl) sectionNavEl.dataset.visible = 'false';
		resizeObserver.disconnect();
		sectionNav.dispose();
		controls.dispose();
		ghost.geometry.dispose();
		ghostMaterial.dispose();
		ghostEdges.geometry.dispose();
		ghostEdgeMaterial.dispose();
		pencilPaths.dispose();
		outwardMesh.geometry.dispose();
		otherFacesMesh.geometry.dispose();
		htmlRibbon?.dispose();
		wordmarkWave.dispose();
		headlineDotMatrix.dispose();
		scrollHint.dispose();
		ph2Arrows.dispose();
		socialStickers.dispose();
		ph3Cards.dispose();
		ph3Papers.dispose();
		workHeader.dispose();
		projectsHeader.dispose();
		aboutHeader.dispose();
		ph4Footer?.dispose();
		handGeo.dispose();
		handMat.dispose();
		handCutoutTex.dispose();
		snapWaveGeo.dispose();
		snapWaveMat.dispose();
		document.body.removeAttribute('data-footer-wave');
		document.body.style.backgroundColor = '';
		stripeDivider.dispose();
		dvd2?.dispose();
		flipDots.dispose();
		ph5.dispose();
		ph6.dispose();
		ph7.dispose();
		dvd3.geometry.dispose();
		dvd3.material.uniforms.uTip.value.dispose();
		dvd3.material.uniforms.uGap.value.dispose();
		dvd3.material.dispose();
		ph4Portal.dispose();
		ph4Popover.hide();
		for (const { portal } of projectPortals) portal.dispose();
		backsideOverlay.dispose();
		staticEdges.geometry.dispose();
		moreProjectsLink?.removeEventListener('click', onMoreProjectsClick);
		projectsShelfBackEl?.removeEventListener('click', onProjectsShelfBackClick);
		projectsShelfLenis?.destroy();
		if (frontCanvas) frontCanvas.style.display = 'none';
		silGeo.dispose();
		outwardMaterial.dispose();
		otherFacesMaterial.dispose();
		wireframeDepthMaterial.dispose();
		edgeMaterial.dispose();
		curvedBackground.dispose();
		renderer.dispose();
	};
}
