import * as THREE from 'three';
import Lenis from 'lenis';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import {
	HtmlRibbonRenderer,
	PH1_WIDTH_PX,
	PH2_SECTION_PX,
	RIBBON_HEIGHT_PX,
	type OutwardSurfaceSampler,
} from './ribbon-content';
import { WordmarkWaveOverlay } from './sections/wordmark-wave';
import { initWordmarkFlip } from './interface/wordmark-flip';
import { HEADLINE_PANEL_PX, HeadlineDotMatrixOverlay } from './sections/headline-dotmatrix';
import { LED_DOT_MASK_GLSL, LED_GRID, TricolorMarqueeClock } from './dot-matrix';
import { ScrollHintOverlay } from './sections/scroll-hint';
import { Ph2ArrowsOverlay } from './sections/ph2-arrows';
import { SocialStickersOverlay } from './sections/social-stickers';
import { PH3_CARDS_WIDTH_PX, PH3_SECTION_PX, Ph3CardsOverlay } from './sections/ph3-cards';
import { Ph3PapersOverlay } from './sections/ph3-papers';
import { PROJECT_LINKS, type ProjectId } from './interface/tooltip-content';
import { SECTION_HEADER_PX, SectionHeaderOverlay } from './sections/work-header';
import { DVD1_SECTION_PX, DVD1_WINDOW_PX, StripeDividerOverlay } from './sections/stripe-divider';
import {
	createProjectMaskUniforms,
	hideUnderPortals,
	MOSAIC_DITHER_GLSL,
	PROJECT_MOSAIC_MASKS_GLSL,
	PORTAL_HOLD_OPEN,
	portalFacingGate,
	projectMaskUniform,
	revealForMorph,
	stepPortalSpring,
	type HorizonsMaskUniforms,
} from './horizons-mask';
import { PJ1_LEFT_PX, PJ1_WIDTH_PX, Pj1HorizonsOverlay } from './sections/pj1-horizons';
import { PJ2_LEFT_PX, PJ2_WIDTH_PX, Pj2MidnightOverlay } from './sections/pj2-midnight';
import { BLOOM_PROJECT, PJ3_LEFT_PX, PJ3_WIDTH_PX } from './sections/pj3-bloom';
import { PJ4_LEFT_PX, PJ4_WIDTH_PX, WARP_PROJECT } from './sections/pj4-warp';
import { RibbonProjectOverlay } from './sections/ribbon-project-overlay';
import { BacksideOverlay } from './sections/backside-overlay';
import { SHOW_ALL_PROJECTS } from '../lib/flags';
import { PH4_SECTION_PX, Ph4Overlay } from './sections/ph4-bento';
import { PH4_FOOTER_PX, Ph4FooterOverlay } from './sections/ph4-footer';
import { ProjectTooltip } from './interface/project-tooltip';
import { TextTooltip } from './interface/tooltip';
import { Ph4Portal } from './sections/ph4-portal';
import { FramePacer } from './frame-pacer';
import { DVD2_EXTRA_PX, DVD2_HOLES_GLSL, DVD2_FADE_PX, DVD2_SECTION_PX, Dvd2FlipDotsOverlay } from './sections/dvd2-flipdots';
import { PH5_INTRO_WIDTH_PX, PH5_SECTION_PX, PH8_FRAME, Ph5Overlay, Ph8Overlay } from './sections/ph5';
import { PH6_ALBUM_FOCUS_PX, Ph6Overlay } from './sections/ph6';
import { PH7_FRAME, Ph7Overlay } from './sections/ph7';
import { createDvd3, dvd3SectionPx, updateDvd3 } from './sections/dvd3';
import { SectionNav } from './interface/section-nav';
import type { Point } from './interface/tooltip';
import { PostSpiralLabel } from './footer/dot-pixel-label';
import { CHAR_LIFT, CHAR_SWIPE, DotPixelLabelAnimator } from './footer/dot-pixel-label-animation';
import { CurvedBackground } from './curved-background';
import { introDots } from './interface/intro-dots';
import { introMarks } from './interface/intro-marks';
import { climbLeft, OPEN_AT_MS } from './interface/intro-dots-core';
import { CaseTransition } from './interface/case-transition';
import { PencilCoil } from './pencil-coil';
import { ProjectsPose } from './interface/projects-pose';
import { OrbitRig, type OrbitBackground, type OrbitSpiral, type OrbitSubject, type OrbitView } from './orbit-rig';
import { casePath, isCaseId } from '../lib/case-studies';

// The section nav's "About" lands with this much of PH5 (its photo and bio) past the front of the coil.
const PH5_INTRO_FOCUS_PX = 650;
// Width of each PH3 card (Hack Club, Purdue Hackers), for the nav's jump to its center.
const PH3_CARD_WIDTH_PX = 656;
/** Where they start in PH3. */
const HACK_CLUB_LEFT_PX = 8;
const PURDUE_HACKERS_LEFT_PX = 684;
/** Viewports narrower for their height than this zoom in on the part of the ribbon in front. Also in index.astro, for what lies over the coil. */
const CLOSE_UP_MAX_ASPECT = 1.15;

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
/** Most device pixels the coil renders; a bigger window renders below its devicePixelRatio and is scaled up. */
const MAX_RENDER_PIXELS = 5_000_000;
/** However slow the machine, no fewer device pixels per CSS pixel than this. */
const MIN_PIXEL_RATIO = 0.75;
/** `scale` is the frame pacer's share of the full resolution. */
const renderPixelRatio = (width: number, height: number, scale = 1) => {
	const full = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(MAX_RENDER_PIXELS / Math.max(1, width * height)));
	return Math.min(full, Math.max(MIN_PIXEL_RATIO, full * scale));
};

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
	/** Three values per static edge: how far along the ribbon it starts and ends, in ribbon px, and 1 if it is on the top. */
	staticEdgePx: number[];
	centerline: THREE.Vector3[];
	segmentCenterY: Float32Array;
	/** How far along the ribbon each segment starts, in ribbon px. */
	segmentPx: number[];
	/** The four corners of its cross-section all the way along, cut wherever a section steps out of it or back in. */
	spanRings: THREE.Vector3[][][];
	/** The ribbon with no section stepping out of it, from the top down. */
	plainRings: { ring: THREE.Vector3[]; sPx: number }[];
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
	// HIDE-ALL-PROJECTS: no footer to drop the spiral for. To revert, keep only the first array.
	const loweredSections = SHOW_ALL_PROJECTS
		? [{ leftPx: PH4_FOOTER_PX.left, rightPx: PH4_FOOTER_PX.left + PH4_FOOTER_PX.width }]
		: [];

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
	const segmentPx: number[] = [];
	const staticEdgePositions: number[] = [];
	const staticEdgePx: number[] = [];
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

	const pushEdge = (a: THREE.Vector3, b: THREE.Vector3, aPx: number, bPx: number, top: boolean) => {
		staticEdgePx.push(aPx, bPx, top ? 1 : 0);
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
			segmentPx.push(sr0.sPx);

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
				pushEdge(r0[c], r1[c], sr0.sPx, sr1.sPx, c === sr0.topOuterIdx || c === sr0.topInnerIdx);
			}
		}
	}

	const pushStepCap = (from: SpanRing, to: SpanRing, wantNormal: THREE.Vector3, outerIdx: number, innerIdx: number) => {
		const a = from.ring[outerIdx];
		const b = to.ring[outerIdx];
		const c = to.ring[innerIdx];
		const d = from.ring[innerIdx];
		pushOrientedQuad(a, b, c, d, wantNormal);
		const top = outerIdx === from.topOuterIdx;
		pushEdge(a, b, from.sPx, from.sPx, top);
		pushEdge(b, c, from.sPx, from.sPx, top);
		pushEdge(c, d, from.sPx, from.sPx, top);
		pushEdge(d, a, from.sPx, from.sPx, top);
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
	const { ring: endRing, sPx: endPx } = lastSpan.rings[lastSpan.rings.length - 1];
	pushTri(otherPos, endRing[0], endRing[1], endRing[2]);
	pushTri(otherPos, endRing[0], endRing[2], endRing[3]);

	for (let c = 0; c < 4; c++) {
		const next = (c + 1) & 3;
		pushEdge(startRing[c], startRing[next], 0, 0, false);
		pushEdge(endRing[c], endRing[next], endPx, endPx, false);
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

	return {
		outwardGeometry,
		otherFacesGeometry,
		outwardSampler,
		staticEdgePositions,
		staticEdgePx,
		centerline,
		segmentCenterY,
		segmentPx,
		spanRings: spans.map((span) => span.rings.map(({ ring }) => ring)),
		plainRings: collectSpanRings(0, 1, 0, false, false),
		rings,
		segmentRings,
		quadNormals,
		quadCenters,
		segments: segmentRings.length,
	};
}

/** With `onOrbit`, the camera and the coil are moved freely through the view it is given (/orbit), rather than by scrolling. */
export function mountConicalHelix(canvas: HTMLCanvasElement, onOrbit?: (view: OrbitView) => void): () => void {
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
	/** Whether a case study covers the canvas, which then rests. */
	let caseCovers = false;
	function scheduleFrame() {
		if (rafId === null && !disposed && !document.hidden && !caseCovers) {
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
		camera.aspect < CLOSE_UP_MAX_ASPECT
			? distance * (CLOSE_UP_MAX_ASPECT / Math.max(0.5, camera.aspect))
			: distance;

	const outerRadius = COIL_CONFIG.radius + COIL_CONFIG.radialThickness / 2;
	/** Clear space between the section nav's right edge and the coil's left edge, in CSS pixels. */
	const NAV_GAP_PX = 12;
	/** The closest the camera can be with the whole coil clear of the section nav; 0 where the nav is hidden (small screens). */
	const getNavClearDist = (fovTan: number) => {
		const nav = document.querySelector('.section-nav-list')?.getBoundingClientRect();
		if (!nav || nav.width === 0) return 0;
		const halfWidth = getViewportSize().width / 2;
		const coilHalfWidth = halfWidth - nav.right - NAV_GAP_PX;
		if (coilHalfWidth <= 0) return 0;
		// The coil's side edges are where sight lines graze its outer cylinder: tan(asin(radius / distance)) = slope.
		const slope = fovTan * camera.aspect * (coilHalfWidth / halfWidth);
		return (outerRadius * Math.sqrt(1 + slope * slope)) / slope;
	};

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
		// Dolly-zoom: adjust actual distance with FOV so apparent coil size stays constant
		const actualDist = Math.max((getResponsiveDist(distance) * REF_FOV_TAN) / fovTan, getNavClearDist(fovTan));
		const halfViewHeight = actualDist * fovTan;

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

	/** Close up, what is in front sits at the screen's middle, with this many ribbon px across the screen from the first project on. */
	const CLOSE_UP_WIDTH_PX = 1250;
	/** Phones get closer, to keep what is written on it readable: this many at this screen width, going over to the above. */
	const CLOSE_UP_PHONE = { widthPx: 700, screen: 430, until: 900 } as const;
	/** There, Horizons is seen from this far left of its middle, as its logo starts at its left edge. */
	const HORIZONS_LEAN_PX = 75;
	/** The banner, name and headline, which Home fits to the screen. */
	const HOME_SPAN_PX = [0, PH1_WIDTH_PX] as const;
	/** How much of the screen's width they take. */
	const HOME_FILL = 0.95;
	const ribbonPoint = (px: number) => data.outwardSampler.sampleAtOutwardArc(px * COIL_CONFIG.faceHeight / RIBBON_HEIGHT_PX).center;
	/** The middle of the ribbon's front face, that far along it. */
	const ribbonFacePoint = (px: number) => {
		const { center, U } = data.outwardSampler.sampleAtOutwardArc(px * COIL_CONFIG.faceHeight / RIBBON_HEIGHT_PX);
		// Out from the ribbon's middle to its front face.
		return center.addScaledVector(U, (Math.sign(U.dot(center)) * COIL_CONFIG.radialThickness) / 2);
	};
	const homeEnds = HOME_SPAN_PX.map(ribbonFacePoint);
	const elevationRad = THREE.MathUtils.degToRad(CAMERA_CONFIG.elevation);
	const scrollPitch = COIL_CONFIG.height / (Math.PI * 2 * Math.max(0.5, COIL_CONFIG.turns));
	/** The height of the ribbon's middle where it faces the camera at the start. */
	const frontStartY = ribbonPoint(PJ1_LEFT_PX - firstProjectStartAngle * RIBBON_PX_PER_RAD).y;
	/** By scroll angle: how far the camera is from the coil's axis, and how far along the coil it is turned from where scrolling has it. */
	let closeUpViews: { angle: number; distance: number; turn: number }[] = [];
	const azimuthAt = (angle: number) => THREE.MathUtils.degToRad(CAMERA_CONFIG.startRot) + angle * scrollDirSign;
	/** Looks straight at the ribbon in front at that angle. */
	const lookCloseUp = (angle: number, distance: number) => {
		// The line of sight passes through the axis, so it crosses the ribbon in front higher up than there.
		controls.target.set(0, frontStartY - angle * scrollPitch - outerRadius * Math.tan(elevationRad), 0);
		camera.position.setFromSphericalCoords(distance, Math.PI / 2 - elevationRad, azimuthAt(angle)).add(controls.target);
		camera.lookAt(controls.target);
	};
	const fitCloseUpViews = () => {
		const slope = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect;
		const widthPx = THREE.MathUtils.mapLinear(
			THREE.MathUtils.clamp(getViewportSize().width, CLOSE_UP_PHONE.screen, CLOSE_UP_PHONE.until),
			CLOSE_UP_PHONE.screen,
			CLOSE_UP_PHONE.until,
			CLOSE_UP_PHONE.widthPx,
			CLOSE_UP_WIDTH_PX,
		);
		const halfAngle = widthPx / 2 / RIBBON_PX_PER_RAD;
		const rest = {
			angle: angleAtRibbonPosition(PJ1_LEFT_PX + PJ1_WIDTH_PX / 2),
			distance: outerRadius * (Math.sin(halfAngle) / slope + Math.cos(halfAngle) * Math.cos(elevationRad)),
			turn: (-HORIZONS_LEAN_PX / RIBBON_PX_PER_RAD) * THREE.MathUtils.inverseLerp(CLOSE_UP_WIDTH_PX, CLOSE_UP_PHONE.widthPx, widthPx),
		};
		const midnight = { ...rest, angle: angleAtRibbonPosition(PJ2_LEFT_PX + PJ2_WIDTH_PX / 2), turn: 0 };
		// The ribbon starts out flat, so Home is fitted by looking at where the banner's ends land.
		const home = { angle: 0, distance: rest.distance * 1.4, turn: 0 };
		for (let i = 0; i < 30; i++) {
			lookCloseUp(home.turn, home.distance);
			camera.updateMatrixWorld();
			const [left, right] = homeEnds.map((end) => projVec.copy(end).project(camera).x);
			home.turn += 0.6 * ((left + right) / 2) * ((home.distance * slope) / outerRadius);
			home.distance *= THREE.MathUtils.clamp((right - left) / 2 / HOME_FILL, 0.8, 1.25);
		}
		closeUpViews = [home, rest, midnight];
	};
	/** On viewports that aren't landscape, moves the camera in on the ribbon in front. */
	const syncCloseUp = () => {
		if (onOrbit || camera.aspect >= CLOSE_UP_MAX_ASPECT) return;
		const next = closeUpViews.findIndex(({ angle }) => angle > currentScrollAngle);
		const to = closeUpViews.at(next)!;
		const from = next < 0 ? to : closeUpViews[Math.max(0, next - 1)];
		const mix = from === to ? 1 : THREE.MathUtils.smoothstep(currentScrollAngle, from.angle, to.angle);
		lookCloseUp(
			currentScrollAngle + THREE.MathUtils.lerp(from.turn, to.turn, mix),
			THREE.MathUtils.lerp(from.distance, to.distance, mix),
		);
	};
	/** The site's own view for the viewport's size, at the current scroll. */
	const frameCoil = () => {
		const { distance, elevation, perspective, offsetY } = CAMERA_CONFIG;
		setCameraSpherical(distance, elevation, perspective, offsetY, azimuthAt(currentScrollAngle));
		if (onOrbit || camera.aspect >= CLOSE_UP_MAX_ASPECT) return;
		fitCloseUpViews();
		syncCloseUp();
		// One depth range for every distance scrolling takes the camera to.
		const distances = closeUpViews.map((view) => view.distance);
		camera.near = Math.max(0.1, Math.min(...distances) - 25);
		camera.far = Math.max(...distances) + 40;
		camera.updateProjectionMatrix();
	};

	frameCoil();

	// The page opens on the intro: the coil fades in upward, in dots on black (intro-dots-core.ts), then the black opens onto the site.
	const INTRO_OPEN_MS = 1000;
	/** When the banner's own opening starts. Its first dots take about 500ms to show, which is when the last of the black leaves. */
	const BANNER_OPENS_AT_MS = 350;
	let introPhase: 'covered' | 'opening' | 'done' = introDots.plays ? 'covered' : 'done';
	let introOpenedAt = 0;
	/** The last of the intro's climb, which settles in the site: how far above its own place the camera started, and when it started. */
	let introClimb: { startRise: number; startedAt: number } | null = null;
	const sendIntroCamera = () => {
		camera.updateMatrixWorld();
		const axis = (column: number) => new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, column).toArray();
		introDots.post({
			type: 'camera',
			camera: {
				position: camera.position.toArray(),
				target: controls.target.toArray(),
				right: axis(0),
				up: axis(1),
				back: axis(2),
				halfHeight: Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2),
			},
		});
	};
	sendIntroCamera();

	const helixGroup = new THREE.Group();
	const orbit = onOrbit ? new OrbitRig(camera, controls, requestRender) : null;
	if (orbit) scene.add(orbit.coil.add(helixGroup));
	const projectsPose = new ProjectsPose();
	if (!orbit) scene.add(projectsPose.coil.add(helixGroup));
	/** The coil as a pencil drawing, which it turns into beside the All Projects list. */
	const pencilCoil = orbit ? null : new PencilCoil(data.spanRings, COIL_CONFIG.turns, requestRender);
	if (pencilCoil) projectsPose.coil.add(pencilCoil.group);
	/** How far the coil has turned into the drawing, 0-1. */
	let pencilMix = 0;
	/** Which drawing of it is showing. */
	let pencilFrame = 0;
	const curvedBackground = new CurvedBackground();
	curvedBackground.syncCamera(camera, controls.target);
	scene.add(curvedBackground.mesh);

	// All visible project masks cut through the spiral and preserve its wireframe.
	const projectMaskUniforms = createProjectMaskUniforms();
	// The PH4 tile under the cursor morphs into a mini mosaic portal, like the PJ ones, using the last masks.
	const ph4Portal = new Ph4Portal(renderer, helixGroup);
	const projectTooltip = new ProjectTooltip('project-tooltip');
	const labelTooltip = new TextTooltip('label-tooltip');
	const videoTooltip = new TextTooltip('video-tooltip');
	const workTooltip = new TextTooltip('work-tooltip');
	const tooltips = [projectTooltip, labelTooltip, videoTooltip, workTooltip];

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
	// Each edge carries how far along the ribbon it is, so a portal can leave out the rest of the coil.
	edgeMaterial.vertexShader = edgeMaterial.vertexShader.replace(
		'void main() {',
		'attribute vec3 ribbonPx;\nvarying vec2 vRibbonPx;\nvoid main() {\n\tvRibbonPx = vec2(position.y < 0.5 ? ribbonPx.x : ribbonPx.y, ribbonPx.z);',
	);
	edgeMaterial.fragmentShader = edgeMaterial.fragmentShader
		.replace(
			'void main() {',
			`${PROJECT_MOSAIC_MASKS_GLSL}\nvarying vec2 vRibbonPx;\nvoid main() {\n\tif (projectMosaicHidesWireframe(gl_FragCoord.xy, vRibbonPx.x, vRibbonPx.y > 0.5)) discard;`,
		)
		.replace(
			'gl_FragColor = vec4( diffuseColor.rgb, alpha );',
			`float edgeOpacity = projectMosaicEdgeOpacity(gl_FragCoord.xy);
			// Where the lines are see-through, the round caps would overlap into darker beads at every joint.
			if (edgeOpacity < 1.0 && abs(vUv.y) > 1.0) discard;
			vec3 maskTone = projectMosaicHeaderColor(gl_FragCoord.xy, diffuseColor.rgb);
			vec3 edgeRgb = dot(maskTone, vec3(0.299, 0.587, 0.114)) > 0.5 ? vec3(1.0) : diffuseColor.rgb;
			gl_FragColor = vec4( edgeRgb, alpha * edgeOpacity );`,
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
	staticEdgeGeo.setAttribute('ribbonPx', new THREE.InstancedBufferAttribute(Float32Array.from(data.staticEdgePx), 3));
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
	hideUnderPortals(headlineDotMatrix.mesh.material, projectMaskUniforms);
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
	hideUnderPortals(ph2Arrows.mesh.material, projectMaskUniforms);
	helixGroup.add(ph2Arrows.mesh);

	// Die-cut social stickers (Figma 17:635, PH2: Are.na, GitHub, X, LinkedIn) floating above the arrows
	const socialStickers = new SocialStickersOverlay(
		renderer,
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
		requestRender,
	);
	for (const sticker of socialStickers.group.children) {
		if (sticker instanceof THREE.Mesh) hideUnderPortals(sticker.material, projectMaskUniforms);
	}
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
		projectMaskUniforms,
		requestRender,
	);
	helixGroup.add(ph3Papers.group);

	// Work marquee across the full width of the raised PH3 spiral section.
	const workHeader = new SectionHeaderOverlay(
		{
			label: 'WORK',
			leftPx: PH3_SECTION_PX.left,
			widthPx: PH3_SECTION_PX.right - PH3_SECTION_PX.left,
			hideMask: projectMaskUniforms,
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
	// HIDE-ALL-PROJECTS: PH4 isn't built. To revert, always build it.
	const dvd2 = SHOW_ALL_PROJECTS
		? new Ph4Overlay(
			data.outwardSampler,
			COIL_CONFIG.radialThickness,
			COIL_CONFIG.faceHeight,
			projectMaskUniforms,
			requestRender,
		)
		: null;
	if (dvd2) helixGroup.add(dvd2.mesh);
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
	const ph8 = new Ph8Overlay(
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
		projectMaskUniforms,
		requestRender,
	);
	const dvd3 = createDvd3(data.outwardSampler, COIL_CONFIG.radialThickness, COIL_CONFIG.faceHeight, projectMaskUniforms, requestRender);
	ph6.setDvd3Source({ uDrift: dvd3.material.uniforms.uDrift, uPalette: dvd3.material.uniforms.uPalette });
	helixGroup.add(ph5.mesh, ph6.group, ph7.group, ph8.mesh, dvd3);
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
			hideMask: projectMaskUniforms,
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
	const projectsShelfCoilEl = document.getElementById('projects-shelf-coil');
	// HIDE-ALL-PROJECTS: nor its footer. To revert, check moreProjectsLink alone.
	const ph4Footer = SHOW_ALL_PROJECTS && moreProjectsLink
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
	// Dot pitch ~1.9x PH2's LED grid on screen (1.75x before the hand was scaled up 1.1x). Rows keep the cells
	// square on the 10.4 x 11.94 plane, before HAND_SCALE (and the sheet's 360:414 frames).
	const HAND_GRID_COLS = 165;
	const HAND_GRID_ROWS = 189;
	const handCutoutTex = new THREE.TextureLoader().load('/images/hand-cutout-sheet.png', (texture) => {
		// Upload it now rather than in the frame the hand first shows.
		renderer.initTexture(texture);
		requestRender();
	});
	// Keep raw sRGB values (NoColorSpace) so ShaderMaterial samples perceptual brightness directly without x^2.2 crushing.
	handCutoutTex.minFilter = THREE.LinearFilter;
	handCutoutTex.magFilter = THREE.LinearFilter;
	handCutoutTex.wrapS = THREE.ClampToEdgeWrapping;
	handCutoutTex.wrapT = THREE.ClampToEdgeWrapping;
	const HAND_SCALE = 1.1; // the whole LED hand, dots included
	const HAND_WIDTH = 10.4 * HAND_SCALE;
	const HAND_HEIGHT = 11.94 * HAND_SCALE;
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

			float cellOn(vec2 cell) {
				if (cell.x < 0.0 || cell.y < 0.0 || cell.x >= uGrid.x || cell.y >= uGrid.y) return 0.0;
				return step(0.36, sampleHand((cell + 0.5) / uGrid).a);
			}

			void main() {
				vec2 gridPos = vUv * uGrid;
				vec2 cell = floor(gridPos);
				vec2 cellCenter = (cell + 0.5) / uGrid;
				float dotMask = ledDotMask(gridPos, uMaxRadius);

				vec4 cutout = sampleHand(cellCenter);
				float coverage = smoothstep(0.32, 0.62, cutout.a);
				float dotAlpha = dotMask * coverage;
				if (dotAlpha < 0.05) dotAlpha = 0.0;

				// Grid-stepped backing: each occupied dot cell stamps a crisp square extending 0.5 cells
				// past its boundary (~0.6 cells past the outer dot edge) for 90-degree stair-stepped edges.
				float outer = step(0.36, cutout.a);
				if (outer < 0.5) {
					vec2 stepDir = step(0.5, fract(gridPos)) * 2.0 - 1.0;
					outer = max(
						cellOn(cell + vec2(stepDir.x, 0.0)),
						max(cellOn(cell + vec2(0.0, stepDir.y)), cellOn(cell + stepDir))
					);
				}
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
				// Pre-snap (white bg): charcoal-to-light-gray, mids lifted. Half of each cell is page white, so the
				// dots' range reads at half strength: at 0.04..0.6 the darker half of the shading crushed to black
				// and the lit skin stayed mid-gray, and the form didn't read. Lit skin still stops short of the page.
				// Post-snap (black bg): gray-to-silver. At 0.26..0.98 the lit knuckles glowed white against black and
				// the shading read harsh, so both ends come in and the mids are eased down a little.
				float darkBgLightness = mix(0.3, 0.84, pow(bright, 1.15));
				float lightBgLightness = mix(0.02, 0.77, pow(bright, 0.65));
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
	// Figma lLPGIMZ7pCCwwsWLF4vL7p 210:249, scaled from its 1498 x 895 frame: the 839px-wide line centred in the
	// viewport, and the contact row (#ending-contact, 211:490, 38px tall at y=808) anchored 49px above the bottom.
	const endingScale = (width: number, height: number) => Math.min(height / 895, Math.max(1, width - 32) / 839);
	const endingContact = document.getElementById('ending-contact')!;
	const placeEndingLabel = () => {
		const cols = endingLabel.columns;
		if (cols === 0) return;
		const { width, height } = getViewportSize();
		const scale = endingScale(width, height);
		const pitch = 839 * scale / cols;
		const left = (width - cols * pitch) / 2;
		const top = (height - PostSpiralLabel.rows * pitch) / 2;
		endingContact.style.bottom = `${49 * scale}px`;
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
		const labelBottomY = (height + PostSpiralLabel.rows * pitch) / 2;
		return tipY >= labelBottomY + 4 * pitch;
	};
	let endingWasWanted = false;

	const projectPortals = ([
		{ id: 'horizons', label: 'Horizons', portal: pj1Horizons, leftPx: PJ1_LEFT_PX, widthPx: PJ1_WIDTH_PX },
		{ id: 'midnight', label: 'Midnight', portal: pj2Midnight, leftPx: PJ2_LEFT_PX, widthPx: PJ2_WIDTH_PX },
		{ id: 'bloom', label: 'Bloom', portal: pj3Bloom, leftPx: PJ3_LEFT_PX, widthPx: PJ3_WIDTH_PX },
		{ id: 'warp', label: 'Warp', portal: pj4Warp, leftPx: PJ4_LEFT_PX, widthPx: PJ4_WIDTH_PX },
	] as const).map(({ id, label, portal, leftPx, widthPx }) => ({
		id,
		label,
		portal,
		centerPx: leftPx + widthPx * 0.5,
		centerAngle: angleAtRibbonPosition(leftPx + widthPx * 0.5),
		/** How far hovering has morphed the window into the portal, 0-1, and how fast that is changing. */
		open: 0,
		openVelocity: 0,
	}));
	let hoveredPortal: (typeof projectPortals)[number] | null = null;
	/** A project's portal also stays open while it is opened into its case study. */
	const wantsPortalOpen = (project: (typeof projectPortals)[number]) =>
		project === hoveredPortal || project.id === caseTransition.active;
	/** Opens the hovered project's portal and closes the rest; true while any is moving. */
	const updateProjectHover = (dt: number): boolean => {
		let moving = false;
		for (const project of projectPortals) {
			if (stepPortalSpring(project, wantsPortalOpen(project), dt, reducedMotion)) moving = true;
		}
		return moving;
	};
	/** Whether a client point is on a project's opened portal, which reaches well past its window on the ribbon. */
	const portalCovers = ({ open, portal }: (typeof projectPortals)[number], x: number, y: number): boolean => {
		if (open < PORTAL_HOLD_OPEN) return false;
		const rect = canvas.getBoundingClientRect();
		const scale = renderer.domElement.width / Math.max(1, rect.width);
		const { uMaskCenter: { value: center }, uMaskHalfSize: { value: half } } = portal.maskUniforms;
		return Math.abs((x - rect.left) * scale - center.x) < half.x &&
			Math.abs(renderer.domElement.height - (y - rect.top) * scale - center.y) < half.y;
	};
	/** Where an open portal's top and bottom are on the screen. */
	const portalSpan = ({ portal }: (typeof projectPortals)[number]) => {
		const rect = canvas.getBoundingClientRect();
		const scale = renderer.domElement.width / Math.max(1, rect.width);
		const { uMaskCenter: { value: center }, uMaskHalfSize: { value: half } } = portal.maskUniforms;
		const middle = rect.top + (renderer.domElement.height - center.y) / scale;
		return { top: middle - half.y / scale, bottom: middle + half.y / scale };
	};
	const reducedMotion =
		typeof matchMedia === 'function' &&
		matchMedia('(prefers-reduced-motion: reduce)').matches;
	const caseTransition = new CaseTransition(canvas, reducedMotion, {
		onOpen: () => {
			closeAllProjects();
			setShelfOpen(false, false);
			// Nothing but the mask's edge moves, so the coil stops where it is.
			targetScrollAngle = currentScrollAngle;
			requestRender();
		},
		onClose: () => {
			caseCovers = false;
			clearTap();
			lastFrameTime = null;
			requestRender();
		},
	});
	scene.add(caseTransition.fade);
	/** The project a click at a client point is for: the one pointed at, or whose open portal covers the point. */
	const projectAt = (...hitArgs: Parameters<RibbonProjectOverlay['hitTest']>) =>
		projectPortals.find(({ portal }) => portal.hitTest(...hitArgs)) ??
		(hoveredPortal && portalCovers(hoveredPortal, hitArgs[0], hitArgs[1]) ? hoveredPortal : null);
	/** Opens the clicked project's case study or link, if it has one; true if a project was clicked. */
	const clickProject = (e: PointerEvent, ...hitArgs: Parameters<RibbonProjectOverlay['hitTest']>) => {
		const project = projectAt(...hitArgs);
		if (!project) return false;
		openProject(project.id, e);
		return true;
	};
	const openProject = (id: ProjectId, e: PointerEvent) => {
		const url = isCaseId(id) ? casePath(id) : PROJECT_LINKS[id];
		if (!url || introPhase !== 'done' || e.button > 1) return;
		if (e.button === 1 || e.metaKey || e.ctrlKey) window.open(url, '_blank', 'noopener');
		else if (isCaseId(id)) caseTransition.open(id);
		else caseTransition.openLink(id, url);
	};
	const firstProjectAngle = projectPortals[0].centerAngle;
	const dvd2CenterAngle = angleAtRibbonPosition(PH4_SECTION_PX.left + PH4_SECTION_PX.width / 2);
	const flipDotsCenterAngle = angleAtRibbonPosition(DVD2_SECTION_PX.left + DVD2_SECTION_PX.width / 2);
	const flipDotsSectionSpan = DVD2_SECTION_PX.width / RIBBON_PX_PER_RAD;
	const flipDotsSectionStartAngle = flipDotsCenterAngle - flipDotsSectionSpan / 2;
	// The fade's chevron stays at the middle of the screen: its front is always on the dots facing the camera.
	const flipDotsBlackoutStartAngle = angleAtRibbonPosition(DVD2_SECTION_PX.left + DVD2_FADE_PX.from);
	const flipDotsBlackoutSpan = angleAtRibbonPosition(DVD2_SECTION_PX.left + DVD2_FADE_PX.to) - flipDotsBlackoutStartAngle;
	const ph5CenterAngle = angleAtRibbonPosition(PH5_SECTION_PX.left + PH5_SECTION_PX.width / 2);
	const ph5CenterPx = PH5_SECTION_PX.left + PH5_SECTION_PX.width / 2;
	// The bars show the album cover while the stretch from their second half to the album panel faces the camera.
	const ph6AlbumFocusAngles = [PH6_ALBUM_FOCUS_PX.from, PH6_ALBUM_FOCUS_PX.to].map((px) => angleAtRibbonPosition(PH5_SECTION_PX.left + px));
	const ph7CenterAngle = angleAtRibbonPosition(PH5_SECTION_PX.left + PH7_FRAME.x + PH7_FRAME.w / 2);
	const ph7HalfSpan = PH7_FRAME.w / 2 / RIBBON_PX_PER_RAD;
	// Trigger PH7's slide-up right as its leading slots enter the viewport (~38° from center on the front face).
	const PH7_REVEAL_ANGLE = 1.05;
	const ph8CenterAngle = angleAtRibbonPosition(PH5_SECTION_PX.left + PH8_FRAME.x + PH8_FRAME.width / 2);
	const ph8HalfSpan = PH8_FRAME.width / 2 / RIBBON_PX_PER_RAD;
	const PH8_REVEAL_ANGLE = 0.95;
	// Scroll angle at which the very end of the ribbon faces the camera.
	const ribbonEndAngle = ph5CenterAngle +
		(data.outwardSampler.totalOutwardLength * RIBBON_HEIGHT_PX / COIL_CONFIG.faceHeight - ph5CenterPx) / RIBBON_PX_PER_RAD;
	projectMaskUniforms.uProjectMasks.value = [
		...projectPortals.map(({ portal }) => projectMaskUniform(portal.maskUniforms)),
		...ph4Portal.maskUniforms.map(projectMaskUniform),
	];
	let spiralStretch = 0;
	/** The All Projects list is open, or opening, with the coil in its place beside it. */
	let shelfOpen = false;
	/** How far the page is from the coil alone (0) to the list (1). */
	let shelfProgress = 0;
	/** The same for the coil's own move to its place beside the list, which sets off faster. */
	let shelfCoilProgress = 0;
	/** The same for its turn, which is a little gentler. */
	let shelfCoilTurn = 0;
	/**
	 * Sets the stretch of wireframe a portal centred at `centerPx` along the ribbon shows: a quarter turn either side of the
	 * point facing the camera on its own turn. On the right the ribbon has curved out of sight behind its own face by then;
	 * on the left its top stays in view around the bend, so its top edge carries on across the portal.
	 */
	const setWireframeSpan = (span: THREE.Vector2, centerPx: number, centerAngle: number) => {
		const turned = centerAngle - currentScrollAngle;
		const fromFacing = turned - Math.round(turned / fullTurn) * fullTurn;
		const facingPx = centerPx - fromFacing * RIBBON_PX_PER_RAD;
		const quarterTurnPx = (Math.PI / 2) * RIBBON_PX_PER_RAD;
		span.set(facingPx - quarterTurnPx, facingPx + quarterTurnPx);
	};
	const syncProjectPortals = () => {
		let casePortal: HorizonsMaskUniforms | null = null;
		for (const { id, portal, open, centerPx, centerAngle } of projectPortals) {
			portal.syncCamera(camera, renderer, revealForMorph(open), caseTransition.spread(id), caseTransition.artOpacity(id));
			if (id === caseTransition.active) casePortal = portal.maskUniforms;
			setWireframeSpan(portal.maskUniforms.uMaskWireframeSpan.value, centerPx, centerAngle);
		}
		for (const mask of ph4Portal.maskUniforms) {
			setWireframeSpan(mask.uMaskWireframeSpan.value, PH4_SECTION_PX.left + PH4_SECTION_PX.width / 2, dvd2CenterAngle);
		}
		caseTransition.syncFade(casePortal);
	};
	/** The hovered project, while its portal shows. */
	const hoveredCardProject = (): ProjectId | null =>
		hoveredPortal && hoveredPortal.portal.maskUniforms.uMaskReveal.value > 0 ? hoveredPortal.id : null;
	/**
	 * Which tooltip the hovered project gets: the card where its portal opens, or just the name where it is turned towards
	 * the coil's sides and stays shut or part open. Goes by the way it faces, which is known before the portal has moved, so
	 * the right one shows at once.
	 */
	const projectTooltipKind = (): 'card' | 'name' | null =>
		caseTransition.active ? null : hoveredPortal && (portalFacingGate(hoveredPortal.portal.facing) > 0.85
			? 'card'
			// Tapped, it is on its way round to the front.
			: tapped ? null : 'name');
	syncProjectPortals();
	stripeDivider.setScrollAngle(currentScrollAngle, camera);

	const siteWordmarkEl = document.getElementById('site-wordmark');
	const sectionNavEl = document.getElementById('section-nav');
	const siteWordmarkCornerEl = document.getElementById('site-wordmark-corner');
	const disposeWordmarkFlip = siteWordmarkEl ? initWordmarkFlip(siteWordmarkEl) : null;
	// The corner wordmark flips in as the intro's black starts opening, from the top.
	const showSiteWordmark = () => {
		if (!siteWordmarkEl) return;
		siteWordmarkEl.dataset.visible = 'true';
		siteWordmarkEl.setAttribute('aria-hidden', 'false');
		siteWordmarkEl.tabIndex = 0;
	};
	/** Without the intro, the page is white with the spinner until the site is ready (index.astro). Not on /orbit. */
	const preloads = !introDots.plays && document.body.hasAttribute('data-preload');
	if (!introDots.plays && !preloads) showSiteWordmark();
	const ribbonRings = orbit ? [] : data.spanRings.flat();
	const cornerPanels = [sectionNavEl, siteWordmarkCornerEl].filter((el) => el !== null);
	/** Room kept around the coil's edge lines, in CSS px. */
	const PANEL_SLACK_PX = 6;
	/** Close up, marks which of the nav and the wordmark the coil passes behind: they turn to glass (index.astro). */
	const syncCornerPanels = () => {
		const closeUp = !orbit && camera.aspect < CLOSE_UP_MAX_ASPECT;
		const { width, height } = getViewportSize();
		const covered = cornerPanels.map(() => false);
		if (closeUp && introPhase !== 'covered') {
			const boxes = cornerPanels.map((el) => el.getBoundingClientRect());
			let last = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
			for (const ring of ribbonRings) {
				const at = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
				for (const corner of ring) {
					projVec.copy(corner).applyMatrix4(helixGroup.matrixWorld).project(camera);
					const x = ((projVec.x + 1) / 2) * width;
					const y = ((1 - projVec.y) / 2) * height;
					at.left = Math.min(at.left, x);
					at.right = Math.max(at.right, x);
					at.top = Math.min(at.top, y);
					at.bottom = Math.max(at.bottom, y);
				}
				// The stretch of ribbon between this cross-section and the last.
				boxes.forEach((box, i) => {
					covered[i] ||=
						box.width > 0 &&
						Math.min(at.left, last.left) < box.right + PANEL_SLACK_PX &&
						Math.max(at.right, last.right) > box.left - PANEL_SLACK_PX &&
						Math.min(at.top, last.top) < box.bottom + PANEL_SLACK_PX &&
						Math.max(at.bottom, last.bottom) > box.top - PANEL_SLACK_PX;
				});
				last = at;
			}
		}
		cornerPanels.forEach((el, i) => el.toggleAttribute('data-over-coil', covered[i]));
	};
	// The section nav fades in from halfway through the banner's shrink, wherever the coil is scrolled.
	const showSectionNav = () => {
		if (sectionNavEl) sectionNavEl.dataset.visible = 'true';
	};

	// The background dots thin out toward the wordmark and nav, so the text sits on clear page. Measured a few times a
	// second rather than on events: fonts loading, resizes and the All Projects view all move the text.
	const CHROME_TEXT_SELECTORS = [
		'.site-wordmark[data-visible="true"] .site-wordmark-letters',
		'.section-nav[data-visible="true"] .section-nav-list',
	];
	const CHROME_MEASURE_MS = 250;
	let chromeMeasuredAt = -Infinity;
	const syncChromeTextBoxes = (now: number) => {
		if (now - chromeMeasuredAt < CHROME_MEASURE_MS) return;
		chromeMeasuredAt = now;
		const view = canvas.getBoundingClientRect();
		if (view.width === 0 || view.height === 0) return;
		const boxes = CHROME_TEXT_SELECTORS.map((selector) => {
			const box = document.querySelector(selector)?.getBoundingClientRect();
			if (!box || box.width === 0) return null;
			return {
				left: box.left - view.left,
				top: box.top - view.top,
				right: box.right - view.left,
				bottom: box.bottom - view.top,
			};
		});
		curvedBackground.setTextBoxes(boxes, view.width, view.height);
	};

	// Morphing white banner (Figma 14:434 -> 17:541) with shader-animated wordmark & dot color cycle
	const wordmarkWave = new WordmarkWaveOverlay(
		renderer,
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
		(now) => headlineDotMatrix.start(now),
		(now) => scrollHint.start(now),
		showSectionNav,
	);
	hideUnderPortals(wordmarkWave.mesh.material, projectMaskUniforms);
	helixGroup.add(wordmarkWave.mesh);
	wordmarkWave.holdOpening = introDots.plays || preloads;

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
	const silRibbonPx = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SIL_SEGMENTS * 3), 3);
	silGeo.setAttribute('ribbonPx', silRibbonPx);
	silGeo.instanceCount = 0;
	const silBuffer = (
		silGeo.getAttribute('instanceStart') as THREE.InterleavedBufferAttribute
	).data;
	const silhouetteEdges = new LineSegments2(silGeo, edgeMaterial);
	silhouetteEdges.renderOrder = 1;
	silhouetteEdges.frustumCulled = false;
	silhouetteEdges.visible = false;
	helixGroup.add(silhouetteEdges);

	// The intro is drawn by introDots, over this canvas. It stays black until the site behind it has loaded
	// and been drawn a few times without a hitch, so nothing is left to set up once the spiral starts fading in.
	const sendIntroCoil = () => {
		// From the bottom up, and without the sections' steps, so the spiral is one unbroken band.
		const rings = data.plainRings.toReversed();
		const corners = new Float32Array(rings.flatMap(({ ring }) => ring.flatMap((corner) => corner.toArray())));
		const px = new Float32Array(rings.map(({ sPx }) => rings[0].sPx - sPx));
		const marks = introMarks(rings[0].sPx, wordmarkWave.shape(), (...part) => backsideOverlay.ink(...part));
		const aheadFrom = DVD1_SECTION_PX.left + DVD1_SECTION_PX.width;
		introDots.post({ type: 'coil', coil: { corners, px, marks, aheadFrom } });
	};
	const PREPARE_MAX_MS = 8000;
	const CALM_FRAMES = 6;
	const CALM_FRAME_MS = 50;
	const SPINNER_FADE_OUT_MS = 250;
	let siteLoaded = false;
	let sitePrepared = !introDots.plays && !preloads;
	let calmFrames = 0;
	let lastPrepareAt = -Infinity;
	void Promise.all([
		document.readyState === 'complete'
			? null
			: new Promise((resolve) => window.addEventListener('load', resolve, { once: true })),
		document.fonts.ready,
		backsideOverlay.artReady,
	]).then(async () => {
		if (disposed) return;
		await renderer.compileAsync(scene, camera);
		if (disposed) return;
		warmUp();
		siteLoaded = true;
		// Artwork that has arrived since the coil was last spread is still where it would be unspread.
		if (orbit && spiralStretch !== 0) setSpiralStretch(spiralStretch);
	});
	/**
	 * Draws everything once, hidden or not, so no section's shaders and textures are first set up as it scrolls into view,
	 * which froze the scroll for 50-100ms. The real view is drawn over it at once, so it never shows.
	 */
	const warmUp = () => {
		const changed: { object: THREE.Object3D; visible: boolean; frustumCulled: boolean }[] = [];
		scene.traverse((object) => {
			if (object.visible && !object.frustumCulled) return;
			changed.push({ object, visible: object.visible, frustumCulled: object.frustumCulled });
			object.visible = true;
			object.frustumCulled = false;
		});
		renderer.render(scene, camera);
		for (const { object, visible, frustumCulled } of changed) Object.assign(object, { visible, frustumCulled });
		renderView();
		requestRender();
	};
	/** Fades the spinner out if it has come in by now. */
	const removeSpinner = () => {
		const spinner = document.getElementById('preload-spinner');
		if (!spinner) return;
		const { opacity } = getComputedStyle(spinner);
		if (opacity === '0') spinner.remove();
		else spinner.animate({ opacity: [Number(opacity), 0] }, { duration: SPINNER_FADE_OUT_MS, fill: 'forwards' }).onfinish = () => spinner.remove();
	};
	/** Fades from the white and the spinner to the site. */
	const revealSite = () => {
		sitePrepared = true;
		document.body.setAttribute('data-preload', 'done');
		wordmarkWave.holdOpening = false;
		showSiteWordmark();
		removeSpinner();
	};
	const updatePrepare = (now: number) => {
		if (sitePrepared) return false;
		calmFrames = siteLoaded && now - lastPrepareAt < CALM_FRAME_MS ? calmFrames + 1 : 0;
		lastPrepareAt = now;
		if (calmFrames >= CALM_FRAMES || performance.now() - introDots.createdAt >= PREPARE_MAX_MS) {
			if (preloads) {
				revealSite();
				return true;
			}
			sitePrepared = true;
			// Sent only now, as it copies the backside's artwork.
			sendIntroCoil();
			introDots.post({ type: 'start', instant: reducedMotion });
			removeSpinner();
		}
		return true;
	};
	/** Hidden behind the intro, the site is only drawn to get it ready. */
	const coveredByIntro = () => introPhase === 'covered' && sitePrepared;
	const renderView = () => {
		if (coveredByIntro()) return;
		// The two spirals stay lined up across the opening's edge, and the site's goes on settling after it.
		const toClimb = introClimb ? climbLeft(performance.now() - introClimb.startedAt) : 0;
		const rise = introClimb ? introClimb.startRise * toClimb : 0;
		if (toClimb === 0) introClimb = null;
		curvedBackground.renderCells(renderer);
		camera.position.y += rise;
		if (pencilCoil && pencilMix > 0) {
			pencilCoil.render(renderer, scene, camera, [curvedBackground.mesh, staticEdges, silhouetteEdges], pencilMix);
		} else {
			renderer.render(scene, camera);
		}
		camera.position.y -= rise;
	};

	let lastSilHash = -1;
	const lastSilCamPos = new THREE.Vector3(Infinity, Infinity, Infinity);
	const viewVec = new THREE.Vector3();

	// Uniform slinky stretch across the entire coil: scales every turn's centerline Y by (1 + stretch) while keeping
	// the ribbon's face height and section arc lengths unchanged, so the vertical gap between every turn grows equally.
	const centerline = data.centerline;
	const topCenterY = centerline[0].y;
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
	const skipStretchObjs = new Set<THREE.Object3D>([silhouetteEdges, staticEdges]);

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
		const stretched = Math.abs(spiralStretch) > 1e-5;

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
						silRibbonPx.setXYZ(segCount, data.segmentPx[i], data.segmentPx[i], 0);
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
			silRibbonPx.needsUpdate = true;
		}
	};

	const Y_AXIS = new THREE.Vector3(0, 1, 0);
	// Scroll slightly past the end of the spiral so the hand finishes its full snap right at the end.
	const spiralEndAngle = Math.max(Math.max(0, COIL_CONFIG.turns - 1) * Math.PI * 2, ribbonEndAngle);
	const POST_SPIRAL_SCROLL = 1.8;
	const maxScrollAngle = spiralEndAngle + POST_SPIRAL_SCROLL;
	// Begin sliding up right as DVD2 enters view so fingertips rise immediately over the bottom edge.
	// HIDE-ALL-PROJECTS: while DVD2 also fills PH4's room, the hand still starts where it does at DVD2's own width, so its
	// timing doesn't change. To revert, drop the DVD2_EXTRA_PX term.
	const handSlideStartAngle = flipDotsSectionStartAngle + DVD2_EXTRA_PX / RIBBON_PX_PER_RAD - 0.6;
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
	const HAND_FACING_BEFORE_SPIRAL_END = 0.25; // scroll angle, rad
	const HAND_CLOSE_IN_SCROLL = 1.0;
	// The turn (frames 0 -> 22) runs from the hand's first appearance to facing you. The footage doesn't turn evenly:
	// frames 0..12 barely move, 12..22 swing round 2-3x as fast. So each frame is placed by its share of the whole pose
	// change up to it (RMSE between neighbouring frames of hand-cutout-sheet.png, summed): the turn goes at a steady rate.
	const handFacingAngle = spiralEndAngle - HAND_FACING_BEFORE_SPIRAL_END;
	const HAND_TURN_PROGRESS = [
		0, 0.024, 0.044, 0.07, 0.097, 0.126, 0.149, 0.168, 0.203, 0.231, 0.268, 0.298, 0.338, 0.392, 0.446, 0.514, 0.586,
		0.638, 0.695, 0.772, 0.851, 0.928, 1,
	] as const;
	const handFrameKeys: ReadonlyArray<readonly [angle: number, frame: number]> = [
		...HAND_TURN_PROGRESS.map((p, frame) => [THREE.MathUtils.lerp(handSlideStartAngle, handFacingAngle, p), frame] as const),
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

	let renderScale = 1;
	const pacer = new FramePacer((scale) => {
		renderScale = scale;
		const { width, height } = getViewportSize();
		renderer.setPixelRatio(renderPixelRatio(width, height, scale));
		placeEndingLabel();
		needsRender = true;
	});
	const onResize = () => {
		const { width, height } = getViewportSize();
		camera.aspect = width / height;
		camera.updateProjectionMatrix();
		orbit?.resize(camera.aspect);
		renderer.setPixelRatio(renderPixelRatio(width, height, renderScale));
		renderer.setSize(width, height, false);
		edgeMaterial.resolution.set(width, height);
		if (!orbit) {
			frameCoil();
			if (shelfPosed) Object.assign(restingClip, { near: camera.near, far: camera.far });
		}
		if (introPhase !== 'done') sendIntroCamera();
		camera.updateMatrixWorld();
		projectsShelfLenis?.resize();
		syncProjectPortals();
		stripeDivider.setScrollAngle(currentScrollAngle, camera, arrowsScrollActive);
		placeEndingLabel();
		// The corner wordmark is sized for the 1498x895 Figma frame (166:2253) and shrinks with smaller screens.
		const wordmarkScale = Math.max(0.6, Math.min(1, window.innerWidth / 1498, window.innerHeight / 895));
		siteWordmarkCornerEl?.style.setProperty('--wordmark-scale', String(wordmarkScale));
		requestRender();
	};
	window.addEventListener('resize', onResize);
	const resizeObserver = new ResizeObserver(onResize);
	resizeObserver.observe(canvas);

	const scrollOffset = new THREE.Vector3();

	/** The All Projects view keeps the nav's highlight on it wherever the coil was scrolled. */
	let allProjectsOpen = false;

	const scrollToAngle = (angle: number) => {
		swipeVelocity = 0;
		clearTap();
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
	// At the start view the near end of DVD3 is about 245 ribbon px from centre; ramp to peak at the end of scroll.
	const dvd3Section = dvd3SectionPx(data.outwardSampler, COIL_CONFIG.faceHeight);
	const dvd3LeadPx = 245;
	const dvd3Span = {
		start: angleAtRibbonPosition(dvd3Section.left - dvd3LeadPx),
		end: maxScrollAngle,
	};
	const dvd3RecolorEnd = angleAtRibbonPosition(dvd3Section.left + 120);
	const ph3Card = (id: string, leftInPh3: number) => ({
		id,
		angle: angleAtRibbonPosition(PH3_SECTION_PX.left + leftInPh3 + PH3_CARD_WIDTH_PX / 2),
		...ribbonSpan(PH3_SECTION_PX.left + leftInPh3, PH3_CARD_WIDTH_PX),
	});
	const hackClubNav = ph3Card('hackclub', HACK_CLUB_LEFT_PX);
	const purdueHackersNav = ph3Card('purduehackers', PURDUE_HACKERS_LEFT_PX);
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
					// HIDE-ALL-PROJECTS: to revert, always list it.
					...(SHOW_ALL_PROJECTS ? [{ id: 'more', ...ribbonSpan(PH4_SECTION_PX.left, PH4_SECTION_PX.width) }] : []),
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
				else setShelfOpen(!shelfOpen);
			},
			beforeJump: () => {
				closeAllProjects();
				setShelfOpen(false, false);
			},
		},
	);
	/** Each Work card fills in as it approaches the camera, or as the coil goes to its place beside the All Projects list. */
	const syncWorkCards = () => {
		const morph = (center: number) =>
			Math.max(shelfProgress, THREE.MathUtils.smoothstep(currentScrollAngle, center - 0.9, center + 0.06));
		ph3Cards.setMorphs(morph(hackClubNav.angle), morph(purdueHackersNav.angle));
	};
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

	/** Scrolls by hand, by wheel or finger. */
	const scrollBy = (angle: number) => {
		// Clamp between 0 (top 2 rings) and maxScrollAngle (bottom ring rises into frame)
		const nextAngle = THREE.MathUtils.clamp(targetScrollAngle + angle, 0, maxScrollAngle);
		if (nextAngle !== targetScrollAngle) {
			lastWheelTime = performance.now();
			scrollHint.acknowledgeScroll(lastWheelTime);
			sectionNav.cancelJump();
			if (shelfTween) shelfTween.toAngle = null;
		}
		targetScrollAngle = nextAngle;
		scheduleFrame();
	};

	// A finger scrolls the coil, up or to the left for further along it, whichever way it sets off. Let go, it glides on.
	const SWIPE_SLOP_PX = 8;
	const SWIPE_RAD_PER_PX = 0.005;
	/** How long the glide takes to lose about two thirds of its speed. */
	const SWIPE_GLIDE_MS = 325;
	/** Slower than this, in radians per ms, the glide is over. */
	const SWIPE_STILL = 0.00002;
	/** Held still for this long before letting go, it doesn't glide. */
	const SWIPE_REST_MS = 80;
	let swipe: { id: number; axis: 'x' | 'y' | null; x: number; y: number; at: number; velocity: number } | null = null;
	/** The glide's speed, in radians per ms. */
	let swipeVelocity = 0;
	const canSwipe = () => !orbit && introPhase === 'done' && !caseTransition.active && !allProjectsOpen && !shelfOpen;
	/** Takes hold of the coil. Returns whether that stopped it gliding, in which case the touch isn't a tap on it. */
	const startSwipe = (e: PointerEvent) => {
		if (!e.isPrimary || !canSwipe()) return false;
		const wasGliding = swipeVelocity !== 0;
		swipeVelocity = 0;
		if (wasGliding) targetScrollAngle = currentScrollAngle;
		swipe = { id: e.pointerId, axis: null, x: e.clientX, y: e.clientY, at: e.timeStamp, velocity: 0 };
		return wasGliding;
	};
	const moveSwipe = (e: PointerEvent) => {
		if (swipe?.id !== e.pointerId) return;
		if (!canSwipe()) {
			swipe = null;
			return;
		}
		const dx = e.clientX - swipe.x;
		const dy = e.clientY - swipe.y;
		if (!swipe.axis) {
			if (Math.hypot(dx, dy) < SWIPE_SLOP_PX) return;
			swipe.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
			// It is no tap any more.
			pointerDownPos = null;
			clearTap();
		} else {
			const step = -(swipe.axis === 'x' ? dx : dy) * SWIPE_RAD_PER_PX;
			const ms = Math.max(1, e.timeStamp - swipe.at);
			swipe.velocity = THREE.MathUtils.lerp(step / ms, swipe.velocity, Math.exp(-ms / 30));
			scrollBy(step);
		}
		swipe.x = e.clientX;
		swipe.y = e.clientY;
		swipe.at = e.timeStamp;
	};
	const endSwipe = (e: PointerEvent, glides: boolean) => {
		if (swipe?.id !== e.pointerId) return;
		if (glides && swipe.axis && !reducedMotion && e.timeStamp - swipe.at < SWIPE_REST_MS) swipeVelocity = swipe.velocity;
		swipe = null;
		scheduleFrame();
	};
	const glideSwipe = (dt: number) => {
		if (swipeVelocity === 0) return;
		const ms = dt * 1000;
		if (Math.abs(swipeVelocity) < SWIPE_STILL || !canSwipe()) {
			swipeVelocity = 0;
			return;
		}
		scrollBy(swipeVelocity * ms);
		swipeVelocity *= Math.exp(-ms / SWIPE_GLIDE_MS);
		if (targetScrollAngle === 0 || targetScrollAngle === maxScrollAngle) swipeVelocity = 0;
	};

	const onWheel = (e: WheelEvent) => {
		// The case study scrolls on its own.
		if (caseTransition.active) return;
		if (introPhase !== 'done' || !sitePrepared) {
			e.preventDefault();
			return;
		}
		// The All Projects views scroll on their own (Lenis handles the shelf); the coil isn't there to turn.
		if (allProjectsOpen) return;
		if (shelfOpen) {
			scheduleFrame();
			return;
		}
		e.preventDefault();
		let delta = e.deltaY;
		if (e.deltaMode === WheelEvent.DOM_DELTA_LINE) delta *= 16;
		else if (e.deltaMode === WheelEvent.DOM_DELTA_PAGE)
			delta *= window.innerHeight;
		swipeVelocity = 0;
		scrollBy(delta * 0.00375);
	};
	if (!orbit) window.addEventListener('wheel', onWheel, { passive: false });

	const occluders: THREE.Object3D[] = [outwardMesh, otherFacesMesh];

	let pointerDownPos: { x: number; y: number } | null = null;
	let lastPointerPos: Point | null = null;
	let suppressHoverUntilMove: { x: number; y: number } | null = null;

	let labelOnProject = false;
	let copiedUntil = 0;

	let activeProjectId: ProjectId | null = null;
	const updateLabel = (name: string | null, x = 0, y = 0, onProject = false) => {
		if (name) labelOnProject = onProject;
		labelTooltip.update(name ? { name } : null, { x, y });
	};

	// The ending's contact icons are HTML over the canvas, so they show PH2's sticker label ("X ↗") themselves.
	const endingIcons = endingContact.querySelectorAll<HTMLElement>('.ending-icon');
	let endingIconHovered = false;
	const onEndingIconMove = (e: PointerEvent) => {
		endingIconHovered = true;
		updateLabel(
			`${(e.currentTarget as HTMLElement).dataset.label} ↗`,
			e.clientX,
			e.clientY,
		);
	};
	const onEndingIconLeave = () => {
		endingIconHovered = false;
		updateLabel(null);
	};
	for (const icon of endingIcons) {
		icon.addEventListener('pointerenter', onEndingIconMove);
		icon.addEventListener('pointermove', onEndingIconMove);
		icon.addEventListener('pointerleave', onEndingIconLeave);
	}

	ph3Papers.onCopy = () => {
		copiedUntil = performance.now() + 1400;
		updateLabel('Copied ✓', lastPointerPos?.x ?? 0, lastPointerPos?.y ?? 0);
		window.setTimeout(() => {
			if (labelTooltip.shown === 'Copied ✓') updateLabel(null);
		}, 1400);
	};

	const updateActiveProject = (projectId: ProjectId | null) => {
		if (projectId && !activeProjectId) {
			workTooltip.hide();
			dvd2?.clearHover();
			ph4Portal.setHover(null);
			ph4Footer?.setHover(false);
		}
		activeProjectId = projectId;
	};

	const onPointerDown = (e: PointerEvent) => {
		// A finger always scrolls: what the mouse drags on the coil would be in its way.
		if (e.pointerType === 'touch') {
			if (!e.isPrimary) return;
			pointerDownPos = startSwipe(e) ? null : { x: e.clientX, y: e.clientY };
			return;
		}
		if (
			stripeDivider.handlePointerDown(e, canvas, camera, occluders)
		) {
			updateLabel(null);
			workTooltip.hide();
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

	let pendingHover: Point | null = null;
	/**
	 * The project or Work card a tap has hovered: the coil turns it to the front, its portal and tooltip show, and another
	 * tap on it opens it. `middle` is where it is on the ribbon.
	 */
	let tapped: {
		project: (typeof projectPortals)[number] | null;
		card: ReturnType<typeof ph3Cards.cardAt>;
		middle: THREE.Vector3;
	} | null = null;
	const tapPoint = new THREE.Vector3();
	/** Keeps the pointer on what was tapped as the coil turns. */
	const followTapped = () => {
		if (!tapped) return;
		const { width, height } = getViewportSize();
		const heightAt = (offset: number) => {
			tapPoint.copy(tapped!.middle);
			tapPoint.y += offset;
			return ((1 - tapPoint.applyMatrix4(helixGroup.matrixWorld).project(camera).y) / 2) * height;
		};
		const half = COIL_CONFIG.faceHeight / 2;
		const header = (SECTION_HEADER_PX.extraTop * COIL_CONFIG.faceHeight) / RIBBON_HEIGHT_PX;
		const clearOf = tapped.card ? { top: heightAt(half + header), bottom: heightAt(-half) } : undefined;
		const y = heightAt(0);
		lastPointerPos = { x: ((tapPoint.x + 1) / 2) * width, y, touch: true, clearOf };
		pendingHover = lastPointerPos;
	};
	const clearTap = () => {
		if (tapped === null) return;
		tapped = null;
		clearHover();
	};
	/** Hovers the project or Work card tapped, or opens it if it already was. Returns whether there was one. */
	const tapProjectOrCard = (e: PointerEvent, ...hitArgs: Parameters<RibbonProjectOverlay['hitTest']>) => {
		// An open portal reaches over its neighbours, so it goes first.
		const project = hoveredPortal && portalCovers(hoveredPortal, e.clientX, e.clientY) ? hoveredPortal : projectAt(...hitArgs);
		const card = project ? null : ph3Cards.cardAt(...hitArgs);
		const id = project?.id ?? card?.id;
		if (!id) {
			clearTap();
			return false;
		}
		if (id !== (tapped?.project ?? tapped?.card)?.id) {
			// Turns it to the front as the nav does, which also lets go of what was tapped before.
			sectionNav.go(id);
			const cardLeft = card && PH3_SECTION_PX.left + (card.id === 'hackclub' ? HACK_CLUB_LEFT_PX : PURDUE_HACKERS_LEFT_PX);
			const middlePx = project?.centerPx ?? cardLeft! + PH3_CARD_WIDTH_PX / 2;
			tapped = { project: project ?? null, card, middle: ribbonFacePoint(middlePx) };
			suppressHoverUntilMove = null;
			followTapped();
			scheduleFrame();
		} else if (project) {
			openProject(project.id, e);
		} else {
			ph3Cards.handleClick(...hitArgs);
			clearTap();
		}
		return true;
	};
	const onPointerMove = (e: PointerEvent) => {
		if (e.pointerType === 'touch') {
			moveSwipe(e);
			return;
		}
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
			scheduleFrame();
		} else if (lastPointerPos) {
			// With a button held what is hovered stays as it is, but its tooltip still goes along with the pointer.
			lastPointerPos = { x: e.clientX, y: e.clientY };
			scheduleFrame();
		}
	};

	const onPointerUp = (e: PointerEvent) => {
		endSwipe(e, true);
		if (e.pointerType === 'touch' && !e.isPrimary) return;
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
		if (dist < (e.pointerType === 'touch' ? SWIPE_SLOP_PX : 5)) {
			const clickArgs = [e.clientX, e.clientY, canvas, camera, occluders] as const;
			if (e.button === 0 && activeProjectId === null && ph4Footer?.hitTest(...clickArgs)) {
				if (projectsViewEl) openAllProjects();
				else setShelfOpen(!shelfOpen);
				return;
			}
			if (shelfOpen || shelfProgress > 0) return;
			if (e.pointerType === 'touch' && tapProjectOrCard(e, ...clickArgs)) return;
			if (
				(hoveredPortal && portalCovers(hoveredPortal, e.clientX, e.clientY) || ph4Portal.covers(e.clientX, e.clientY) || !socialStickers.handleClick(...clickArgs)) &&
				!clickProject(e, ...clickArgs) &&
				(e.button !== 0 || !ph3Papers.handleClick(...clickArgs)) &&
				!ph3Cards.handleClick(...clickArgs) &&
				(e.button !== 0 || !ph6.handleClick(...clickArgs))
			) {
				htmlRibbon?.handleClick(...clickArgs);
			}
		}
	};

	const onPointerCancel = (e: PointerEvent) => {
		endSwipe(e, false);
		stripeDivider.handlePointerRelease(e.pointerId, canvas);
		flipDots.handlePointerRelease(e.pointerId, canvas);
		ph6.handlePointerRelease(e.pointerId, canvas);
		pointerDownPos = null;
		canvas.style.cursor = '';
	};

	const onPointerLeave = (e: PointerEvent) => {
		// A finger leaves as it lifts, but what it tapped stays hovered.
		if (e.pointerType === 'touch' || stripeDivider.isHeld || ph6.isBlockHeld) return;
		clearHover();
	};
	const clearHover = () => {
		pendingHover = null;
		lastPointerPos = null;
		endingAnim.clearHover();
		ph6.clearHover();
		wordmarkWave.clearHover();
		socialStickers.clearHover();
		hoveredPortal = null;
		needsRender = true;
		ph3Papers.clearHover();
		updateLabel(null);
		workTooltip.hide();
		ph4Portal.setHover(null);
		dvd2?.clearHover();
		ph4Footer?.setHover(false);
		htmlRibbon?.handlePointerLeave();
		canvas.style.cursor = '';
	};

	// Orbiting, dragging moves the camera and nothing on the coil reacts to the pointer.
	if (!orbit) {
		canvas.addEventListener('pointerdown', onPointerDown);
		canvas.addEventListener('pointermove', onPointerMove);
		canvas.addEventListener('pointerup', onPointerUp);
		canvas.addEventListener('pointercancel', onPointerCancel);
		canvas.addEventListener('pointerleave', onPointerLeave);
	}
	const frustum = new THREE.Frustum();
	const projScreenMatrix = new THREE.Matrix4();

	const onVisibilityChange = () => {
		if (document.hidden) {
			if (rafId !== null) cancelAnimationFrame(rafId);
			rafId = null;
			lastFrameTime = null;
			pacer.pause();
		} else {
			requestRender();
		}
	};
	document.addEventListener('visibilitychange', onVisibilityChange);

	const facePoint = new THREE.Vector3();
	const faceNdc = new THREE.Vector3();
	/**
	 * Whether any of a section's front is really in view: on screen, and turned toward the camera rather than round the
	 * back of the coil. Sections wrap so far around that their bounding spheres alone are in the frustum almost anywhere.
	 */
	const facesCamera = (mesh: THREE.Mesh) => {
		if (!frustum.intersectsObject(mesh)) return false;
		// The coil is stretching or turning away: its sections no longer sit where the azimuths below assume.
		if (coilAway()) return true;
		const position = mesh.geometry.getAttribute('position');
		const stride = Math.max(1, Math.floor(position.count / 200));
		for (let i = 0; i < position.count; i += stride) {
			facePoint.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
			const toward =
				(camera.position.x - facePoint.x) * facePoint.x + (camera.position.z - facePoint.z) * facePoint.z;
			// Slack on both tests covers the gaps between sampled points, and whatever stands proud of the ribbon.
			if (toward < -4) continue;
			faceNdc.copy(facePoint).applyMatrix4(projScreenMatrix);
			if (Math.abs(faceNdc.x) < 1.15 && Math.abs(faceNdc.y) < 1.5 && Math.abs(faceNdc.z) < 1) return true;
		}
		return false;
	};
	const papersFaceCamera = () => {
		let shown = false;
		ph3Papers.group.traverseVisible((object) => {
			if (!shown && object instanceof THREE.Mesh) shown = facesCamera(object);
		});
		return shown;
	};

	let lastFrameTime: number | null = null;
	let lastPapersScrollAngle = currentScrollAngle;
	let waveVisible = true;
	let headlineVisible = true;
	let arrowsVisible = true;
	let workVisible = false;
	let papersVisible = false;
	let projectsVisible = false;
	let aboutVisible = false;
	let footerVisible = false;
	let stripesVisible = false;
	let dvd2Visible = false;
	let flipDotsVisible = false;
	/** Shown on any turn of the coil, not just the front one. */
	let flipDotsFacing = false;
	let ph5OnScreen = false;
	let ph7Visible = false;
	let ph8Visible = false;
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
	const coilAway = () => orbit !== null || screwAngle !== 0 || screwTween !== null || shelfOpen || shelfProgress > 0;
	/** Orbiting, the turns can be spread evenly. */
	function stretchOffsetY(cy: number, stretch: number) {
		return stretch * cy;
	}
	function syncHelixY() {
		// The part of the ribbon in front stays where it is as the turns spread.
		const focusCenterY = topCenterY - currentScrollAngle * pitchPerRad;
		helixGroup.position.y = screwAngle * pitchPerRad - stretchOffsetY(focusCenterY, spiralStretch);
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
		// What it is about is on the coil, so it goes when that does.
		workTooltip.hide();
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
	// "All Projects" shrinks and turns the coil into its place beside the list, which fades in. Back takes it back.
	const SHELF_OPEN_MS = 1000;
	const SHELF_CLOSE_MS = 900;
	const easeOutCubic = (u: number) => 1 - (1 - u) ** 3;
	const easeOutQuart = (u: number) => 1 - (1 - u) ** 4;
	let shelfTween: { from: number; fromCoil: number; fromTurn: number; fromAngle: number; toAngle: number | null; start: number; ms: number } | null = null;
	function stepScrollAngleDirect(nextAngle: number) {
		const step = nextAngle - currentScrollAngle;
		if (Math.abs(step) <= 1e-7) return;
		currentScrollAngle = nextAngle;
		targetScrollAngle = nextAngle;
		if (!orbit) {
			const dyScroll = -step * pitchPerRad;
			scrollOffset.subVectors(camera.position, controls.target);
			scrollOffset.applyAxisAngle(Y_AXIS, step * scrollDirSign);
			controls.target.y += dyScroll;
			camera.position.copy(controls.target).add(scrollOffset);
			camera.lookAt(controls.target);
			syncCloseUp();
		}
		updateSectionNav();
		wordmarkWave.setScrollAngle(currentScrollAngle);
		headlineDotMatrix.setScrollAngle(currentScrollAngle);
		ph2Arrows.setJoinProgress(headlineDotMatrix.joinProgress);
		if (headlineDotMatrix.showsArrows) {
			headlineDotMatrix.syncMarquee(marqueeClock);
		}
		syncWorkCards();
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
		syncHelixY();
		lastSilHash = -1;
	}
	/** Where the coil was scrolled to before the list opened, if that had to change. */
	let shelfReturnAngle: number | null = null;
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
	function setShelfOpen(open: boolean, restoreAngle = true) {
		if (shelfOpen === open) return;
		shelfOpen = open;
		let toAngle: number | null = null;
		if (open) {
			// The hand and the black ending are no part of the list, so the coil is scrolled back to before them.
			if (currentScrollAngle > handSlideStartAngle) {
				shelfReturnAngle ??= currentScrollAngle;
				toAngle = handSlideStartAngle;
			}
			targetScrollAngle = currentScrollAngle;
		} else {
			if (restoreAngle) {
				toAngle = shelfReturnAngle;
				targetScrollAngle = currentScrollAngle;
			}
			shelfReturnAngle = null;
		}
		if (reducedMotion) {
			if (toAngle !== null) stepScrollAngleDirect(toAngle);
			shelfProgress = shelfCoilProgress = shelfCoilTurn = open ? 1 : 0;
			syncShelfPose();
		} else {
			// Turned around midway, it takes as much less time as it has less far to go.
			const to = open ? 1 : 0;
			const left = Math.max(...[shelfProgress, shelfCoilProgress, shelfCoilTurn].map((at) => Math.abs(to - at)));
			shelfTween = {
				from: shelfProgress,
				fromCoil: shelfCoilProgress,
				fromTurn: shelfCoilTurn,
				fromAngle: currentScrollAngle,
				toAngle,
				start: performance.now(),
				ms: (open ? SHELF_OPEN_MS : SHELF_CLOSE_MS) * Math.max(0.4, left),
			};
		}
		document.body.toggleAttribute('data-projects', open);
		if (open) {
			suppressHoverUntilMove = null;
			workTooltip.hide();
			updateActiveProject(null);
			ph4Portal.setHover(null);
			updateLabel(null);
			dvd2?.clearHover();
			socialStickers.clearHover();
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
			workTooltip.hide();
			updateLabel(null);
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
		updateSectionNav();
		requestRender();
	}
	function updateShelf(now: number) {
		if (!shelfTween) return false;
		const { from, fromCoil, fromTurn, fromAngle, toAngle, start, ms } = shelfTween;
		const u = THREE.MathUtils.clamp((now - start) / ms, 0, 1);
		const eased = u >= 1 ? 1 : easeSettle(u);
		if (toAngle !== null) stepScrollAngleDirect(THREE.MathUtils.lerp(fromAngle, toAngle, eased));
		const to = shelfOpen ? 1 : 0;
		shelfProgress = THREE.MathUtils.lerp(from, to, eased);
		shelfCoilProgress = THREE.MathUtils.lerp(fromCoil, to, easeOutQuart(u));
		shelfCoilTurn = THREE.MathUtils.lerp(fromTurn, to, easeOutCubic(u));
		if (lastPointerPos && !suppressHoverUntilMove) pendingHover = lastPointerPos;
		if (u >= 1) shelfTween = null;
		return true;
	}
	/** Of the pencil lines, in CSS px, by how large the coil is drawn. */
	const PENCIL_WIDTH = 2.4;
	/** The drawing is drawn afresh this many times a second. */
	const PENCIL_FPS = 8;
	const shelfPageColor = new THREE.Color('#f2f2f2');
	const restingClip = { near: camera.near, far: camera.far };
	let shelfPosed = false;
	let pencilWidth = PENCIL_WIDTH;
	/** Puts the coil and what is behind it where `shelfProgress` has them. */
	function syncShelfPose() {
		if (orbit || (shelfProgress === 0 && !shelfPosed)) return;
		if (!shelfPosed) Object.assign(restingClip, { near: camera.near, far: camera.far });
		shelfPosed = shelfProgress > 0;
		let { near, far } = restingClip;
		if (shelfPosed && projectsShelfCoilEl) {
			const pose = projectsPose.update(camera, shelfCoilProgress, shelfCoilTurn, projectsShelfCoilEl.getBoundingClientRect(), getViewportSize());
			edgeMaterial.linewidth = EDGE_WIDTH * pose.shotScale;
			pencilWidth = PENCIL_WIDTH * pose.shotScale;
			// The artwork lies so close to the ribbon that a loose depth range makes it flicker from further off. The hand,
			// still on its way down, is nearer than the coil.
			if (!handMesh.visible) ({ near, far } = pose);
		} else {
			projectsPose.reset();
			edgeMaterial.linewidth = EDGE_WIDTH;
		}
		camera.near = near;
		camera.far = far;
		camera.updateProjectionMatrix();
		pencilMix = THREE.MathUtils.smoothstep(shelfProgress, 0.1, 0.95);
		whiteBg.set(0xffffff).lerp(shelfPageColor, shelfProgress);
		const { width, height } = getViewportSize();
		pencilCoil?.set(pencilWidth, pencilFrame, width, height, whiteBg);
		curvedBackground.setPageColor(whiteBg);
		curvedBackground.setDotStrength(1 - shelfProgress);
		curvedBackground.mesh.visible = shelfProgress < 1;
		syncWorkCards();
		needsRender = true;
	}
	const onMoreProjectsClick = () => {
		if (projectsViewEl) openAllProjects();
		else setShelfOpen(!shelfOpen);
	};
	if (projectsViewEl) {
		projectsBackEl?.addEventListener('click', closeAllProjects);
	}
	const onProjectsShelfBackClick = (e: MouseEvent) => {
		lastPointerPos = { x: e.clientX, y: e.clientY };
		setShelfOpen(false);
	};
	projectsShelfBackEl?.addEventListener('click', onProjectsShelfBackClick);
	// Beside the list, the coil can be dragged round.
	let coilDrag: { id: number; x: number; y: number } | null = null;
	const onCoilDragStart = (e: PointerEvent) => {
		if (!projectsShelfCoilEl || coilDrag || e.button !== 0) return;
		projectsShelfCoilEl.setPointerCapture(e.pointerId);
		coilDrag = { id: e.pointerId, x: e.clientX, y: e.clientY };
		projectsPose.grab();
	};
	const onCoilDrag = (e: PointerEvent) => {
		if (!projectsShelfCoilEl || coilDrag?.id !== e.pointerId) return;
		projectsPose.drag(e.clientX - coilDrag.x, e.clientY - coilDrag.y, projectsShelfCoilEl.clientWidth);
		coilDrag.x = e.clientX;
		coilDrag.y = e.clientY;
		requestRender();
	};
	const onCoilDragEnd = (e: PointerEvent) => {
		if (coilDrag?.id !== e.pointerId) return;
		coilDrag = null;
		if (!reducedMotion) projectsPose.letGo();
		requestRender();
	};
	projectsShelfCoilEl?.addEventListener('pointerdown', onCoilDragStart);
	projectsShelfCoilEl?.addEventListener('pointermove', onCoilDrag);
	projectsShelfCoilEl?.addEventListener('lostpointercapture', onCoilDragEnd);
	// On small screens the coil's place scrolls along with the list.
	projectsShelfEl?.addEventListener('scroll', requestRender, { passive: true });
	moreProjectsLink?.addEventListener('click', onMoreProjectsClick);
	/** Where the mouse is, also over a case study. */
	let lastMouse: { x: number; y: number } | null = null;
	const trackPointer = (event: PointerEvent) => {
		// From here rather than the canvas, so tooltips also keep up with a button held, and while they fade out over the page.
		// A finger's stay with what was tapped.
		if (event.pointerType !== 'touch') for (const tooltip of tooltips) tooltip.move({ x: event.clientX, y: event.clientY });
		lastMouse = event.pointerType === 'mouse' ? { x: event.clientX, y: event.clientY } : null;
	};
	window.addEventListener('pointermove', trackPointer, true);
	const onProjectsKey = (e: KeyboardEvent) => {
		if (e.key === 'Escape') {
			if (caseTransition.active) {
				caseTransition.close();
				return;
			}
			if (allProjectsOpen) closeAllProjects();
			if (shelfOpen) setShelfOpen(false);
		}
	};
	window.addEventListener('keydown', onProjectsKey);
	introDots.onReadyToOpen((startRise) => {
		if (introPhase !== 'covered') return;
		introPhase = 'opening';
		document.body.setAttribute('data-intro', 'opening');
		introDots.markPlayed();
		introOpenedAt = performance.now();
		showSiteWordmark();
		if (!reducedMotion) introClimb = { startRise, startedAt: introOpenedAt - OPEN_AT_MS };
		introDots.post({ type: 'open', ms: reducedMotion ? 0 : INTRO_OPEN_MS });
		scheduleFrame();
	});
	function updateIntro() {
		if (introPhase !== 'opening') return false;
		// By the clock rather than the frame's time, as the dots are.
		const elapsed = performance.now() - introOpenedAt;
		const opened = reducedMotion || elapsed >= INTRO_OPEN_MS;
		if (opened) {
			introPhase = 'done';
			introDots.remove();
			document.body.removeAttribute('data-intro');
		}
		if (opened || elapsed >= BANNER_OPENS_AT_MS) wordmarkWave.holdOpening = false;
		return true;
	}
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

	let orbitPaused = false;
	/** How far the ribbon goes out from the coil's axis, and up or down from its middle. */
	const coilExtent = data.rings.flat().reduce(
		(extent, { x, y, z }) => ({ out: Math.max(extent.out, Math.hypot(x, z)), up: Math.max(extent.up, Math.abs(y)) }),
		{ out: 0, up: 0 },
	);
	/** Room for what stands off the ribbon: stickers, papers, raised sections. */
	const COIL_EXTENT_SLACK = 1.5;
	const setOrbitSpiral = (rig: OrbitRig, { position, spin, spread, lineWidth, ...coil }: OrbitSpiral) => {
		const angle = THREE.MathUtils.clamp(position, 0, 1) * spiralEndAngle;
		stepScrollAngleDirect(angle);
		stripeDivider.setScrollAngle(currentScrollAngle, camera);
		// Both Work cards are filled in, wherever they are seen from.
		ph3Cards.setMorphs(1, 1);
		if (spread !== spiralStretch) setSpiralStretch(spread);
		setScrewAngle(angle);
		helixGroup.rotation.y += THREE.MathUtils.degToRad(spin);
		helixGroup.updateMatrixWorld();
		edgeMaterial.linewidth = lineWidth;
		rig.setCoilReach(Math.hypot(
			coilExtent.out + COIL_EXTENT_SLACK,
			coilExtent.up * (1 + Math.abs(spread)) + Math.abs(helixGroup.position.y) + COIL_EXTENT_SLACK,
		));
		rig.setCoil(coil);
	};
	let orbitBackground: OrbitBackground | null = null;
	const orbitDotColor = new THREE.Color();
	const showOrbitBackground = ({ dots, dotColors, dotColor, dotStrength, pageColor, transparent }: OrbitBackground) => {
		whiteBg.set(pageColor);
		scene.background = transparent ? null : whiteBg;
		renderer.setClearColor(0xffffff, transparent ? 0 : 1);
		curvedBackground.mesh.visible = dots && !transparent;
		curvedBackground.setPageColor(whiteBg);
		curvedBackground.setDotColors(dotColors, orbitDotColor.set(dotColor), dotStrength);
	};
	const setOrbitBackground = (background: OrbitBackground) => {
		orbitBackground = background;
		showOrbitBackground(background);
		requestRender();
	};
	/** Draws the shot at its own size, over the canvas for a moment, and copies it off before the page is next painted. */
	const captureOrbit = (rig: OrbitRig, scale: number, subject: OrbitSubject) => {
		const { width, height } = getViewportSize();
		const gl = renderer.getContext();
		const largest = Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), gl.getParameter(gl.MAX_TEXTURE_SIZE));
		renderer.setPixelRatio(Math.min(scale, largest / Math.max(width, height)));
		renderer.setSize(width, height, false);
		if (orbitBackground && subject !== 'shot') {
			showOrbitBackground({ ...orbitBackground, dots: true, transparent: subject === 'spiral' });
			rig.coil.visible = subject === 'spiral';
		}
		renderView();
		const image = new Promise<Blob>((resolve, reject) => {
			canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The shot could not be drawn'))), 'image/png');
		});
		renderer.setPixelRatio(renderPixelRatio(width, height, renderScale));
		renderer.setSize(width, height, false);
		rig.coil.visible = true;
		if (orbitBackground) showOrbitBackground(orbitBackground);
		renderView();
		return image;
	};
	const syncBackground = () => {
		if (orbit) orbit.backdropCamera.updateMatrixWorld();
		curvedBackground.held = shelfPosed;
		curvedBackground.syncCamera(
			orbit?.backdropCamera ?? (shelfPosed ? projectsPose.flying : camera),
			orbit?.backdropTarget ?? controls.target,
			currentScrollAngle / Math.max(0.001, spiralEndAngle),
			orbit ? 0 : dotClearAtAngle(currentScrollAngle),
			wordmarkWave.activePaletteIndex,
		);
	};

	function animate(now: number) {
		rafId = null;
		// Everything steps by elapsed time, so skipping frames only lowers the frame rate, not the motion.
		if (!pacer.tick(now, document.hasFocus(), introPhase === 'done' && siteLoaded)) {
			scheduleFrame();
			return;
		}
		const elapsedSeconds = lastFrameTime === null ? 1 / 60 : (now - lastFrameTime) / 1000;
		const dt = Math.min(elapsedSeconds, 0.05);
		lastFrameTime = now;
		const orbitMoving = orbit?.update() ?? false;
		if (orbit && orbitPaused && siteLoaded) {
			needsRender = false;
			updateSilhouetteEdges();
			syncBackground();
			renderView();
			if (orbitMoving) scheduleFrame();
			else {
				lastFrameTime = null;
				pacer.pause();
			}
			return;
		}
		if (orbitMoving) needsRender = true;
		glideSwipe(dt);
		const diff = shelfTween !== null && shelfTween.toAngle !== null ? 0 : targetScrollAngle - currentScrollAngle;
		let scrolledThisFrame = false;
		let scrollRadPerSec = 0;
		if (Math.abs(diff) > 1e-6) {
			scrolledThisFrame = true;
			const step = Math.abs(diff) > 1e-4 ? diff * (1 - Math.pow(0.88, dt * 60)) : diff;
			currentScrollAngle += step;
			scrollRadPerSec = step / dt;
			updateSectionNav();
			wordmarkWave.setScrollAngle(currentScrollAngle);
			headlineDotMatrix.setScrollAngle(currentScrollAngle);
			ph2Arrows.setJoinProgress(headlineDotMatrix.joinProgress);
			if (headlineDotMatrix.showsArrows) {
				headlineDotMatrix.syncMarquee(marqueeClock);
			}
			syncWorkCards();
			const dyScroll = -step * pitchPerRad;

			scrollOffset.subVectors(camera.position, controls.target);
			scrollOffset.applyAxisAngle(Y_AXIS, step * scrollDirSign);
			controls.target.y += dyScroll;
			camera.position.copy(controls.target).add(scrollOffset);
			camera.lookAt(controls.target);
			syncCloseUp();
			if (lastPointerPos) {
				pendingHover = lastPointerPos;
			}
			needsRender = true;
		}

		if (controls.autoRotate) {
			controls.update(dt);
			needsRender = true;
		}
		if (updateIntro() || introClimb) needsRender = true;
		if (updatePrepare(now)) needsRender = true;
		const lastCase = caseTransition.active;
		if (caseTransition.update(dt)) needsRender = true;
		// Back from a case study, whatever the mouse is over by now is hovered again.
		if (lastCase && !caseTransition.active && lastMouse) pendingHover = lastPointerPos = lastMouse;
		if (updateCoilScrew(now)) needsRender = true;
		if (updateShelf(now)) needsRender = true;
		const coilGliding = projectsPose.glide(dt);
		if (coilGliding) needsRender = true;
		const pencilMoving = pencilMix > 0 && !reducedMotion;
		const nextPencilFrame = Math.floor((now / 1000) * PENCIL_FPS) % 1000;
		if (pencilMoving && nextPencilFrame !== pencilFrame) {
			pencilFrame = nextPencilFrame;
			needsRender = true;
		}
		if (coilAway()) hoveredPortal = null;
		const portalsMoving = updateProjectHover(dt);
		if (portalsMoving) needsRender = true;
		if (shelfOpen && projectsShelfLenis) {
			projectsShelfLenis.raf(now);
		}

		if (needsRender) {
			syncShelfPose();
			camera.updateMatrixWorld();
			syncProjectPortals();
			projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
			frustum.setFromProjectionMatrix(projScreenMatrix);
			// Looser than the rest: the wordmark's color cycle also tints the background, which shows while it is out of sight.
			waveVisible = frustum.intersectsObject(wordmarkWave.mesh);
			headlineVisible = facesCamera(headlineDotMatrix.mesh);
			arrowsVisible = facesCamera(ph2Arrows.mesh);
			workVisible = facesCamera(workHeader.mesh);
			papersVisible = workVisible || papersFaceCamera();
			projectsVisible = facesCamera(projectsHeader.mesh);
			aboutVisible = facesCamera(aboutHeader.mesh);
			footerVisible = ph4Footer !== null && facesCamera(ph4Footer.mesh);
			stripesVisible = stripeDivider.isShown(facesCamera);
			// The wall shows from higher up the coil too, so its blobs drift whenever any of it is on screen.
			// PH4 also shows on the coil turns above and below, so only its azimuth has to face the camera.
			const dvd2Azimuth = THREE.MathUtils.euclideanModulo(currentScrollAngle - dvd2CenterAngle + Math.PI, 2 * Math.PI) - Math.PI;
			dvd2Visible = dvd2 !== null && frustum.intersectsObject(dvd2.mesh) &&
				(coilAway() || Math.abs(dvd2Azimuth) < Math.PI / 2 + PH4_SECTION_PX.width / 2 / RIBBON_PX_PER_RAD);
			// The reveal plays once the dots' middle turns toward the camera, but they only rearm once every dot has
			// turned out of sight: rearming parks the discs flat, which would show as a snap while any are on screen.
			flipDotsFacing = facesCamera(flipDots.mesh);
			// Orbited, or beside the All Projects list, any side of the coil can be the front, so everything on it is in place.
			const turnedFreely = orbit !== null || shelfOpen || shelfProgress > 0;
			const flipDotsInFrustum = frustum.intersectsObject(flipDots.mesh);
			const flipDotsFromFront = Math.abs(currentScrollAngle - flipDotsCenterAngle);
			if (turnedFreely) {
				if (!flipDotsVisible) flipDots.reveal();
				flipDotsVisible = true;
			} else if (!flipDotsVisible && flipDotsInFrustum && flipDotsFromFront < Math.PI / 2) {
				flipDotsVisible = true;
				flipDots.reveal();
			} else if (flipDotsVisible && (!flipDotsInFrustum || flipDotsFromFront > Math.PI / 2 + DVD2_SECTION_PX.width / 2 / RIBBON_PX_PER_RAD)) {
				flipDotsVisible = false;
				if (currentScrollAngle < flipDotsCenterAngle) flipDots.rearm();
			}
			// It also plays while seen from the turn above or below, where the album stays hidden (see `setAlbumFocus`).
			ph5OnScreen = frustum.intersectsObject(ph5.mesh)
				&& (turnedFreely || Math.abs(currentScrollAngle - ph5CenterAngle) < Math.PI / 2 + PH5_SECTION_PX.width / 2 / RIBBON_PX_PER_RAD
					|| (!coilAway() && facesCamera(ph5.mesh)));
			// PH6's striped block borrows DVD3's drifting colors, so they run while either is on screen.
			dvd3Visible = ph5OnScreen || facesCamera(dvd3);
			// On a coil turn above or below, PH7 and PH8 just rest in place while they face the camera (rearming, out of
			// sight round the back, before they come round to the front turn), so the entrances play only on the front turn.
			const restOnOtherTurn = (overlay: { rest(): void; rearm(): void }, inFrustum: boolean, centerAngle: number, halfSpan: number) => {
				const azimuth = THREE.MathUtils.euclideanModulo(currentScrollAngle - centerAngle + Math.PI, 2 * Math.PI) - Math.PI;
				if (inFrustum && Math.abs(azimuth) < Math.PI / 2 + halfSpan) overlay.rest();
				else overlay.rearm();
			};
			const ph7InFrustum = frustum.intersectsObject(ph7.mesh);
			const ph7FromFront = Math.abs(currentScrollAngle - ph7CenterAngle);
			if (turnedFreely) {
				ph7.rest();
				ph8.rest();
			} else if (ph7FromFront > Math.PI) {
				ph7Visible = false;
				restOnOtherTurn(ph7, ph7InFrustum, ph7CenterAngle, ph7HalfSpan);
			} else if (!ph7Visible && ph7InFrustum && ph7FromFront < PH7_REVEAL_ANGLE) {
				ph7Visible = true;
				ph7.reveal();
			} else if (!ph7InFrustum || ph7FromFront > Math.PI / 2 + ph7HalfSpan) {
				ph7Visible = false;
				ph7.rearm();
			}
			const ph8InFrustum = frustum.intersectsObject(ph8.mesh);
			const ph8FromFront = Math.abs(currentScrollAngle - ph8CenterAngle);
			if (turnedFreely) {
				// In place already, along with PH7.
			} else if (ph8FromFront > Math.PI) {
				ph8Visible = false;
				restOnOtherTurn(ph8, ph8InFrustum, ph8CenterAngle, ph8HalfSpan);
			} else if (!ph8Visible && ph8InFrustum && ph8FromFront < PH8_REVEAL_ANGLE) {
				ph8Visible = true;
				ph8.reveal();
			} else if (!ph8InFrustum || ph8FromFront > Math.PI / 2 + ph8HalfSpan) {
				ph8Visible = false;
				ph8.rearm();
			}
		}
		// Once it is a drawing, what is on the coil holds still, as if out of sight; only the pencil lines move.
		const drawn = pencilMix >= 1;
		if (drawn) {
			waveVisible = headlineVisible = arrowsVisible = workVisible = papersVisible = projectsVisible = aboutVisible = false;
			footerVisible = stripesVisible = dvd2Visible = ph5OnScreen = dvd3Visible = false;
		}
		// Slides and springs, unlike the ambient loops, keep the full frame rate.
		let transitioning = ph4Portal.update(dt, reducedMotion, (key) => dvd2?.tileBounds(key, canvas, camera) ?? null);
		const animateDvd2Button = dvd2Visible && !reducedMotion;
		if (animateDvd2Button && dvd2?.update(dt)) {
			needsRender = true;
			// Seen from another turn of the coil, the wall's slides are just background motion.
			if (Math.abs(currentScrollAngle - dvd2CenterAngle) < Math.PI / 2) transitioning = true;
		}
		// The chevrons also sweep while the dots are seen from the turn above or below.
		flipDots.setLooping(!drawn && (flipDotsVisible || flipDotsFacing));
		flipDots.setBlackout(shelfOpen ? 0 : (currentScrollAngle - flipDotsBlackoutStartAngle) / flipDotsBlackoutSpan);
		if (flipDots.update()) needsRender = true;
		ph6.setOnScreen(ph5OnScreen);
		ph6.setAlbumFocus(currentScrollAngle >= ph6AlbumFocusAngles[0] && currentScrollAngle <= ph6AlbumFocusAngles[1]);
		ph6.setScroll((currentScrollAngle - ph5CenterAngle) * RIBBON_PX_PER_RAD);
		// Turned by hand, as on the All Projects page, the coil can show any of it.
		ph6.setFacingReach(coilAway() ? Infinity : (Math.PI / 2) * RIBBON_PX_PER_RAD, fullTurn * RIBBON_PX_PER_RAD);
		ph6.setAlbumScroll((currentScrollAngle - (ph6AlbumFocusAngles[0] + ph6AlbumFocusAngles[1]) / 2) * RIBBON_PX_PER_RAD);
		ph6.setWind(scrollRadPerSec);
		ph6.setDvd3Mix(THREE.MathUtils.smoothstep(currentScrollAngle, dvd3Span.start, dvd3RecolorEnd));
		if (ph6.update(dt)) needsRender = true;
		const animateDvd3 = dvd3Visible && !reducedMotion;
		if (animateDvd3) {
			updateDvd3(dvd3, elapsedSeconds, THREE.MathUtils.smoothstep(currentScrollAngle, dvd3Span.start, dvd3Span.end));
			needsRender = true;
		}
		ph7.setOnScreen(ph7Visible);
		if (ph7.update(dt)) transitioning = true;
		ph8.setOnScreen(ph8Visible);
		if (ph8.update(dt)) transitioning = true;
		if (transitioning) needsRender = true;
		if (wordmarkWave.update(now, waveVisible)) needsRender = true;
		syncChromeTextBoxes(now);
		// The ending's black covers the background completely, so its flips wait until some of it shows again.
		const backgroundCovered = snapWaveProgress >= 0.999;
		if (!backgroundCovered && curvedBackground.update(dt)) needsRender = true;
		syncWordmarkClip();

		const scrollActive = scrolledThisFrame && now - lastWheelTime < 150;
		if (scrolledThisFrame || scrollActive !== arrowsScrollActive) {
			stripeDivider.setScrollAngle(currentScrollAngle, camera, scrollActive);
			arrowsScrollActive = scrollActive;
			needsRender = true;
		}
		if (scrolledThisFrame) {
			camera.updateMatrixWorld();
			followTapped();
		}
		if (pendingHover && !stripeDivider.isHeld && !ph6.isBlockHeld) {
			const hoverArgs = [pendingHover.x, pendingHover.y, canvas, camera, occluders] as const;
			if (shelfOpen || shelfProgress > 0) {
				const footerHovered = ph4Footer?.hitTest(...hoverArgs) === true;
				ph4Footer?.setHover(footerHovered);
				updateLabel(null);
				canvas.style.cursor = footerHovered ? 'pointer' : '';
				pendingHover = null;
			} else {
			// An open portal hides the stickers it covers, so they can't be hovered through it.
			const lastPortal = hoveredPortal;
			const onPortal = lastPortal !== null && portalCovers(lastPortal, pendingHover.x, pendingHover.y);
			const onPh4Portal = ph4Portal.covers(pendingHover.x, pendingHover.y);
			if (onPortal || onPh4Portal) socialStickers.clearHover();
			const stickerLabel = tapped || onPortal || onPh4Portal ? null : socialStickers.handlePointerMove(...hoverArgs);
			const hoveredProject = tapped ? tapped.project : stickerLabel === null
				? projectPortals.find(({ portal }) => portal.hitTest(...hoverArgs)) ?? null
				: null;
			const projectHovered = hoveredProject !== null;
			// Off its window, an open portal still holds while the pointer stays on it.
			hoveredPortal = hoveredProject ?? (onPortal ? lastPortal : null);
			if (hoveredPortal) caseTransition.prepare(hoveredPortal.id);
			const projectLabel = hoveredProject && projectTooltipKind() === 'name' ? `${hoveredProject.label} ↗` : null;
			const cardHover = tapped
				? tapped.card?.tooltip ?? null
				: stickerLabel === null && !projectHovered
					? ph3Cards.handlePointerMove(...hoverArgs)
					: null;
			const dvd2LowerRung = dvd2CenterAngle - currentScrollAngle > Math.PI;
			const ph4Hoverable = activeProjectId === null && !dvd2LowerRung && !projectHovered;
			// An open portal keeps the pointer while it is anywhere on it, even where it reaches over the next column, so
			// two neighbours never trade back and forth at their edge.
			const heldTile = ph4Hoverable && onPh4Portal ? ph4Portal.openKey : undefined;
			const dvd2Surface = !ph4Hoverable ? null : heldTile && dvd2?.holdTile(heldTile) ? 'tile' : dvd2?.hitTest(...hoverArgs);
			if (!ph4Hoverable) dvd2?.clearHover();
			ph6.hover(...hoverArgs);
			const footerHovered = activeProjectId === null && ph4Footer?.hitTest(...hoverArgs) === true;
			wordmarkWave.hover(...hoverArgs);
			ph4Footer?.setHover(footerHovered);
			const overlayHovered = stickerLabel !== null || projectHovered || cardHover !== null ||
				Boolean(dvd2Surface) || footerHovered || flipDots.hitTest(...hoverArgs) !== null || ph3Papers.hitTest(...hoverArgs);
			// DVD1's stripes and PH6's striped block can both be grabbed.
			const blockHovered = ph6.blockHovered(...hoverArgs);
			const albumHovered = !overlayHovered && ph6.albumHovered(...hoverArgs);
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
			const paperLabel = stickerLabel === null && hoveredPortal === null && cardHover === null
				? paperHoverLabel
				: null;
			const footerLabel = footerHovered && moreProjectsLink?.dataset.label
				? `${moreProjectsLink.dataset.label} ↗`
				: null;
			updateLabel(
				performance.now() < copiedUntil
					? 'Copied ✓'
					: (stickerLabel ?? projectLabel ?? footerLabel ?? paperLabel ?? (albumHovered ? 'Spotify ↗' : null)),
				pendingHover.x,
				pendingHover.y,
				projectLabel !== null && performance.now() >= copiedUntil,
			);
			// The footer strip still takes the pointer where a portal reaches over it.
			if (dvd2 && dvd2Surface === 'tile' && !footerHovered) {
				ph4Portal.setHover(dvd2.hoveredTileBounds(canvas, camera), dvd2.hoveredMedia, dvd2.hoveredTileKey);
			} else {
				ph4Portal.setHover(null);
				dvd2?.clearHover();
			}
			if (!activeProjectId) {
				workTooltip.update(cardHover, lastPointerPos);
			}
			canvas.style.cursor = stripesHovered
				? 'grab'
				: footerHovered || (hoveredPortal && (isCaseId(hoveredPortal.id) || PROJECT_LINKS[hoveredPortal.id])) || (overlayHovered && dvd2Surface !== 'tile') || albumHovered || ribbonHovered
					? 'pointer'
					: '';
			pendingHover = null;
			}
		}
		if (socialStickers.update(dt)) needsRender = true;
		updateActiveProject(hoveredCardProject());
		// Only one tooltip shows at a time.
		const tooltipKind = projectTooltipKind();
		// Tapped, a project keeps its whole portal in view.
		const projectPoint = lastPointerPos?.touch && hoveredPortal ? { ...lastPointerPos, clearOf: portalSpan(hoveredPortal) } : lastPointerPos;
		projectTooltip.update(tooltipKind === 'card' && hoveredPortal ? hoveredPortal.id : null, projectPoint);
		if (projectTooltip.shown || (labelOnProject && tooltipKind !== 'name')) {
			updateLabel(null);
		} else if (tooltipKind === 'name' && hoveredPortal && lastPointerPos && labelTooltip.shown === null) {
			updateLabel(`${hoveredPortal.label} ↗`, lastPointerPos.x, lastPointerPos.y, true);
		}
		const openVideo = coilAway() || projectTooltip.shown ? null : ph4Portal.openWindow();
		videoTooltip.update(openVideo && { name: openVideo.title, blurb: openVideo.blurb }, lastPointerPos);
		const marqueeActive = arrowsVisible || (headlineVisible && headlineDotMatrix.showsArrows);
		if (headlineDotMatrix.update(now)) needsRender = true;
		if (scrollHint.update(now, waveVisible)) needsRender = true;
		if (marqueeClock.update(now, marqueeActive, currentScrollAngle * RIBBON_PX_PER_RAD)) {
			headlineDotMatrix.syncMarquee(marqueeClock);
			ph2Arrows.syncMarquee(marqueeClock);
			needsRender = true;
		}
		if (workHeader.update(now, workVisible)) needsRender = true;
		ph3Papers.setScrollSpeed((currentScrollAngle - lastPapersScrollAngle) / dt);
		lastPapersScrollAngle = currentScrollAngle;
		if (ph3Papers.update(now, papersVisible)) needsRender = true;
		if (projectsHeader.update(now, projectsVisible)) needsRender = true;
		if (aboutHeader.update(now, aboutVisible)) needsRender = true;
		if (ph4Footer?.update(now, footerVisible)) needsRender = true;
		if (stripeDivider.update(now, stripesVisible)) needsRender = true;
		if (pj1Horizons.update(now)) needsRender = true;
		// Slide the hand up from below the screen as we approach About, and scrub its snap to the end of scroll.
		// It is placed for the site's camera alone, so it stays out of an orbited view.
		const slideRaw = orbit ? 0 : THREE.MathUtils.clamp(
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
			syncCornerPanels();
			if (handMesh.visible) {
				handMesh.rotation.y = Math.atan2(camera.position.x, camera.position.z);
			}
			// The wave lies in the hand's plane, on its dot lattice, spreading from the snapping fingertips.
			const waveVisible = snapWaveProgress > 0.001;
			if (snapWaveMesh.visible !== waveVisible) {
				document.body.toggleAttribute('data-footer-wave', waveVisible);
				if (siteWordmarkCornerEl) siteWordmarkCornerEl.inert = waveVisible;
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
				// Snapped, the white hand sits over the black, which covers the coil (its depth included). Un-snapping,
				// the hand is under the black (its dots there are discarded), and where the black has already cleared
				// the coil is back in front of it, so it depth-tests as usual.
				handMat.depthTest = !handSnapped;
				document.body.style.backgroundColor = snapWaveProgress >= 0.999 ? '#000000' : '';
			} else {
				handMat.uniforms.uWaveRadius.value = -1;
				handMat.depthTest = true;
				document.body.style.backgroundColor = '';
			}
			updateSilhouetteEdges();
			syncBackground();
			renderView();
		}
		if (caseTransition.covers) {
			// Drawing stops here, so the preload can't finish by itself.
			if (preloads && !sitePrepared) revealSite();
			caseTransition.settle();
			// Reached with the browser's forward button, the study can be opened from anywhere on the spiral. Its project is
			// brought to the front out of sight, so going back leads to it.
			const project = projectPortals.find(({ id }) => id === caseTransition.active);
			if (project && Math.abs(project.centerAngle - currentScrollAngle) > Math.PI / 3) stepScrollAngleDirect(project.centerAngle);
			caseCovers = true;
			lastFrameTime = null;
			pacer.pause();
		} else if (coveredByIntro()) {
			lastFrameTime = null;
			pacer.pause();
		} else if (
			transitioning ||
			orbitMoving ||
			controls.autoRotate ||
			introPhase === 'opening' ||
			introClimb !== null ||
			!sitePrepared ||
			screwTween !== null ||
			shelfTween !== null ||
			coilGliding ||
			pencilMoving ||
			(shelfOpen && projectsShelfLenis !== null && (projectsShelfLenis.isScrolling || Math.abs(projectsShelfLenis.velocity) > 0.01)) ||
			arrowsScrollActive ||
			Math.abs(targetScrollAngle - currentScrollAngle) > 1e-6 ||
			swipeVelocity !== 0 ||
			portalsMoving ||
			caseTransition.active !== null ||
			projectPortals.some((project) => project.open !== (wantsPortalOpen(project) ? 1 : 0)) ||
			socialStickers.isAnimating ||
			headlineDotMatrix.isAnimating ||
			snapWaveActive ||
			snapOutroActive ||
			endingAnim.isAnimating ||
			pj1Horizons.needsAnimation() ||
			ph6.isAnimating ||
			ph7.isAnimating ||
			ph8.isAnimating ||
			animateDvd3 ||
			wordmarkWave.needsAnimation(waveVisible) ||
			scrollHint.needsAnimation(waveVisible) ||
			(!marqueeClock.reducedMotion && marqueeActive) ||
			workHeader.needsAnimation(workVisible) ||
			ph3Papers.needsAnimation(papersVisible) ||
			projectsHeader.needsAnimation(projectsVisible) ||
			aboutHeader.needsAnimation(aboutVisible) ||
			ph4Footer?.needsAnimation(footerVisible) ||
			stripeDivider.needsAnimation(stripesVisible) ||
			animateDvd2Button ||
			flipDots.isAnimating ||
			(!backgroundCovered && curvedBackground.isAnimating)
		) {
			scheduleFrame();
		} else {
			lastFrameTime = null;
			pacer.pause();
		}
	}
	scheduleFrame();

	if (orbit && onOrbit) {
		const view: OrbitView = {
			home: orbit.home,
			getCamera: () => orbit.getCamera(),
			setCamera: (next) => orbit.setCamera(next),
			nudgeCamera: (nudge) => orbit.nudgeCamera(nudge),
			onCameraMove: null,
			setSpiral: (spiral) => setOrbitSpiral(orbit, spiral),
			setBackground: setOrbitBackground,
			setPaused: (paused) => {
				orbitPaused = paused;
				requestRender();
			},
			capture: (scale, subject) => captureOrbit(orbit, scale, subject),
		};
		orbit.onCameraMove = () => view.onCameraMove?.();
		onOrbit(view);
	}

	return () => {
		disposed = true;
		if (rafId !== null) cancelAnimationFrame(rafId);
		document.removeEventListener('visibilitychange', onVisibilityChange);
		introDots.remove();
		window.removeEventListener('wheel', onWheel);
		window.removeEventListener('keydown', onProjectsKey);
		window.removeEventListener('pointermove', trackPointer, true);
		window.removeEventListener('resize', onResize);
		canvas.removeEventListener('pointerdown', onPointerDown);
		canvas.removeEventListener('pointermove', onPointerMove);
		canvas.removeEventListener('pointerup', onPointerUp);
		canvas.removeEventListener('pointercancel', onPointerCancel);
		canvas.removeEventListener('pointerleave', onPointerLeave);
		for (const tooltip of tooltips) tooltip.hide();
		updateActiveProject(null);
		disposeWordmarkFlip?.();
		siteWordmarkEl?.removeEventListener('click', onWordmarkClick);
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
		if (siteWordmarkCornerEl) siteWordmarkCornerEl.inert = false;
		document.body.style.backgroundColor = '';
		stripeDivider.dispose();
		dvd2?.dispose();
		flipDots.dispose();
		ph5.dispose();
		ph6.dispose();
		ph7.dispose();
		ph8.dispose();
		dvd3.geometry.dispose();
		dvd3.material.uniforms.uTip.value.dispose();
		dvd3.material.uniforms.uGap.value.dispose();
		dvd3.material.dispose();
		ph4Portal.dispose();
		caseTransition.dispose();
		for (const { portal } of projectPortals) portal.dispose();
		backsideOverlay.dispose();
		pencilCoil?.dispose();
		staticEdges.geometry.dispose();
		moreProjectsLink?.removeEventListener('click', onMoreProjectsClick);
		projectsShelfBackEl?.removeEventListener('click', onProjectsShelfBackClick);
		projectsShelfLenis?.destroy();
		projectsShelfEl?.removeEventListener('scroll', requestRender);
		projectsShelfCoilEl?.removeEventListener('pointerdown', onCoilDragStart);
		projectsShelfCoilEl?.removeEventListener('pointermove', onCoilDrag);
		projectsShelfCoilEl?.removeEventListener('lostpointercapture', onCoilDragEnd);
		document.body.removeAttribute('data-projects');
		silGeo.dispose();
		outwardMaterial.dispose();
		otherFacesMaterial.dispose();
		wireframeDepthMaterial.dispose();
		edgeMaterial.dispose();
		curvedBackground.dispose();
		renderer.dispose();
	};
}
