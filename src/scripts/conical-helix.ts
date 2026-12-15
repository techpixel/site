import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import {
	HtmlRibbonRenderer,
	PH2_SECTION_PX,
	PH3_CARDS_WIDTH_PX,
	PH3_SECTION_PX,
	RIBBON_HEIGHT_PX,
	type OutwardSurfaceSampler,
} from './ribbon-content';
import { WordmarkWaveOverlay } from './wordmark-wave';
import { HEADLINE_PANEL_PX, HeadlineDotMatrixOverlay } from './headline-dotmatrix';
import { LED_GRID, TricolorMarqueeClock } from './dot-matrix';
import { ScrollHintOverlay } from './scroll-hint';
import { Ph2ArrowsOverlay } from './ph2-arrows';
import { SocialStickersOverlay } from './social-stickers';
import { Ph3CardsOverlay } from './ph3-cards';
import { Ph3PapersOverlay } from './ph3-papers';
import { FIXED_PROJECT_POPOVERS, PROJECT_FACE_ANGLE, type CardPopoverHover, type FixedProjectId } from './card-popover';
import { SECTION_HEADER_PX, SectionHeaderOverlay } from './work-header';
import { DVD1_WINDOW_PX, StripeDividerOverlay } from './stripe-divider';
import {
	createProjectMaskUniforms,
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
import { PH5_ALBUM_FOCUS_PX, PH5_INTRO_WIDTH_PX, PH5_SECTION_PX, Ph5Overlay } from './ph5';
import { SectionNav } from './section-nav';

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
	outwardGeometry: THREE.BufferGeometry;
	otherFacesGeometry: THREE.BufferGeometry;
	outwardSampler: OutwardSurfaceSampler;
	staticEdgePositions: number[];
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
	const outwardMidPts: THREE.Vector3[] = [];
	const bounds = new THREE.Box3();

	for (let i = 0; i <= segments; i++) {
		const t = i / segments;
		const frame = evalRawCurveAtT(t);

		const aU = frame.U.clone().multiplyScalar(halfA);
		const bV = frame.V.clone().multiplyScalar(halfB);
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
		return { ring, sPx, topOuterIdx, topInnerIdx, botOuterIdx, botInnerIdx, tangent: frame.tangent };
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

	return {
		outwardGeometry,
		otherFacesGeometry,
		outwardSampler,
		staticEdgePositions,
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
		alpha: false,
	});
	renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
	renderer.setSize(initialSize.width, initialSize.height, false);
	renderer.setClearColor(0xffffff, 1);

	const scene = new THREE.Scene();
	scene.background = new THREE.Color(0xffffff);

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

	setCameraSpherical(
		CAMERA_CONFIG.distance,
		CAMERA_CONFIG.elevation,
		CAMERA_CONFIG.perspective,
		CAMERA_CONFIG.offsetY,
		(CAMERA_CONFIG.startRot * Math.PI) / 180,
	);

	const helixGroup = new THREE.Group();
	scene.add(helixGroup);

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

	// Experience cards (Figma 18:837, PH3: Hack Club, Purdue Hackers) after PH2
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

	// 19 thin 3D panels on the black outward face (Figma 22:2299, DVD1A) flipping around center Y
	const stripeDivider = new StripeDividerOverlay(
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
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
	helixGroup.add(ph5.mesh, ph5.group);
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
	const moreProjectsLink = document.querySelector<HTMLAnchorElement>('#more-projects');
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

	const scrollAngleAtRibbonPosition = (positionPx: number) => {
		const arc = positionPx * COIL_CONFIG.faceHeight / RIBBON_HEIGHT_PX;
		const { center } = data.outwardSampler.sampleAtOutwardArc(arc);
		const startAngle = THREE.MathUtils.degToRad(CAMERA_CONFIG.startRot);
		return (Math.atan2(center.x, center.z) - startAngle) * scrollDirSign;
	};
	const firstProjectStartAngle = THREE.MathUtils.euclideanModulo(
		scrollAngleAtRibbonPosition(PJ1_LEFT_PX),
		2 * Math.PI,
	);
	let previousCenterAngle = firstProjectStartAngle;
	const projectPortals = ([
		{ id: 'horizons', portal: pj1Horizons, leftPx: PJ1_LEFT_PX, widthPx: PJ1_WIDTH_PX },
		{ id: 'midnight', portal: pj2Midnight, leftPx: PJ2_LEFT_PX, widthPx: PJ2_WIDTH_PX },
		{ id: 'bloom', portal: pj3Bloom, leftPx: PJ3_LEFT_PX, widthPx: PJ3_WIDTH_PX },
		{ id: 'warp', portal: pj4Warp, leftPx: PJ4_LEFT_PX, widthPx: PJ4_WIDTH_PX },
	] as const).map(({ id, portal, leftPx, widthPx }) => {
		const angle = scrollAngleAtRibbonPosition(leftPx + widthPx * 0.5);
		// Keep the centers in ribbon order even when the azimuth wraps around a full turn.
		const centerAngle = previousCenterAngle + THREE.MathUtils.euclideanModulo(
			angle - previousCenterAngle,
			2 * Math.PI,
		);
		previousCenterAngle = centerAngle;
		return { id, portal, centerAngle };
	});
	const firstProjectAngle = projectPortals[0].centerAngle;
	const lastProjectAngle = projectPortals[projectPortals.length - 1].centerAngle;
	const lastProjectPx = PJ4_LEFT_PX + PJ4_WIDTH_PX * 0.5;
	// Ribbon pixels travelled per radian of scroll: one turn of the coil is 2πr of face length.
	const RIBBON_PX_PER_RAD = COIL_CONFIG.radius * RIBBON_HEIGHT_PX / COIL_CONFIG.faceHeight;
	// The scroll angle of a point of the ribbon past the last project. The azimuth only gives it within a turn; the
	// turn is the one nearest to where the ribbon's length says it is, since a section can lie more than a turn on.
	const angleAfterLastProject = (positionPx: number) => {
		const angle = scrollAngleAtRibbonPosition(positionPx);
		const estimate = lastProjectAngle + (positionPx - lastProjectPx) / RIBBON_PX_PER_RAD;
		return angle + Math.round((estimate - angle) / (2 * Math.PI)) * 2 * Math.PI;
	};
	const dvd2CenterAngle = angleAfterLastProject(PH4_SECTION_PX.left + PH4_SECTION_PX.width / 2);
	const flipDotsCenterAngle = angleAfterLastProject(DVD2_SECTION_PX.left + DVD2_SECTION_PX.width / 2);
	// The blackout runs while DVD2's section scrolls past: from its left edge to its right.
	const flipDotsBlackoutStartAngle = flipDotsCenterAngle - DVD2_SECTION_PX.width / 2 / RIBBON_PX_PER_RAD;
	const ph5CenterAngle = angleAfterLastProject(PH5_SECTION_PX.left + PH5_SECTION_PX.width / 2);
	const ph5CenterPx = PH5_SECTION_PX.left + PH5_SECTION_PX.width / 2;
	// The bars show the album cover while the stretch from their second half to the album panel faces the camera.
	const ph5AlbumFocusAngles = [PH5_ALBUM_FOCUS_PX.from, PH5_ALBUM_FOCUS_PX.to].map((px) => angleAfterLastProject(PH5_SECTION_PX.left + px));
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
	const syncProjectPortals = (): FixedProjectId | null => {
		let active = projectPortals[0];
		const betweenProjects = currentScrollAngle >= firstProjectAngle && currentScrollAngle <= lastProjectAngle;
		const focused = projectPortals.reduce((nearest, project) =>
			Math.abs(project.centerAngle - currentScrollAngle) <=
			Math.abs(nearest.centerAngle - currentScrollAngle) ? project : nearest,
		);
		for (const [index, project] of projectPortals.entries()) {
			const previous = projectPortals[index - 1];
			const next = projectPortals[index + 1];
			let transitionReveal = 0;
			if (betweenProjects) {
				if (currentScrollAngle <= project.centerAngle && previous) {
					transitionReveal = handoffProgress(previous.centerAngle, project.centerAngle);
				} else if (currentScrollAngle >= project.centerAngle && next) {
					transitionReveal = 1 - handoffProgress(project.centerAngle, next.centerAngle);
				}
			} else if (index === 0 && currentScrollAngle < firstProjectAngle) {
				transitionReveal = morphProgress(firstProjectStartAngle);
			}
			project.portal.syncCamera(
				camera,
				renderer,
				transitionReveal,
				// Past either end, a turn on, the nearest window faces the camera again but is not the one in focus.
				project === focused && Math.abs(project.centerAngle - currentScrollAngle) < Math.PI,
			);
			if (
				project.portal.maskUniforms.uMaskReveal.value >
				active.portal.maskUniforms.uMaskReveal.value
			) {
				active = project;
			}
		}
		if (betweenProjects) {
			return focused.id;
		}
		return active.portal.isPortalInView ? active.id : null;
	};
	syncProjectPortals();
	stripeDivider.setScrollAngle(currentScrollAngle, camera);

	const siteWordmarkEl = document.getElementById('site-wordmark');
	const sectionNavEl = document.getElementById('section-nav');
	// Hovering onto the corner wordmark's glyphs (their painted shapes, not the box around the name) lifts each letter in
	// turn, left to right, as if a cursor glided across at a steady speed: each starts by its centre's place along the
	// name (data-sweep-at, 0-1), crossing it in ~1s (83ms a letter on average), and stays lifted for 200ms, so a few
	// overlap. One sweep per visit: once it has played, crossing letters on the way out
	// (or a settling letter sliding back under a still cursor) does nothing until the pointer has left the name's box,
	// padded for the lift. A hover while a sweep is still running is ignored, so one sweep always plays out whole.
	const WORDMARK_SWEEP = { perLetterMs: 83, hoverMs: 200, leavePadPx: 8 } as const;
	const wordmarkSweepTimers: number[] = [];
	let wordmarkSweepEndsAt = 0;
	let wordmarkVisited = false;
	const onWordmarkRearm = (e: PointerEvent) => {
		if (!siteWordmarkEl) return;
		const box = siteWordmarkEl.getBoundingClientRect();
		const pad = WORDMARK_SWEEP.leavePadPx;
		const inside =
			e.clientX >= box.left - pad &&
			e.clientX <= box.right + pad &&
			e.clientY >= box.top - pad &&
			e.clientY <= box.bottom + pad;
		if (inside) return;
		wordmarkVisited = false;
		window.removeEventListener('pointermove', onWordmarkRearm);
	};
	const onWordmarkHover = (e: PointerEvent) => {
		// The click box behind the letters takes pointer events too; only reaching a glyph starts the sweep.
		if (!(e.target instanceof SVGPathElement)) return;
		if (!siteWordmarkEl || wordmarkVisited || performance.now() < wordmarkSweepEndsAt) return;
		wordmarkVisited = true;
		window.addEventListener('pointermove', onWordmarkRearm, { passive: true });
		const letters = [...siteWordmarkEl.querySelectorAll<HTMLElement>('.site-wordmark-letter')];
		const crossMs = (letters.length - 1) * WORDMARK_SWEEP.perLetterMs;
		wordmarkSweepEndsAt = performance.now() + crossMs + WORDMARK_SWEEP.hoverMs;
		wordmarkSweepTimers.length = 0;
		letters.forEach((letter, i) =>
			wordmarkSweepTimers.push(
				window.setTimeout(() => {
					letter.classList.add('is-swept');
					wordmarkSweepTimers.push(
						window.setTimeout(() => letter.classList.remove('is-swept'), WORDMARK_SWEEP.hoverMs),
					);
				}, Number(letter.dataset.sweepAt ?? i / (letters.length - 1)) * crossMs),
			),
		);
	};
	const hoverWordmark = matchMedia('(hover: hover)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches;
	if (hoverWordmark) siteWordmarkEl?.addEventListener('pointerover', onWordmarkHover);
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

	const updateSilhouetteEdges = () => {
		const camPos = camera.position;
		if (camPos.distanceToSquared(lastSilCamPos) < 1e-8 && lastSilHash !== -1) {
			return;
		}
		lastSilCamPos.copy(camPos);

		let segCount = 0;
		let hash = 17;

		for (let f = 0; f < 4; f++) {
			const normals = data.quadNormals[f];
			const centers = data.quadCenters[f];
			const k0 = f;
			const k1 = (f + 1) & 3;

			viewVec.subVectors(camPos, centers[0]);
			let prevFront = viewVec.dot(normals[0]) > 0;

			for (let i = 1; i < data.segments; i++) {
				viewVec.subVectors(camPos, centers[i]);
				const currFront = viewVec.dot(normals[i]) > 0;
				if (currFront !== prevFront) {
					hash = (hash * 31 + (f << 12) + i) | 0;
					if (segCount < MAX_SIL_SEGMENTS) {
						const a = data.segmentRings[i][k0];
						const b = data.segmentRings[i][k1];
						const off = segCount * 6;
						silPositions[off] = a.x;
						silPositions[off + 1] = a.y;
						silPositions[off + 2] = a.z;
						silPositions[off + 3] = b.x;
						silPositions[off + 4] = b.y;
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

	const onResize = () => {
		const { width, height } = getViewportSize();
		camera.aspect = width / height;
		camera.updateProjectionMatrix();
		renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
		renderer.setSize(width, height, false);
		edgeMaterial.resolution.set(width, height);
		setCameraSpherical(
			CAMERA_CONFIG.distance,
			CAMERA_CONFIG.elevation,
			CAMERA_CONFIG.perspective,
			CAMERA_CONFIG.offsetY,
		);
		camera.updateMatrixWorld();
		syncProjectPortals();
		stripeDivider.setScrollAngle(currentScrollAngle, camera, arrowsScrollActive);
		requestRender();
	};
	window.addEventListener('resize', onResize);
	const resizeObserver = new ResizeObserver(onResize);
	resizeObserver.observe(canvas);

	const Y_AXIS = new THREE.Vector3(0, 1, 0);
	const scrollOffset = new THREE.Vector3();
	// Scroll until the end of the ribbon faces the camera, at least the coil's turns.
	const maxScrollAngle = Math.max(Math.max(0, COIL_CONFIG.turns - 1) * Math.PI * 2, ribbonEndAngle);
	const pitchPerRad =
		COIL_CONFIG.height / (Math.PI * 2 * Math.max(0.5, COIL_CONFIG.turns));


	const scrollToAngle = (angle: number) => {
		targetScrollAngle = THREE.MathUtils.clamp(angle, 0, maxScrollAngle);
		lastWheelTime = performance.now();
		scrollHint.acknowledgeScroll(lastWheelTime);
		scheduleFrame();
	};
	// A span of the ribbon, in pixels from its start, as the scroll angles over which it faces the camera.
	const ribbonSpan = (leftPx: number, widthPx: number) => ({
		start: angleAfterLastProject(leftPx),
		end: angleAfterLastProject(leftPx + widthPx),
	});
	const ph3Card = (id: string, leftInPh3: number) => ({
		id,
		angle: angleAfterLastProject(PH3_SECTION_PX.left + leftInPh3 + PH3_CARD_WIDTH_PX / 2),
		...ribbonSpan(PH3_SECTION_PX.left + leftInPh3, PH3_CARD_WIDTH_PX),
	});
	const projectSpans = { horizons: [PJ1_LEFT_PX, PJ1_WIDTH_PX], midnight: [PJ2_LEFT_PX, PJ2_WIDTH_PX], bloom: [PJ3_LEFT_PX, PJ3_WIDTH_PX], warp: [PJ4_LEFT_PX, PJ4_WIDTH_PX] } as const;
	const sectionNav = new SectionNav(
		sectionNavEl,
		[
			// Home is the banner (PH1) alone: PH2's social links are the divider between Home and Work.
			{ id: 'home', angle: 0, ...ribbonSpan(0, PH2_SECTION_PX.left), items: [] },
			{
				id: 'work',
				angle: angleAfterLastProject(PH3_SECTION_PX.left + PH3_CARDS_WIDTH_PX / 2),
				...ribbonSpan(PH3_SECTION_PX.left, PH3_SECTION_PX.right - PH3_SECTION_PX.left),
				items: [ph3Card('hackclub', 8), ph3Card('purduehackers', 684)],
			},
			{
				id: 'projects',
				angle: firstProjectAngle,
				...ribbonSpan(PJ1_LEFT_PX, PH4_SECTION_PX.left + PH4_SECTION_PX.width - PJ1_LEFT_PX),
				items: [
					...projectPortals.map(({ id, centerAngle }) => ({ id, angle: centerAngle, ...ribbonSpan(...projectSpans[id]) })),
					// PH4 is the "View more projects" strip, so the More Projects link lights while it faces the camera.
					{ id: 'more', ...ribbonSpan(PH4_SECTION_PX.left, PH4_SECTION_PX.width) },
				],
			},
			{
				id: 'about',
				// Land on PH5's intro (photo and bio), not the middle of the long strip.
				angle: angleAfterLastProject(PH5_SECTION_PX.left + PH5_INTRO_FOCUS_PX),
				...ribbonSpan(PH5_SECTION_PX.left, PH5_SECTION_PX.width),
				items: [],
			},
		],
		scrollToAngle,
		maxScrollAngle,
	);
	sectionNav.update(currentScrollAngle);
	// The corner wordmark is a link home: a plain click scrolls the coil back to the banner like the nav's Home; a
	// modified click (new tab, etc.) follows the href.
	const onWordmarkClick = (e: MouseEvent) => {
		if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
		e.preventDefault();
		sectionNav.go('home');
	};
	siteWordmarkEl?.addEventListener('click', onWordmarkClick);

	const onWheel = (e: WheelEvent) => {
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
		}
		targetScrollAngle = nextAngle;
		scheduleFrame();
	};
	window.addEventListener('wheel', onWheel, { passive: false });

	const occluders: THREE.Object3D[] = [outwardMesh, otherFacesMesh];

	let pointerDownPos: { x: number; y: number } | null = null;
	let lastPointerPos: { x: number; y: number } | null = null;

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
	const projectBillboard = projectPopoverMedia?.querySelector<HTMLElement>('.project-popover-billboard');
	const projectStills = projectPopoverMedia?.querySelectorAll<HTMLImageElement>('.project-popover-still');
	const projectPopoverIds = Object.keys(FIXED_PROJECT_POPOVERS);
	const reducedMotion =
		typeof matchMedia === 'function' &&
		matchMedia('(prefers-reduced-motion: reduce)').matches;
	let fixedProjectId: FixedProjectId | null = null;
	let projectFlip = 0;
	let activePopoverId: CardPopoverHover['id'] | null = null;
	let popoverVisible = false;
	let popoverHideTimer: number | null = null;
	let popoverCurrentX = 0;
	let popoverCurrentY = 0;
	let popoverTargetX = 0;
	let popoverTargetY = 0;
	let popoverGliding = false;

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
			const pad = 8;
			const pillW = cursorBadgeEl.offsetWidth || 106;
			const pillH = cursorBadgeEl.offsetHeight || 36;
			const x = Math.min(clientX + 14, Math.max(pad, window.innerWidth - pillW - pad));
			const y = Math.min(clientY + 16, Math.max(pad, window.innerHeight - pillH - pad));
			cursorPillEl.style.transform = `translate3d(${x}px, ${y}px, 0)`;
			cursorPillEl.dataset.visible = 'true';
		} else if (activeCursorLabel !== null) {
			activeCursorLabel = null;
			cursorPillEl.dataset.visible = 'false';
		}
	};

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

	const updateFixedProjectPopover = (projectId: FixedProjectId | null) => {
		if (projectId === fixedProjectId || !projectPopoverEl || !projectPopoverPanels) return;
		if (projectId) {
			if (!fixedProjectId) updateCardPopover(null, true);
			if (projectBillboard && projectPopoverMedia && projectStills) {
				const flip = ++projectFlip;
				const nextFace = projectPopoverIds.indexOf(projectId);
				if (fixedProjectId) {
					const previousFace = projectPopoverIds.indexOf(fixedProjectId);
					projectBillboard.dataset.direction = nextFace > previousFace ? 'forward' : 'backward';
				} else {
					delete projectBillboard.dataset.direction;
				}
				projectBillboard.style.setProperty('--prism-rotation', `${nextFace * -PROJECT_FACE_ANGLE}deg`);
				for (const still of projectStills) still.hidden = still.dataset.card !== projectId;
				const animations = projectBillboard.getAnimations({ subtree: true });
				projectPopoverMedia.toggleAttribute('data-flipping', animations.length > 0);
				if (animations.length > 0) {
					void Promise.allSettled(animations.map((animation) => animation.finished)).then(() => {
						if (projectFlip === flip) projectPopoverMedia.removeAttribute('data-flipping');
					});
				}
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
		if (ph5.handlePointerDown(e, canvas, camera, occluders)) {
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
		if (ph5.handlePointerDrag(e)) {
			canvas.style.cursor = 'grabbing';
			return;
		}
		if (e.buttons === 0) {
			lastPointerPos = { x: e.clientX, y: e.clientY };
			pendingHover = lastPointerPos;
			if (activeCursorLabel !== null) {
				updateCursorPill(activeCursorLabel, e.clientX, e.clientY);
			}
			scheduleFrame();
		}
	};

	const onPointerUp = (e: PointerEvent) => {
		if (flipDots.handlePointerRelease(e.pointerId, canvas)) return;
		if (ph5.handlePointerRelease(e.pointerId, canvas)) {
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
			if (e.button === 0 && ph4Footer?.hitTest(...clickArgs)) {
				ph4Footer.open();
				return;
			}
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
		ph5.handlePointerRelease(e.pointerId, canvas);
		pointerDownPos = null;
		canvas.style.cursor = '';
	};

	const onPointerLeave = () => {
		if (stripeDivider.isHeld || ph5.isBlockHeld) return;
		pendingHover = null;
		lastPointerPos = null;
		ph5.clearHover();
		needsRender = true;
		ph3Papers.clearHover();
		updateCursorPill(null, 0, 0);
		updateCardPopover(null, true);
		ph4Portal.setHover(null);
		wordmarkWave.clearHover();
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
	function animate(now: number) {
		rafId = null;
		const dt = lastFrameTime === null
			? 1 / 60
			: Math.min((now - lastFrameTime) / 1000, 0.05);
		lastFrameTime = now;
		const diff = targetScrollAngle - currentScrollAngle;
		let scrolledThisFrame = false;
		let scrollRadPerSec = 0;
		if (Math.abs(diff) > 1e-6) {
			scrolledThisFrame = true;
			const step = Math.abs(diff) > 1e-4 ? diff * (1 - Math.pow(0.88, dt * 60)) : diff;
			currentScrollAngle += step;
			scrollRadPerSec = step / dt;
			sectionNav.update(currentScrollAngle);
			const ramp = (start: number, end: number) => THREE.MathUtils.smoothstep(currentScrollAngle, start, end);
			wordmarkWave.setScrollAngle(currentScrollAngle);
			headlineDotMatrix.setScrollAngle(currentScrollAngle);
			ph2Arrows.setJoinProgress(headlineDotMatrix.joinProgress);
			if (headlineDotMatrix.showsArrows) {
				headlineDotMatrix.syncMarquee(marqueeClock);
			}
			ph3Cards.setMorphs(ramp(1.56, 2.52), ramp(2.14, 3.1));
			const dyScroll = -step * pitchPerRad;

			scrollOffset.subVectors(camera.position, controls.target);
			scrollOffset.applyAxisAngle(Y_AXIS, step * scrollDirSign);
			controls.target.y += dyScroll;
			camera.position.copy(controls.target).add(scrollOffset);
			camera.lookAt(controls.target);
			if (lastPointerPos) {
				pendingHover = lastPointerPos;
			}
			needsRender = true;
		}

		if (controls.autoRotate) {
			controls.update(dt);
			needsRender = true;
		}


		if (needsRender) {
			camera.updateMatrixWorld();
			updateFixedProjectPopover(syncProjectPortals());
			projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
			frustum.setFromProjectionMatrix(projScreenMatrix);
			waveVisible = frustum.intersectsObject(wordmarkWave.mesh);
			headlineVisible = frustum.intersectsObject(headlineDotMatrix.mesh);
			arrowsVisible = frustum.intersectsObject(ph2Arrows.mesh);
			workVisible = frustum.intersectsObject(workHeader.mesh);
			projectsVisible = frustum.intersectsObject(projectsHeader.mesh);
			aboutVisible = frustum.intersectsObject(aboutHeader.mesh);
			footerVisible = ph4Footer !== null && frustum.intersectsObject(ph4Footer.mesh);
			stripesVisible = stripeDivider.isInFrustum(frustum);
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
			ph5OnScreen = frustum.intersectsObject(ph5.mesh)
				&& Math.abs(currentScrollAngle - ph5CenterAngle) < Math.PI / 2 + PH5_SECTION_PX.width / 2 / RIBBON_PX_PER_RAD;
		}
		// A sliding column the pointer is over finishes its slide once the portal covers it, so the jump stays hidden.
		const jumpKey = dvd2?.pendingJumpKey;
		if (jumpKey && ph4Portal.revealFor(jumpKey) >= 0.98) dvd2?.completeJump();
		if (dvd2) edgeMaterial.uniforms.uPh4AxisDepth.value = dvd2.axisDepth(camera);
		if (ph4Portal.update(dt, (key) => dvd2?.tileBounds(key, canvas, camera) ?? null, (key) => dvd2?.tileIsSliding(key) ?? false)) needsRender = true;
		ph4Popover.update(ph4Portal.openWindow());
		const animateDvd2Button = dvd2Visible && !reducedMotion;
		if (animateDvd2Button && dvd2?.update(dt)) needsRender = true;
		flipDots.setLooping(flipDotsVisible);
		flipDots.setBlackout((currentScrollAngle - flipDotsBlackoutStartAngle) * RIBBON_PX_PER_RAD / DVD2_SECTION_PX.width);
		if (flipDots.update()) needsRender = true;
		ph5.setOnScreen(ph5OnScreen);
		ph5.setAlbumFocus(currentScrollAngle >= ph5AlbumFocusAngles[0] && currentScrollAngle <= ph5AlbumFocusAngles[1]);
		ph5.setScroll((currentScrollAngle - ph5CenterAngle) * RIBBON_PX_PER_RAD);
		ph5.setAlbumScroll((currentScrollAngle - (ph5AlbumFocusAngles[0] + ph5AlbumFocusAngles[1]) / 2) * RIBBON_PX_PER_RAD);
		ph5.setWind(scrollRadPerSec);
		if (ph5.update(dt)) needsRender = true;
		if (wordmarkWave.update(now, waveVisible)) needsRender = true;
		syncWordmarkClip();

		const scrollActive = scrolledThisFrame && now - lastWheelTime < 150;
		if (scrolledThisFrame || scrollActive !== arrowsScrollActive) {
			stripeDivider.setScrollAngle(currentScrollAngle, camera, scrollActive);
			arrowsScrollActive = scrollActive;
			needsRender = true;
		}
		if (pendingHover && !stripeDivider.isHeld && !ph5.isBlockHeld) {
			const hoverArgs = [pendingHover.x, pendingHover.y, canvas, camera, occluders] as const;
			const stickerLabel = socialStickers.handlePointerMove(...hoverArgs);
			const projectHovered = stickerLabel === null &&
				projectPortals.some(({ portal }) => portal.hitTest(...hoverArgs));
			const cardHover = stickerLabel === null && !projectHovered
				? ph3Cards.handlePointerMove(...hoverArgs)
				: null;
			const dvd2Surface = dvd2?.hitTest(...hoverArgs);
			ph5.hover(...hoverArgs);
			const footerHovered = ph4Footer?.hitTest(...hoverArgs) === true;
			wordmarkWave.hover(...hoverArgs);
			ph4Footer?.setHover(footerHovered);
			const overlayHovered = stickerLabel !== null || projectHovered || cardHover !== null ||
				Boolean(dvd2Surface) || footerHovered || flipDots.hitTest(...hoverArgs) !== null || ph3Papers.hitTest(...hoverArgs);
			// DVD1's stripes and PH6's striped block can both be grabbed.
			const blockHovered = ph5.blockHovered(...hoverArgs);
			const stripesHovered =
				!overlayHovered && (stripeDivider.handleHover(...hoverArgs) || blockHovered);
			const ribbonHovered =
				!overlayHovered && !stripesHovered && htmlRibbon
					? htmlRibbon.handlePointerMove(...hoverArgs)
					: false;
			if (overlayHovered || stripesHovered) {
				htmlRibbon?.handlePointerLeave();
			}
			const paperHoverLabel = ph3Papers.hover(...hoverArgs);
			const paperLabel = stickerLabel === null && !projectHovered && cardHover === null
				? paperHoverLabel
				: null;
			updateCursorPill(
				performance.now() < copiedUntil ? 'Copied ✓' : (stickerLabel ?? paperLabel),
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

		if (needsRender) {
			needsRender = false;
			updateSilhouetteEdges();
			renderer.render(scene, camera);
		}
		if (
			controls.autoRotate ||
			arrowsScrollActive ||
			Math.abs(targetScrollAngle - currentScrollAngle) > 1e-6 ||
			popoverGliding ||
			ph5.isAnimating ||
			wordmarkWave.needsAnimation(waveVisible) ||
			headlineDotMatrix.isAnimating ||
			scrollHint.needsAnimation(waveVisible) ||
			(!marqueeClock.reducedMotion && marqueeActive) ||
			workHeader.needsAnimation(workVisible) ||
			ph3Papers.needsAnimation(workVisible) ||
			projectsHeader.needsAnimation(projectsVisible) ||
			aboutHeader.needsAnimation(aboutVisible) ||
			ph4Footer?.needsAnimation(footerVisible) ||
			stripeDivider.needsAnimation(stripesVisible) ||
			animateDvd2Button ||
			flipDots.isAnimating ||
			pj1Horizons.needsAnimation()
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
		window.removeEventListener('resize', onResize);
		canvas.removeEventListener('pointerdown', onPointerDown);
		canvas.removeEventListener('pointermove', onPointerMove);
		canvas.removeEventListener('pointerup', onPointerUp);
		canvas.removeEventListener('pointercancel', onPointerCancel);
		canvas.removeEventListener('pointerleave', onPointerLeave);
		updateCursorPill(null, 0, 0);
		updateCardPopover(null, true);
		updateFixedProjectPopover(null);
		siteWordmarkEl?.removeEventListener('pointerover', onWordmarkHover);
		window.removeEventListener('pointermove', onWordmarkRearm);
		siteWordmarkEl?.removeEventListener('click', onWordmarkClick);
		wordmarkSweepTimers.forEach((t) => window.clearTimeout(t));
		if (siteWordmarkEl) {
			siteWordmarkEl.dataset.visible = 'false';
			siteWordmarkEl.setAttribute('aria-hidden', 'true');
			siteWordmarkEl.tabIndex = -1;
		}
		if (sectionNavEl) sectionNavEl.dataset.visible = 'false';
		resizeObserver.disconnect();
		sectionNav.dispose();
		controls.dispose();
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
		stripeDivider.dispose();
		dvd2?.dispose();
		flipDots.dispose();
		ph5.dispose();
		ph4Portal.dispose();
		ph4Popover.hide();
		for (const { portal } of projectPortals) portal.dispose();
		backsideOverlay.dispose();
		staticEdges.geometry.dispose();
		silGeo.dispose();
		outwardMaterial.dispose();
		otherFacesMaterial.dispose();
		wireframeDepthMaterial.dispose();
		edgeMaterial.dispose();
		renderer.dispose();
	};
}
